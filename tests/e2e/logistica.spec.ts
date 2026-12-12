import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * Demonstração de logística. Nenhum teste fala com serviços reais: o backend WhatsApp usado aqui
 * é o de teste (driver falso, porta 3399). Todas as requisições são auditadas.
 */

const external: string[] = [];
async function open(page: Page) {
  external.length = 0;
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!['127.0.0.1', 'localhost'].includes(u.hostname) && u.protocol !== 'data:' && u.protocol !== 'blob:') external.push(r.url());
  });
  await page.addInitScript(() => {
    (window as unknown as { __opened: string[] }).__opened = [];
    window.open = ((u?: string | URL) => {
      (window as unknown as { __opened: string[] }).__opened.push(String(u));
      return null;
    }) as typeof window.open;
  });
  await page.goto('./#logistica');
  await expect(page.getByRole('heading', { name: 'Da venda à entrega, tudo conectado.' })).toBeVisible();
}
const tab = (page: Page, name: string) => page.getByRole('tab', { name }).click();

async function sign(page: Page) {
  const c = page.getByTestId('signature-canvas');
  await c.scrollIntoViewIfNeeded();
  const b = (await c.boundingBox())!;
  await page.mouse.move(b.x + 20, b.y + 100);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(b.x + 20 + i * 15, b.y + 100 - Math.sin(i) * 30, { steps: 2 });
  await page.mouse.up();
  // BUG-007: o traço precisa aparecer de verdade (canvas com tamanho real e pixels pintados)
  const ink = await c.evaluate((el: HTMLCanvasElement) => {
    const g = el.getContext('2d')!;
    const d = g.getImageData(0, 0, el.width, el.height).data;
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
    return { w: el.width, n };
  });
  expect(ink.w).toBeGreaterThan(100);
  expect(ink.n).toBeGreaterThan(200);
}

async function buildRoute(page: Page) {
  await tab(page, 'Expedição');
  await page.getByRole('button', { name: /Montar roteiro com 3 paradas/ }).click();
  await page.getByLabel('Revisei a ordem, o motorista, o veículo e as janelas').check();
  await page.getByRole('button', { name: 'Confirmar roteiro' }).click();
  await expect(page.getByTestId('route-stops').locator('li')).toHaveCount(3);
}

test('carrega sob demanda: o pacote da logística vem depois do 3D e só perto da seção', async ({ page, isMobile }) => {
  const order: string[] = [];
  page.on('request', (r) => {
    const u = r.url();
    if (u.includes('LogisticsSection')) order.push('logistica');
    if (u.endsWith('.glb')) order.push('glb');
    if (u.includes('SpaViewer')) order.push('viewer3d');
  });
  await page.goto('./');
  await page.waitForSelector('.viewer[data-model-source="glb"]', { timeout: 60_000 });
  await page.waitForTimeout(1500);
  if (isMobile) {
    // no celular a seção fica bem abaixo da dobra: nada é baixado antes de rolar
    expect(order).not.toContain('logistica');
  } else if (order.includes('logistica')) {
    // no desktop a seção começa logo abaixo da dobra; mesmo assim só depois do 3D
    expect(order.indexOf('logistica')).toBeGreaterThan(order.indexOf('glb'));
    expect(order.indexOf('logistica')).toBeGreaterThan(order.indexOf('viewer3d'));
  }
  await page.locator('#logistica').scrollIntoViewIfNeeded();
  await expect(page.locator('.lg-root')).toBeVisible();
  expect(order).toContain('logistica');
  // o 3D continua funcionando com a seção carregada
  await expect(page.locator('.viewer')).toHaveAttribute('data-model-source', 'glb');
});

