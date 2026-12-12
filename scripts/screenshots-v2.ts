/**
 * Evidências visuais da V2 (Chromium do Playwright):
 *  - matriz de níveis 0/25/50/75/100% × 0/6/12 ocupantes (desktop 1440×900 e celular 390×844);
 *  - capturas de página, hidromassagem, enchimento e perfil Econômico;
 *  - vídeos curtos (.webm) do enchimento e da hidromassagem.
 * Uso: npx tsx scripts/screenshots-v2.ts [baseUrl] [outDir] [gpu|software] [matriz|extras|video]
 * "gpu" usa a GPU da máquina (ANGLE/OpenGL); "software" usa SwiftShader.
 */
import { chromium, type Browser, type Page } from '@playwright/test';
import { mkdirSync, renameSync } from 'node:fs';

const base = process.argv[2] ?? 'http://127.0.0.1:5173/';
const out = process.argv[3] ?? 'docs/screenshots/v2';
const mode = process.argv[4] ?? 'gpu';
const only = process.argv[5];
mkdirSync(out, { recursive: true });

const args = mode === 'software' ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=gl', '--ignore-gpu-blocklist', '--enable-gpu'];

async function open(browser: Browser, w: number, h: number, video?: string) {
  const mobile = w < 600;
  const ctx = await browser.newContext({
    viewport: { width: w, height: h },
    deviceScaleFactor: mobile ? 2 : 1,
    isMobile: mobile,
    hasTouch: mobile,
    ...(video ? { recordVideo: { dir: video, size: { width: w, height: h } } } : {}),
  });
  const page = await ctx.newPage();
  await page.goto(base);
  await page.waitForSelector('.viewer[data-model-source="glb"]', { timeout: 60000 });
  await page.getByText('Alto', { exact: true }).click(); // evidências no perfil Alto (o Auto poderia variar)
  await page.waitForTimeout(1200);
  return { ctx, page };
}

async function viewerShot(page: Page, file: string) {
  // rola o cartão para logo abaixo do cabeçalho fixo e recorta pela caixa visível
  await page.locator('.visual-card').evaluate((el) => {
    el.scrollIntoView({ block: 'start' });
    window.scrollBy(0, -(document.querySelector('.site-header')?.getBoundingClientRect().height ?? 0) - 8);
  });
  await page.waitForTimeout(250);
  const box = (await page.locator('.visual-card').boundingBox())!;
  await page.screenshot({ path: file, clip: box });
}

async function set(page: Page, water: number, occ: number) {
  await page.locator('#occupants-range').fill(String(occ));
  await page.locator('#water-level').fill(String(water)); // o slider define o nível resultante
  await page.waitForTimeout(1800); // transição suave do nível + ondas de deslocamento assentarem
}

const browser = await chromium.launch({ args });

if (!only || only === 'matriz') {
  for (const vp of [
    { tag: 'desktop', w: 1440, h: 900 },
    { tag: 'mobile', w: 390, h: 844 },
  ]) {
    const { ctx, page } = await open(browser, vp.w, vp.h);
    for (const occ of [0, 6, 12]) {
      for (const water of [0, 25, 50, 75, 100]) {
        await set(page, water, occ);
        const file = `${out}/matriz-${vp.tag}-agua${String(water).padStart(3, '0')}-ocup${String(occ).padStart(2, '0')}.png`;
        await viewerShot(page, file);
        console.log('ok', file);
      }
    }
    await ctx.close();
  }
}

if (!only || only === 'extras') {
  const { ctx, page } = await open(browser, 1440, 900);
  // página completa: 75% com 6 ocupantes e hidromassagem
  await set(page, 75, 6);
  await page.getByTestId('massage-toggle').click();
  await page.waitForTimeout(2500);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/pagina-desktop-75-6-hidro.png` });
  // detalhe da hidromassagem (aproximação)
  await page.evaluate(() => (window as unknown as { __spaCamera: () => { nudge: (a: number, p: number, z: number) => void } }).__spaCamera().nudge(0.2, 0.05, 0.55));
  await page.waitForTimeout(1500);
  await viewerShot(page, `${out}/detalhe-hidromassagem.png`);
  await page.getByTestId('massage-toggle').click();
  // enchimento: filetes, respingos e ondas de impacto
  await set(page, 0, 0);
  await page.evaluate(() => (window as unknown as { __spaCamera: () => { reset: () => void } }).__spaCamera().reset());
  await page.getByRole('button', { name: 'Ligar água' }).click();
  await page.waitForTimeout(1500);
  await viewerShot(page, `${out}/enchendo-inicio.png`);
  await page.evaluate(() => (window as unknown as { __spaCamera: () => { nudge: (a: number, p: number, z: number) => void } }).__spaCamera().nudge(0.35, 0.05, 0.6));
  await page.waitForTimeout(2600);
  await viewerShot(page, `${out}/enchendo-detalhe-filete.png`);
  await page.getByRole('button', { name: 'Desligar', exact: true }).click();
  // extravasamento limitado com aviso
  await page.evaluate(() => (window as unknown as { __spaCamera: () => { reset: () => void } }).__spaCamera().reset());
  await set(page, 100, 12);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator('.controls').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${out}/aviso-nivel-limitado.png` });
  // perfil Econômico (sem refração por render target)
  await set(page, 75, 6);
  await page.getByText('Econômico', { exact: true }).click();
  await page.waitForTimeout(1500);
  await viewerShot(page, `${out}/perfil-economico-75-6.png`);
  await ctx.close();
  // celular: página completa
  const m = await open(browser, 390, 844);
  await set(m.page, 50, 6);
  await m.page.getByTestId('massage-toggle').click();
  await m.page.waitForTimeout(2000);
  await m.page.evaluate(() => window.scrollTo(0, 0));
  await m.page.screenshot({ path: `${out}/pagina-mobile-50-6-hidro.png`, fullPage: true });
  await m.ctx.close();
}

if (!only || only === 'video') {
  const dir = `${out}/video-tmp`;
  // enchimento completo (desktop), depois hidromassagem
  const { ctx, page } = await open(browser, 1280, 800, dir);
  await page.locator('.visual-card').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: 'Ligar água' }).click();
  await page.waitForTimeout(13000);
  await page.getByTestId('massage-toggle').click();
  await page.locator('.visual-card').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(6000);
  await page.locator('#occupants-range').fill('6');
  await page.locator('.visual-card').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(4000);
  const v = page.video();
  await ctx.close();
  if (v) renameSync(await v.path(), `${out}/video-enchimento-hidromassagem.webm`);
  console.log('ok vídeo');
}

await browser.close();
