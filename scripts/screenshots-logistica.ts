/**
 * Capturas da demonstração de logística (dados fictícios; backend WhatsApp de TESTE).
 * Uso: npx tsx scripts/screenshots-logistica.ts <baseUrl> <outDir> <tokenDoBackendDeTeste> <urlDoBackendDeTeste>
 */
import { chromium, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const [base = 'http://127.0.0.1:4175/', out = 'docs/screenshots/logistica', token = 'token-shots-local', waUrl = 'http://127.0.0.1:3398'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
// começa do zero no backend de teste
await fetch(`${waUrl}/api/disconnect`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: '{"logout":true}' });
const browser = await chromium.launch({ args: ['--use-angle=gl', '--ignore-gpu-blocklist', '--enable-gpu'] });

async function shot(page: Page, name: string, el?: string) {
  await page.waitForTimeout(250);
  if (el) await page.locator(el).first().screenshot({ path: `${out}/${name}.png` });
  else await page.screenshot({ path: `${out}/${name}.png` });
  console.log('ok', name);
}
const tab = (p: Page, n: string) => p.getByRole('tab', { name: n }).click();
async function sign(page: Page) {
  const b = (await page.getByTestId('signature-canvas').boundingBox())!;
  await page.mouse.move(b.x + 30, b.y + 110);
  await page.mouse.down();
  const pts = [[60, 60], [90, 120], [120, 70], [150, 115], [175, 80], [210, 95], [250, 70], [290, 100]];
  for (const [x, y] of pts) await page.mouse.move(b.x + x, b.y + y, { steps: 6 });
  await page.mouse.up();
}
async function section(page: Page) {
  await page.goto(`${base}#logistica`);
  await page.locator('.lg-root').waitFor({ timeout: 60000 });
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.locator('.lg-root').waitFor({ timeout: 60000 });
  await page.evaluate(() => document.getElementById('logistica')!.scrollIntoView());
}
async function route(page: Page) {
  await tab(page, 'Expedição');
  await page.getByRole('button', { name: /Montar roteiro/ }).click();
}

for (const vp of [
  { name: 'desktop', width: 1440, height: 900, mobile: false },
  { name: 'mobile', width: 390, height: 844, mobile: true },
]) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.mobile, hasTouch: vp.mobile, deviceScaleFactor: vp.mobile ? 2 : 1 });
  const page = await ctx.newPage();
  await section(page);
  await shot(page, `${vp.name}-01-vendas`);
  await page.getByTestId('sale-form').getByRole('button', { name: 'Revisar pedido' }).click();
  await page.getByLabel('CPF fictício').fill('111.444.777-00');
  await page.getByTestId('sale-form').getByRole('button', { name: 'Revisar pedido' }).click();
  await page.getByLabel('CPF fictício').scrollIntoViewIfNeeded();
  await shot(page, `${vp.name}-02-validacao`, vp.mobile ? undefined : '[data-testid="sale-form"]');
  await page.getByTestId('pending-orders').getByRole('button', { name: 'Assumir e confirmar' }).click();
  await page.getByTestId('confirm-sale').getByLabel('Vendedor que assume').selectOption('Bruno Demo (vendas)');
  await page.getByTestId('confirm-sale').getByLabel(/Revisei o endereço/).check();
  await shot(page, `${vp.name}-03-confirmar-venda`);
  await page.getByTestId('confirm-sale').getByLabel(/Confirmo a venda/).check();
  await page.getByTestId('confirm-sale').getByRole('button', { name: 'Confirmar venda' }).click();
  await route(page);
  await page.getByRole('button', { name: 'Subir PED-1003' }).click();
  await page.evaluate(() => document.querySelector('.lg-tabs-bar')!.scrollIntoView());
  await shot(page, `${vp.name}-04-expedicao-rascunho`);
  await page.getByRole('button', { name: 'Descer PED-1003' }).click();
  await page.getByLabel(/Revisei a ordem/).check();
  await page.getByRole('button', { name: 'Confirmar roteiro' }).click();
  await page.getByRole('button', { name: 'Abrir tela do motorista' }).click();
  await page.getByRole('button', { name: 'Começar rota' }).click();
  await page.getByTestId('parked-toggle').click();
  await page.evaluate(() => document.querySelector('.lg-tabs-bar')!.scrollIntoView());
  await shot(page, `${vp.name}-05-motorista-parada`);
  await page.getByRole('button', { name: 'Navegar no Waze' }).click();
  await shot(page, `${vp.name}-06-waze-demo`);
  await page.getByTestId('nav-dialog').getByRole('button', { name: 'Simular navegação' }).click();
  await page.getByRole('button', { name: 'Chegamos' }).click();
  await page.getByTestId('arrive-dialog').getByRole('button', { name: 'Registrar chegada' }).click();
  await page.getByRole('button', { name: /Concluir entrega/ }).click();
  const rc = page.getByTestId('receipt-dialog');
  await rc.getByLabel('Nome completo do recebedor').fill('Helena P. Souza');
  await rc.getByLabel('CPF do recebedor').fill('111.444.777-35');
  await sign(page);
  await rc.getByLabel(/Confirmo que o recebedor/).check();
  await rc.getByRole('button', { name: 'Concluir entrega' }).click();
  await rc.getByTestId('receipt-divergence').scrollIntoViewIfNeeded();
  await shot(page, `${vp.name}-07-comprovante-divergencia`);
  await rc.getByLabel(/Revisei as divergências/).check();
  await rc.getByRole('button', { name: 'Concluir entrega' }).click();
  await page.getByTestId('next-stop').click();
  await page.getByRole('button', { name: 'Registrar ocorrência' }).click();
  await page.getByTestId('occurrence-dialog').getByLabel('Tipo').selectOption('cliente_ausente');
  await shot(page, `${vp.name}-08-ocorrencia`);
  await page.getByTestId('occurrence-dialog').getByRole('button', { name: 'Registrar ocorrência' }).click();
  await tab(page, 'Acompanhamento');
  await page.evaluate(() => document.querySelector('.lg-tabs-bar')!.scrollIntoView());
  await shot(page, `${vp.name}-09-acompanhamento`);
  if (!vp.mobile) {
    await page.getByTestId('receipts').getByRole('button', { name: 'Ver' }).click();
    await shot(page, `${vp.name}-10-comprovante-ver`);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('receipt-view').getByRole('button', { name: 'Baixar PDF demonstrativo' }).click()]);
    await dl.saveAs(`${out}/comprovante-demonstrativo-exemplo.pdf`);
    await page.getByTestId('receipt-view').getByRole('button', { name: 'Fechar' }).click();
    // painel WhatsApp com backend de TESTE (QR do driver falso, não conecta conta real)
    await tab(page, 'Integração WhatsApp');
    await page.getByLabel('Token de administrador').fill(token);
    await page.getByRole('button', { name: 'Entrar no painel' }).click();
    await page.getByRole('button', { name: 'Conectar WhatsApp' }).click();
    await page.getByTestId('wa-qr').waitFor();
    await page.evaluate(() => document.querySelector('.lg-tabs-bar')!.scrollIntoView());
    await shot(page, `${vp.name}-11-whatsapp-qr-teste`);
    await page.request.post(`${waUrl}/api/__fake/scan`, { headers: { authorization: `Bearer ${token}` } });
    await page.getByTestId('wa-state').filter({ hasText: 'Conectado' }).waitFor();
    await page.getByLabel('Enviar mensagem de teste para').fill('11912345678');
    await page.getByRole('button', { name: 'Enviar teste' }).click();
    await page.getByTestId('wa-history').scrollIntoViewIfNeeded();
    await shot(page, `${vp.name}-12-whatsapp-conectado-historico`);
  }
  await ctx.close();
}
await browser.close();