test('vendas: validação local, CPF inválido, revisão do endereço e confirmação explícita', async ({ page }) => {
  await open(page);
  const form = page.getByTestId('sale-form');
  await form.getByRole('button', { name: 'Revisar pedido' }).click();
  await expect(form.getByRole('alert')).toHaveCount(10);
  await form.getByLabel('Produto').selectOption('Spa New Vancouver');
  await form.getByLabel('Vendedor responsável').selectOption('Ana Demo (vendas)');
  await form.getByLabel('Cliente (fictício)').fill('Joana Teste');
  await form.getByLabel('Telefone com DDD').fill('11912345678');
  await form.getByLabel('CPF fictício').fill('11111111111');
  await form.getByLabel('CEP').fill('06500000');
  await form.getByLabel('Rua').fill('Rua Exemplo');
  await form.getByLabel('Número').fill('10');
  await form.getByLabel('Bairro').fill('Centro');
  await form.getByLabel('Cidade').fill('Santana de Parnaíba');
  await form.getByRole('button', { name: 'Revisar pedido' }).click();
  await expect(form.getByText('CPF com todos os dígitos iguais não é válido.')).toBeVisible();
  await form.getByLabel('CPF fictício').fill('11144477736');
  await form.getByRole('button', { name: 'Revisar pedido' }).click();
  await expect(form.getByText('Dígitos verificadores do CPF não conferem.')).toBeVisible();
  await form.getByLabel('CPF fictício').fill('98765432100');
  await form.getByRole('button', { name: 'Revisar pedido' }).click();
  const review = page.getByTestId('sale-review');
  await expect(review.getByTestId('review-address')).toHaveText('Rua Exemplo, 10 - Centro, Santana de Parnaíba - SP, 06500-000, Brasil');
  await expect(review).not.toContainText('987.654.321-00'); // CPF mascarado na revisão
  await review.getByRole('button', { name: 'Registrar pedido' }).click();
  await expect(page.getByText('Pedido PED-1005 registrado')).toBeVisible();
  await expect(page.locator('tr[data-order="PED-1005"]')).toContainText('Aguardando confirmação');

  await page.getByTestId('pending-orders').locator('li', { hasText: 'PED-1005' }).getByRole('button', { name: 'Assumir e confirmar' }).click();
  const dlg = page.getByTestId('confirm-sale');
  const confirm = dlg.getByRole('button', { name: 'Confirmar venda' });
  await expect(confirm).toBeDisabled();
  await dlg.getByLabel('Revisei o endereço de entrega com o cliente').check();
  await expect(confirm).toBeDisabled(); // falta a confirmação explícita
  await dlg.getByLabel(/Confirmo a venda/).check();
  await confirm.click();
  await expect(page.locator('tr[data-order="PED-1005"]')).toContainText('Confirmado');
  await tab(page, 'Acompanhamento');
  await expect(page.getByTestId('notifications')).toContainText('Pedido confirmado');
  await expect(page.getByTestId('notifications')).toContainText('Simulada');
  expect(external).toEqual([]);
});

