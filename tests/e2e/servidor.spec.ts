import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * Modo servidor (V3): login por cookie, papéis, /motorista no celular e sincronização em tempo real.
 * Backend de TESTE (driver WhatsApp falso, porta 3399, dados descartáveis). Nada sai para o WhatsApp real.
 * Um só backend compartilhado → os testes rodam em série e só no projeto desktop (o celular é um 2º contexto).
 */
test.describe.configure({ mode: 'serial' });
const API = 'http://127.0.0.1:3399/api/v1';
const BEARER = { authorization: 'Bearer token-e2e-local' };
const PASS = 'senha-e2e';

test.beforeEach(async ({ isMobile, request }) => {
  test.skip(isMobile, 'o celular é emulado como segundo contexto dentro dos testes do desktop');
  // ponto de partida conhecido: dados fictícios restaurados (mantém só pedidos de teste real)
  expect((await request.post(`${API}/demo/reset`, { headers: BEARER })).ok()).toBe(true);
  await request.post(`${API}/whatsapp/mode`, { headers: BEARER, data: { mode: 'demo' } });
});

async function adminLocal(page: Page) {
  await page.goto('./#logistica');
  await page.getByTestId('open-login').click();
  await page.getByTestId('login-local').click();
  await expect(page.getByTestId('session-bar')).toContainText('como Administrador');
}
async function phone(browser: Browser) {
  const ctx = await browser.newContext({ baseURL: 'http://127.0.0.1:4174/', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const p = await ctx.newPage();
  await p.addInitScript(() => {
    (window as unknown as { __opened: string[] }).__opened = [];
    window.open = ((u?: string | URL) => {
      (window as unknown as { __opened: string[] }).__opened.push(String(u));
      return null;
    }) as typeof window.open;
  });
  return { ctx, p };
}
async function driverLogin(p: Page, user = 'carlos') {
  await p.goto('./motorista');
  await expect(p).toHaveURL(/\/motorista\/$/);
  await p.getByLabel('Usuário').fill(user);
  await p.getByLabel('Senha').fill(PASS);
  await p.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(p.getByTestId('driver-user')).toBeVisible();
}
async function sign(p: Page) {
  const c = p.getByTestId('signature-canvas');
  await c.scrollIntoViewIfNeeded();
  const b = (await c.boundingBox())!;
  await p.mouse.move(b.x + 20, b.y + 60);
  await p.mouse.down();
  for (let i = 1; i <= 12; i++) await p.mouse.move(b.x + 20 + i * 15, b.y + 60 - Math.sin(i) * 25, { steps: 2 });
  await p.mouse.up();
}
async function buildRoute(page: Page) {
  await page.getByRole('tab', { name: 'Expedição' }).click();
  await page.getByRole('button', { name: /Montar roteiro com \d+ paradas/ }).click();
  await page.getByLabel('Revisei a ordem, o motorista, o veículo e as janelas').check();
  await page.getByRole('button', { name: 'Confirmar roteiro' }).click();
  await expect(page.getByTestId('route-stops').locator('li').first()).toBeVisible();
}

test('sem login ninguém acessa QR, pedidos ou envios; motorista não acessa WhatsApp', async ({ request, page }) => {
  for (const [m, u] of [
    ['get', '/whatsapp/status'],
    ['get', '/whatsapp/messages'],
    ['post', '/whatsapp/test'],
    ['get', '/state'],
    ['post', '/orders'],
    ['get', '/access'],
    ['get', '/events'],
  ] as const) {
    const r = await (request as APIRequestContext)[m](`${API}${u}`, { data: m === 'post' ? {} : undefined });
    expect(r.status(), `${m} ${u}`).toBe(401);
  }
  // origem estranha é recusada mesmo com credencial
  expect((await request.get(`${API}/state`, { headers: { ...BEARER, origin: 'https://evil.example' } })).status()).toBe(403);
  // senha errada
  await page.goto('./#logistica');
  await page.getByTestId('open-login').click();
  await page.getByLabel('Usuário').fill('carlos');
  await page.getByLabel('Senha').fill('errada');
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByTestId('login-error')).toBeVisible();
  // motorista logado: só a aba Motorista; API do WhatsApp e de acesso negadas (403)
  await page.getByLabel('Senha').fill(PASS);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByTestId('session-bar')).toContainText('(motorista)');
  await expect(page.getByRole('tab')).toHaveText(['Motorista']);
  const st = await page.evaluate(async () => [(await fetch('/api/v1/whatsapp/status')).status, (await fetch('/api/v1/access')).status, (await fetch('/api/v1/whatsapp/messages')).status]);
  expect(st).toEqual([403, 403, 403]);
  // POST sem token CSRF é recusado mesmo com cookie válido
  expect(await page.evaluate(async () => (await fetch('/api/v1/auth/logout', { method: 'POST' })).status)).toBe(403);
  // nenhum segredo no frontend
  expect(await page.evaluate(() => JSON.stringify(localStorage) + document.cookie)).not.toMatch(/hf_sid|token-e2e|senha-e2e/);
});

