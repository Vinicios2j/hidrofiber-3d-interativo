/**
 * Capturas do V3 contra um backend de TESTE (driver falso). Uso:
 *   npx tsx scripts/screenshots-v3.ts <url-do-site> <pasta> <senha-de-teste> <token-de-teste> <url-api-de-teste>
 */
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const [url, dir, pass, token, api] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
const H = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
await fetch(`${api}/demo/reset`, { method: 'POST', headers: H });

const desk = await b.newPage({ viewport: { width: 1440, height: 900 } });
await desk.goto(`${url}#logistica`);
const sec = desk.locator('#logistica');
await sec.scrollIntoViewIfNeeded();
await desk.getByTestId('session-bar').waitFor();
await desk.getByTestId('open-login').click();
await desk.getByTestId('login-card').screenshot({ path: join(dir, 'v3-01-login.png') });
await desk.getByTestId('login-local').click();
await desk.getByTestId('session-bar').filter({ hasText: 'Administrador' }).waitFor();
await desk.getByRole('tab', { name: 'Expedição' }).click();
await desk.getByRole('button', { name: /Montar roteiro com \d+ paradas/ }).click();
await desk.getByLabel('Revisei a ordem, o motorista, o veículo e as janelas').check();
await desk.getByRole('button', { name: 'Confirmar roteiro' }).click();
await desk.getByRole('tab', { name: 'Motorista' }).click();
await desk.getByTestId('access-card').waitFor();
await desk.getByTestId('access-card').screenshot({ path: join(dir, 'v3-02-acesso-celular.png') });

const ph = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await ph.goto(`${url}motorista/`);
await ph.getByTestId('login-card').waitFor();
await ph.screenshot({ path: join(dir, 'v3-03-motorista-login.png') });
await ph.getByLabel('Usuário').fill('carlos');
await ph.getByLabel('Senha').fill(pass);
await ph.getByRole('button', { name: 'Entrar', exact: true }).click();
await ph.getByRole('button', { name: 'Começar rota' }).click();
await ph.getByTestId('current-stop').getByTestId('parked-toggle').click();
await ph.screenshot({ path: join(dir, 'v3-04-motorista-rota.png') });
await ph.getByTestId('current-stop').getByRole('button', { name: /^Navegar/ }).click();
await ph.getByTestId('nav-dialog').screenshot({ path: join(dir, 'v3-05-motorista-gps.png') });

await desk.getByRole('tab', { name: 'Acompanhamento' }).click();
await desk.getByTestId('tracking-route').filter({ hasText: 'em andamento' }).waitFor();
await desk.screenshot({ path: join(dir, 'v3-06-acompanhamento-tempo-real.png') });
await desk.getByRole('tab', { name: 'Integração WhatsApp' }).click();
await desk.getByTestId('wa-history').filter({ hasText: 'Simulada' }).waitFor();
await desk.getByTestId('wa-panel').screenshot({ path: join(dir, 'v3-07-whatsapp-fila-simulada.png') });
await b.close();
console.log('ok');