test('expedição: reordenar por botões (e arrastar no desktop), revisar e confirmar', async ({ page, isMobile }) => {
  await open(page);
  await tab(page, 'Expedição');
  await page.getByRole('button', { name: /Montar roteiro com 3 paradas/ }).click();
  const codes = () => page.getByTestId('draft-stops').locator('li').evaluateAll((els) => els.map((e) => e.getAttribute('data-code')));
  expect(await codes()).toEqual(['PED-1001', 'PED-1002', 'PED-1003']);
  await page.getByRole('button', { name: 'Descer PED-1001' }).click();
  expect(await codes()).toEqual(['PED-1002', 'PED-1001', 'PED-1003']);
  await page.getByRole('button', { name: 'Subir PED-1003' }).click();
  expect(await codes()).toEqual(['PED-1002', 'PED-1003', 'PED-1001']);
  if (!isMobile) {
    await page.locator('li[data-code="PED-1001"]').dragTo(page.locator('li[data-code="PED-1002"]'));
    expect(await codes()).toEqual(['PED-1001', 'PED-1002', 'PED-1003']);
  }
  await expect(page.getByText(/Mapa esquemático/)).toBeVisible();
  await expect(page.getByText(/Ilustrativo: posições aproximadas/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Confirmar roteiro' })).toBeDisabled();
  await page.getByLabel('Revisei a ordem, o motorista, o veículo e as janelas').check();
  await page.getByRole('button', { name: 'Confirmar roteiro' }).click();
  await expect(page.getByTestId('route-stops')).toContainText('Em expedição');
});

test('fluxo completo até a entrega: motorista, comprovante, PDF, ocorrência e acompanhamento', async ({ page, context, isMobile }) => {
  if (!isMobile) {
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: -23.44, longitude: -46.91, accuracy: 30 });
  }
  await open(page);
  await buildRoute(page);
  await page.getByRole('button', { name: 'Abrir tela do motorista' }).click();
  await page.getByRole('button', { name: 'Começar rota' }).click();
  await expect(page.getByTestId('route-status')).toHaveText('Em rota');
  const cur = page.getByTestId('current-stop');
  await expect(cur).toContainText('Parada 1 de 3');
  await expect(cur).toContainText('PED-1001');

  // ações de navegação só com veículo parado
  await expect(cur.getByRole('button', { name: 'Navegar no Waze' })).toBeDisabled();
  await cur.getByTestId('parked-toggle').click();
  await cur.getByRole('button', { name: 'Navegar no Waze' }).click();
  const nav = page.getByTestId('nav-dialog');
  await expect(nav).toContainText('Endereço fictício');
  await expect(nav.getByRole('button', { name: 'Abrir no Waze' })).toHaveCount(0);
  await nav.getByRole('button', { name: 'Simular navegação' }).click();

  // contato simulado: mostra o link real, mas não abre
  await cur.getByRole('button', { name: 'WhatsApp' }).click();
  await expect(page.getByTestId('contact-dialog')).toContainText('https://wa.me/5511900000101');
  await page.getByTestId('contact-dialog').getByRole('button', { name: 'Simular WhatsApp' }).click();
  await cur.getByRole('button', { name: 'Ligar' }).click();
  await expect(page.getByTestId('contact-dialog')).toContainText('tel:+5511900000101');
  await page.getByTestId('contact-dialog').getByRole('button', { name: 'Simular ligação' }).click();

  // concluir exige chegada
  await expect(cur.getByRole('button', { name: /Concluir entrega/ })).toBeDisabled();
  await cur.getByRole('button', { name: 'Chegamos' }).click();
  if (!isMobile) await page.getByTestId('arrive-dialog').getByLabel(/Incluir minha localização/).check();
  await page.getByTestId('arrive-dialog').getByRole('button', { name: 'Registrar chegada' }).click();
  await expect(cur).toContainText('Chegada');
  await expect(cur.getByText('Entregue')).toHaveCount(0); // chegar não conclui

  // comprovante: titular com divergência e assinatura vazia
  await cur.getByRole('button', { name: /Concluir entrega/ }).click();
  const rc = page.getByTestId('receipt-dialog');
  await rc.getByLabel('Nome completo do recebedor').fill('Helena Souza');
  await rc.getByLabel('CPF do recebedor').fill('111.444.777-00');
  await rc.getByLabel(/Confirmo que o recebedor/).check();
  await rc.getByRole('button', { name: 'Concluir entrega' }).click();
  await expect(rc.getByText('Dígitos verificadores do CPF não conferem.')).toBeVisible();
  await expect(rc.getByText('A assinatura é obrigatória.')).toBeVisible();
  await rc.getByLabel('CPF do recebedor').fill('111.444.777-35');
  await sign(page);
  await rc.getByRole('button', { name: 'Concluir entrega' }).click();
  await expect(rc.getByTestId('receipt-divergence')).toContainText('Nome do recebedor diferente');
  await expect(rc).toContainText('Divergência não significa fraude'); // nunca acusa fraude
  await rc.getByLabel(/Revisei as divergências/).check();
  await rc.getByRole('button', { name: 'Limpar e refazer' }).click();
  await rc.getByRole('button', { name: 'Concluir entrega' }).click();
  await expect(rc.getByText('A assinatura é obrigatória.')).toBeVisible();
  await sign(page);
  await rc.getByRole('button', { name: 'Concluir entrega' }).click();
  await expect(cur).toContainText('Entrega concluída.');

  const [dl] = await Promise.all([page.waitForEvent('download'), cur.getByRole('button', { name: 'Baixar PDF demonstrativo' }).click()]);
  expect(dl.suggestedFilename()).toMatch(/^comprovante-DEMONSTRATIVO-PED-1001-[0-9a-f]{8}\.pdf$/);
  const pdf = readFileSync((await dl.path())!).toString('latin1');
  expect(pdf.startsWith('%PDF-1.4')).toBe(true);
  expect(pdf).toContain('SEM VALOR DE COMPROVANTE REAL');
  expect(pdf).toContain('***.444.777-**');
  expect(pdf).not.toContain('111.444.777-35');
  expect(pdf).not.toContain('11144477735');
  expect(pdf).toContain('/DCTDecode'); // assinatura embutida
  if (!isMobile) expect(pdf).toContain('-23.44000, -46.91000');

  // parada 2: ocorrência
  await cur.getByTestId('next-stop').click();
  await expect(cur).toContainText('Parada 2 de 3');
  await cur.getByRole('button', { name: 'Registrar ocorrência' }).click();
  const oc = page.getByTestId('occurrence-dialog');
  await oc.getByLabel('Tipo').selectOption('reagendamento');
  await expect(oc.getByRole('button', { name: 'Registrar ocorrência' })).toBeDisabled(); // reagendamento pede detalhes
  await oc.getByLabel(/Detalhes/).fill('Cliente pediu para amanhã');
  await oc.getByRole('button', { name: 'Registrar ocorrência' }).click();
  await expect(cur).toContainText('Ocorrência registrada.');
  await cur.getByTestId('next-stop').click();

  // parada 3: terceiro autorizado com CPF próprio
  await expect(cur).toContainText('Parada 3 de 3');
  await cur.getByRole('button', { name: 'Informar atraso' }).click();
  await cur.getByTestId('parked-toggle').click();
  await cur.getByRole('button', { name: 'Chegamos' }).click();
  await page.getByTestId('arrive-dialog').getByRole('button', { name: 'Registrar chegada' }).click();
  await cur.getByRole('button', { name: /Concluir entrega/ }).click();
  await rc.getByText('Terceiro autorizado').click();
  await rc.getByLabel('Nome completo do recebedor').fill('Paulo Vizinho');
  await rc.getByLabel('CPF do próprio recebedor').fill('529.982.247-25');
  await sign(page);
  await rc.getByLabel(/Confirmo que o recebedor/).check();
  await rc.getByRole('button', { name: 'Concluir entrega' }).click();
  await expect(rc.getByText('Informe quem autorizou o recebimento.')).toBeVisible();
  await rc.getByLabel('Quem autorizou').fill('Lúcia Andrade');
  await rc.getByLabel('Como autorizou').fill('Mensagem ao vendedor');
  await rc.getByRole('button', { name: 'Concluir entrega' }).click();
  await expect(cur).toContainText('Entrega concluída.');
  await cur.getByTestId('next-stop').click();
  await expect(page.getByTestId('route-status')).toHaveText('Rota concluída');

  // acompanhamento sincronizado
  await tab(page, 'Acompanhamento');
  const k = page.getByTestId('kpis');
  await expect(k.locator('[data-kpi="ok"] .lg-kpi-v')).toHaveText('2');
  await expect(k.locator('[data-kpi="oc"] .lg-kpi-v')).toHaveText('1');
  await expect(k.locator('[data-kpi="rota"] .lg-kpi-v')).toHaveText('0');
  await expect(page.getByTestId('receipts').locator('li')).toHaveCount(2);
  await page.getByTestId('receipts').locator('li').first().getByRole('button', { name: 'Ver' }).click();
  await expect(page.getByTestId('receipt-view')).toContainText('terceiro autorizado por Lúcia Andrade');
  await expect(page.getByTestId('receipt-view').getByRole('img', { name: /Assinatura de Paulo Vizinho/ })).toBeVisible();
  await page.getByTestId('receipt-view').getByRole('button', { name: 'Fechar' }).click();
  const ev = page.getByTestId('events');
  await expect(ev).toContainText('Ocorrência em PED-1002: Reagendamento');
  await expect(ev).toContainText('Rota concluída');
  const notif = page.getByTestId('notifications');
  for (const t of ['Pedido saiu para entrega', 'Previsão de chegada', 'Motorista a caminho', 'Motorista chegou ao endereço', 'Atraso na entrega', 'Entrega concluída']) await expect(notif).toContainText(t);

  // privacidade: sem CPF completo no armazenamento local; nada externo; nenhum link aberto
  const stored = await page.evaluate(() => localStorage.getItem('hf-logistica-demo-v1') ?? '');
  for (const cpf of ['11144477735', '52998224725', '39053344705', '111.444.777-35', '529.982.247-25']) expect(stored).not.toContain(cpf);
  expect(stored).not.toContain('data:image');
  expect(external).toEqual([]);
  expect(await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened)).toEqual([]);
  expect(page.url()).not.toMatch(/cpf|\d{11}/i);
});