test('desktop + celular: rota confirmada aparece no /motorista e o acompanhamento atualiza em tempo real', async ({ page, browser }) => {
  await adminLocal(page);
  await buildRoute(page);
  const { ctx, p } = await phone(browser);
  try {
    await driverLogin(p);
    await expect(p.getByRole('button', { name: 'Começar rota' })).toBeVisible();
    // celular sem rolagem horizontal e botões grandes
    expect(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    expect((await p.getByRole('button', { name: 'Começar rota' }).boundingBox())!.height).toBeGreaterThanOrEqual(56);

    await page.getByRole('tab', { name: 'Acompanhamento' }).click();
    await p.getByRole('button', { name: 'Começar rota' }).click();
    await expect(p.getByTestId('route-status')).toHaveText('Em rota');
    // o desktop recebe o evento por SSE, sem recarregar
    await expect(page.getByTestId('tracking-route')).toContainText('em andamento', { timeout: 10_000 });

    // fila do modo demonstração: processada e marcada como simulada (BUG-010), nunca presa em "Na fila"
    await page.getByRole('tab', { name: 'Integração WhatsApp' }).click();
    const hist = page.getByTestId('wa-history');
    await expect(hist).toContainText('Pedido saiu para entrega');
    await expect(hist).toContainText('Simulada');
    await expect(hist).not.toContainText('Na fila', { timeout: 10_000 });

    // chegada no celular → acompanhamento mostra o evento
    const cur = p.getByTestId('current-stop');
    await expect(cur.getByRole('button', { name: 'Chegamos' })).toBeDisabled(); // só com veículo parado
    await cur.getByTestId('parked-toggle').click();
    await cur.getByRole('button', { name: 'Chegamos' }).click();
    await p.getByTestId('arrive-dialog').getByRole('button', { name: 'Registrar chegada' }).click();
    await expect(cur).toContainText('Chegada');
    await expect(p.getByTestId('geo-insecure')).toHaveCount(0); // 127.0.0.1 é contexto seguro
    await page.getByRole('tab', { name: 'Acompanhamento' }).click();
    await expect(page.getByTestId('events')).toContainText(/Chegada/i, { timeout: 10_000 });

    // persistência: recarregar os dois lados mantém sessão e estado (fonte da verdade = servidor)
    await page.reload();
    await expect(page.getByTestId('session-bar')).toContainText('como Administrador');
    await p.reload();
    await expect(p.getByTestId('current-stop')).toContainText('Chegada');

    // comprovante validado no SERVIDOR: divergência de nome exige revisão; assinatura cifrada no banco
    await cur.getByRole('button', { name: /Concluir entrega/ }).click();
    const rc = p.getByTestId('receipt-dialog');
    await rc.getByLabel('Nome completo do recebedor').fill('Helena Souza');
    await rc.getByLabel('CPF do recebedor').fill('111.444.777-35');
    await rc.getByLabel(/Confirmo que o recebedor/).check();
    await sign(p);
    await rc.getByRole('button', { name: 'Concluir entrega' }).click();
    await expect(rc.getByTestId('receipt-divergence')).toContainText('Nome do recebedor diferente');
    await rc.getByLabel(/Revisei as divergências/).check();
    await rc.getByRole('button', { name: 'Concluir entrega' }).click();
    await expect(cur).toContainText('Entrega concluída.');
    const [dl] = await Promise.all([p.waitForEvent('download'), cur.getByRole('button', { name: 'Baixar PDF demonstrativo' }).click()]);
    const pdf = readFileSync((await dl.path())!).toString('latin1');
    expect(pdf.startsWith('%PDF-1.4')).toBe(true);
    expect(pdf).toContain('***.444.777-**');
    expect(pdf).not.toContain('111.444.777-35');
    expect(pdf).toContain('/DCTDecode');
    // admin vê o comprovante e baixa o PDF com a assinatura buscada no servidor
    await page.getByRole('tab', { name: 'Acompanhamento' }).click();
    const recs = page.getByRole('region', { name: 'Comprovantes demonstrativos' });
    await expect(recs).toContainText(/PED-10\d\d · Helena Souza/, { timeout: 10_000 });
    const [dl2] = await Promise.all([page.waitForEvent('download'), recs.getByRole('button', { name: /PDF/ }).first().click()]);
    expect(readFileSync((await dl2.path())!).toString('latin1')).toContain('/DCTDecode');
  } finally {
    await ctx.close();
  }
});

test('GPS: escolha do aplicativo fica salva; endereço fictício nunca abre app externo', async ({ page, browser }) => {
  await adminLocal(page);
  await buildRoute(page);
  const { ctx, p } = await phone(browser);
  try {
    await driverLogin(p);
    await p.getByRole('button', { name: 'Começar rota' }).click();
    const cur = p.getByTestId('current-stop');
    await cur.getByTestId('parked-toggle').click();
    await cur.getByRole('button', { name: /^Navegar/ }).click();
    const nav = p.getByTestId('nav-dialog');
    await nav.getByText('Apple Maps').click();
    await expect(nav.getByTestId('gps-unavailable')).toContainText('só em iPhone'); // UA Android/Chromium
    await nav.getByText('HERE WeGo').click();
    await expect(nav.getByTestId('gps-unavailable')).toContainText('coordenadas verificadas');
    await nav.getByText('Google Maps').click();
    await expect(nav).toContainText('Endereço fictício');
    await expect(nav.getByRole('button', { name: /Abrir no/ })).toHaveCount(0);
    await nav.getByRole('button', { name: 'Simular navegação' }).click();
    expect(await p.evaluate(() => (window as unknown as { __opened: string[] }).__opened)).toEqual([]);
    // preferência persistida no servidor
    await p.reload();
    await expect(p.getByTestId('current-stop').getByRole('button', { name: 'Navegar (Google Maps)' })).toBeVisible();
  } finally {
    await ctx.close();
  }
});

test('QR de acesso: código de uso único entra como o motorista certo e não serve duas vezes', async ({ request, browser }) => {
  const r = await request.post(`${API}/access/pairing`, { headers: BEARER, data: { driver: 'diego' } });
  expect(r.ok()).toBe(true);
  const { url } = (await r.json()) as { url: string };
  const code = /acesso=([\w-]+)/.exec(url)![1];
  const a = await phone(browser);
  try {
    await a.p.goto(`./motorista/#acesso=${code}`);
    await expect(a.p.getByTestId('driver-user')).toContainText('Diego');
    expect(new URL(a.p.url()).hash).toBe(''); // código sai da barra de endereço
  } finally {
    await a.ctx.close();
  }
  const b = await phone(browser);
  try {
    await b.p.goto(`./motorista/#acesso=${code}`);
    await expect(b.p.getByText(/Código de acesso inválido, usado ou expirado/)).toBeVisible();
  } finally {
    await b.ctx.close();
  }
});

test('WhatsApp real com driver falso: QR, consentimento, confirmação explícita, ACK e bloqueio de fictícios', async ({ page, request }) => {
  await adminLocal(page);
  await page.getByRole('tab', { name: 'Integração WhatsApp' }).click();
  await expect(page.getByTestId('wa-panel')).toBeVisible();
  await expect(page.getByTestId('wa-mode')).toContainText('Demonstração');
  await page.getByRole('button', { name: 'Conectar WhatsApp' }).click();
  await expect(page.getByTestId('wa-qr')).toBeVisible();
  await request.post(`${API}/__fake/scan`, { headers: BEARER });
  await expect(page.getByTestId('wa-state')).toHaveText('Conectado');

  // número novo sem consentimento é recusado pelo servidor
  await page.getByLabel(/Números autorizados/).fill('(11) 90000-0999');
  await page.getByRole('button', { name: 'Salvar lista' }).click();
  await expect(page.getByTestId('wa-error')).toContainText(/autorizou receber/);
  await page.getByLabel(/autorizou receber mensagens de teste/).check();
  await page.getByRole('button', { name: 'Salvar lista' }).click();
  await expect(page.getByTestId('wa-guide')).toBeVisible();

  // modo real exige risco + frase exata
  await page.getByTestId('wa-real-open').click();
  const d = page.getByTestId('wa-real-dialog');
  await expect(d.getByRole('button', { name: 'Ativar modo real' })).toBeDisabled();
  await d.getByLabel(/Entendo os riscos/).check();
  await d.getByLabel(/Digite exatamente/).fill('ATIVAR ENVIOS REAIS');
  await d.getByRole('button', { name: 'Ativar modo real' }).click();
  await expect(page.getByTestId('wa-mode')).toContainText('REAL');

  const before = ((await (await request.get(`${API}/__fake/sent`, { headers: BEARER })).json()) as { sent: number }).sent;
  await page.getByLabel('Enviar mensagem de teste para').fill('11900000999');
  await page.getByRole('button', { name: 'Enviar teste' }).click();
  await expect(page.getByTestId('wa-test-result')).toContainText('modo real');
  // ACK do driver (falso) → "Entregue no aparelho"; depois leitura
  const hist = page.getByTestId('wa-history');
  await expect(hist.locator('tr', { hasText: 'Teste' }).first()).toContainText('Entregue no aparelho', { timeout: 15_000 });
  const msgs = (await (await request.get(`${API}/whatsapp/messages`, { headers: BEARER })).json()) as { messages: { kind: string; remoteId?: string }[] };
  const t = msgs.messages.find((m) => m.kind === 'teste' && m.remoteId)!;
  await request.post(`${API}/__fake/ack`, { headers: BEARER, data: { remoteId: t.remoteId, ack: 3 } });
  await expect(hist.locator('tr', { hasText: 'Teste' }).first()).toContainText('Lida', { timeout: 10_000 });
  // fora da lista: bloqueado, nada sai
  await page.getByLabel('Enviar mensagem de teste para').fill('11900000888');
  await page.getByRole('button', { name: 'Enviar teste' }).click();
  await expect(hist.locator('tr', { hasText: 'Teste' }).first()).toContainText('Bloqueada', { timeout: 10_000 });
  const after = ((await (await request.get(`${API}/__fake/sent`, { headers: BEARER })).json()) as { sent: number }).sent;
  expect(after - before).toBe(1);

  // em modo real, rota com pedidos fictícios gera mensagens BLOQUEADAS, nunca envios
  await buildRoute(page);
  await page.getByRole('tab', { name: 'Motorista' }).click();
  await page.getByRole('button', { name: 'Começar rota' }).click();
  await page.getByRole('tab', { name: 'Integração WhatsApp' }).click();
  await expect(hist.locator('tr', { hasText: 'Pedido saiu para entrega' }).first()).toContainText('Bloqueada', { timeout: 10_000 });
  expect(((await (await request.get(`${API}/__fake/sent`, { headers: BEARER })).json()) as { sent: number }).sent).toBe(after);
  await page.getByTestId('wa-demo').click();
  await expect(page.getByTestId('wa-mode')).toContainText('Demonstração');
});