test('persistência local sobrevive ao recarregar e o reset restaura a demonstração', async ({ page }) => {
  await open(page);
  await buildRoute(page);
  await page.reload();
  await page.locator('#logistica').scrollIntoViewIfNeeded();
  await tab(page, 'Expedição');
  await expect(page.getByTestId('route-stops').locator('li')).toHaveCount(3);
  await page.getByRole('button', { name: 'Restaurar dados de demonstração' }).click();
  await page.getByTestId('reset-dialog').getByRole('button', { name: 'Restaurar' }).click();
  await tab(page, 'Expedição');
  await expect(page.getByRole('button', { name: /Montar roteiro com 3 paradas/ })).toBeVisible();
});

test('abas acessíveis por teclado (setas, Home, End)', async ({ page, isMobile }) => {
  test.skip(isMobile, 'teclado físico só no desktop');
  await open(page);
  await page.getByRole('tab', { name: 'Vendas' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Expedição' })).toBeFocused();
  await expect(page.getByRole('tab', { name: 'Expedição' })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('End');
  await expect(page.getByRole('tab', { name: 'Integração WhatsApp' })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Vendas' })).toHaveAttribute('aria-selected', 'true');
});

test('motorista no celular: botões grandes e sem rolagem horizontal', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'layout do celular');
  await open(page);
  await buildRoute(page);
  await tab(page, 'Motorista');
  const start = page.getByRole('button', { name: 'Começar rota' });
  expect((await start.boundingBox())!.height).toBeGreaterThanOrEqual(56);
  await start.click();
  const box = (await page.getByRole('button', { name: 'Navegar no Waze' }).boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(56);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test('integração WhatsApp (backend de teste): token, QR, conexão, modo real com confirmação e envios', async ({ page, isMobile, request }) => {
  test.skip(isMobile, 'um só cliente do backend de teste compartilhado');
  await open(page);
  await tab(page, 'Integração WhatsApp');
  await page.getByLabel('Token de administrador').fill('token-errado');
  await page.getByRole('button', { name: 'Entrar no painel' }).click();
  await expect(page.getByText('Token inválido.')).toBeVisible();
  await page.getByLabel('Token de administrador').fill('token-e2e-local');
  await page.getByRole('button', { name: 'Entrar no painel' }).click();
  const panel = page.getByTestId('wa-panel');
  await expect(panel.getByTestId('wa-mode')).toContainText('Demonstração');
  await panel.getByRole('button', { name: 'Conectar WhatsApp' }).click();
  await expect(panel.getByTestId('wa-qr')).toBeVisible();
  await expect(panel.getByTestId('wa-qr')).toHaveAttribute('src', /^data:image\/png;base64,/);
  await expect(panel.getByText('Dispositivos conectados')).toBeVisible();
  // simula a leitura do QR (rota só existe no driver de teste)
  await request.post('http://127.0.0.1:3399/api/__fake/scan', { headers: { authorization: 'Bearer token-e2e-local' } });
  await expect(panel.getByTestId('wa-state')).toHaveText('Conectado');
  await expect(panel.getByTestId('wa-account')).toContainText('Conta de Teste');

  // modo real: precisa de lista autorizada, aceite e frase exata
  await expect(panel.getByTestId('wa-real-open')).toBeDisabled();
  await panel.getByLabel(/Números autorizados/).fill('(11) 91234-5678');
  await panel.getByRole('button', { name: 'Salvar lista' }).click();
  await panel.getByTestId('wa-real-open').click();
  const dlg = page.getByTestId('wa-real-dialog');
  await dlg.getByLabel(/Digite exatamente/).fill('ativar');
  await expect(dlg.getByRole('button', { name: 'Ativar modo real' })).toBeDisabled();
  await dlg.getByLabel(/Entendo os riscos/).check();
  await dlg.getByLabel(/Digite exatamente/).fill('ATIVAR ENVIOS REAIS');
  await dlg.getByRole('button', { name: 'Ativar modo real' }).click();
  await expect(panel.getByTestId('wa-mode')).toContainText('REAL');

  // teste para número autorizado (driver falso registra) e para não autorizado (bloqueado)
  await panel.getByLabel('Enviar mensagem de teste para').fill('11912345678');
  await panel.getByRole('button', { name: 'Enviar teste' }).click();
  await expect(panel.getByTestId('wa-history')).toContainText('Enviada');
  await panel.getByRole('button', { name: 'Enviar teste' }).click();
  await expect(panel.getByTestId('wa-test-result')).toContainText('ignorado');

  // começar rota notifica cada cliente; números fictícios ficam bloqueados no modo real
  await buildRoute(page);
  await page.getByRole('button', { name: 'Abrir tela do motorista' }).click();
  await page.getByRole('button', { name: 'Começar rota' }).click();
  await tab(page, 'Integração WhatsApp');
  const hist = panel.getByTestId('wa-history');
  await expect(hist.locator('tr', { hasText: 'Pedido saiu para entrega' })).toHaveCount(3);
  await expect(hist.locator('tr', { hasText: 'PED-1001' }).first()).toContainText('Bloqueada');
  // reenviar depois de autorizar o número
  await panel.getByLabel(/Números autorizados/).fill('(11) 91234-5678\n(11) 90000-0101');
  await panel.getByRole('button', { name: 'Salvar lista' }).click();
  await hist.locator('tr', { hasText: 'Pedido saiu para entrega · PED-1001' }).getByRole('button', { name: 'Reenviar' }).click();
  await expect(hist.locator('tr', { hasText: 'Pedido saiu para entrega · PED-1001' })).toContainText('Enviada');
  await tab(page, 'Acompanhamento');
  await expect(page.getByTestId('notifications')).toContainText('Bloqueada');

  // volta ao modo demonstração e desconecta apagando a sessão
  await tab(page, 'Integração WhatsApp');
  await panel.getByTestId('wa-demo').click();
  await expect(panel.getByTestId('wa-mode')).toContainText('Demonstração');
  await panel.getByRole('button', { name: 'Desconectar e apagar sessão' }).click();
  await expect(panel.getByTestId('wa-state')).toHaveText('Desconectado');
  expect(external).toEqual([]);
});

test('BUG-010: no modo demonstração a fila é processada e a tela não fica presa em "Na fila"', async ({ page, isMobile, request }) => {
  test.skip(isMobile, 'um só cliente do backend de teste compartilhado');
  await open(page);
  await tab(page, 'Integração WhatsApp');
  await page.getByLabel('Token de administrador').fill('token-e2e-local');
  await page.getByRole('button', { name: 'Entrar no painel' }).click();
  const panel = page.getByTestId('wa-panel');
  await panel.getByRole('button', { name: 'Conectar WhatsApp' }).click();
  await expect(panel.getByTestId('wa-qr')).toBeVisible();
  await request.post('http://127.0.0.1:3399/api/__fake/scan', { headers: { authorization: 'Bearer token-e2e-local' } });
  await expect(panel.getByTestId('wa-state')).toHaveText('Conectado');
  await expect(panel.getByTestId('wa-mode')).toContainText('Demonstração');
  // pedido novo confirmado pelo vendedor + rota iniciada: várias notificações em sequência
  await tab(page, 'Vendas');
  await page.getByTestId('pending-orders').getByRole('button', { name: 'Assumir e confirmar' }).click();
  const cs = page.getByTestId('confirm-sale');
  await cs.getByLabel('Vendedor que assume').selectOption({ index: 1 });
  await cs.getByLabel(/Revisei o endereço/).check();
  await cs.getByLabel(/Confirmo a venda/).check();
  await cs.getByRole('button', { name: 'Confirmar venda' }).click();
  await tab(page, 'Expedição');
  await page.getByRole('button', { name: /Montar roteiro com 4 paradas/ }).click();
  await page.getByLabel('Revisei a ordem, o motorista, o veículo e as janelas').check();
  await page.getByRole('button', { name: 'Confirmar roteiro' }).click();
  await page.getByRole('button', { name: 'Abrir tela do motorista' }).click();
  await page.getByRole('button', { name: 'Começar rota' }).click();
  await tab(page, 'Acompanhamento');
  const feed = page.getByTestId('notifications');
  await expect(feed).toContainText('Simulada');
  await expect(feed).not.toContainText('Na fila', { timeout: 5000 });
  await tab(page, 'Integração WhatsApp');
  const hist = panel.getByTestId('wa-history');
  await expect(hist.locator('tr', { hasText: 'Pedido confirmado' }).first()).toContainText('Simulada');
  await expect(hist).not.toContainText('Na fila', { timeout: 5000 });
  await expect(hist).not.toContainText('demo · 0 tentativa');
  await panel.getByRole('button', { name: 'Desconectar e apagar sessão' }).click();
  await expect(panel.getByTestId('wa-state')).toHaveText('Desconectado');
});

test('backend desligado: painel explica e notificações ficam simuladas', async ({ page }) => {
  await page.route('**/api/**', (r) => r.fulfill({ status: 502, body: '' }));
  await open(page);
  await tab(page, 'Integração WhatsApp');
  await expect(page.getByTestId('wa-offline')).toContainText('Backend local desligado');
  await expect(page.getByTestId('wa-offline')).toContainText('npm run whatsapp');
});
