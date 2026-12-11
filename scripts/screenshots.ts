/**
 * Captura screenshots reais da aplicação em execução (Chromium do Playwright).
 * Uso: npx tsx scripts/screenshots.ts [baseUrl] [outDir] [filtro]
 *   baseUrl padrão: http://127.0.0.1:5173/   outDir padrão: docs/screenshots
 */
import { chromium, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const base = process.argv[2] ?? 'http://127.0.0.1:5173/';
const out = process.argv[3] ?? 'docs/screenshots';
const only = process.argv[4];
mkdirSync(out, { recursive: true });

async function setRange(page: Page, id: string, value: number) {
  await page.locator(`#${id}`).fill(String(value));
}

async function ready(page: Page) {
  await page.waitForSelector('.viewer[data-model-source="glb"], .viewer[data-model-source="procedural"]', { timeout: 60000 });
  await page.waitForTimeout(1500);
}

const shots: { name: string; w: number; h: number; water: number; occ: number; viewerOnly?: boolean; camera?: [number, number, number] }[] = [
  { name: 'desktop-vazio', w: 1440, h: 900, water: 0, occ: 0 },
  { name: 'desktop-cheio', w: 1440, h: 900, water: 100, occ: 0 },
  { name: 'desktop-12-ocupantes', w: 1440, h: 900, water: 75, occ: 12 },
  { name: 'cena-12-ocupantes-detalhe', w: 1440, h: 900, water: 75, occ: 12, viewerOnly: true },
  { name: 'cena-12-ocupantes-topo', w: 1440, h: 900, water: 0, occ: 12, viewerOnly: true, camera: [0, -0.7, 0.85] },
  { name: 'cena-vazio-detalhe', w: 1440, h: 900, water: 0, occ: 0, viewerOnly: true },
  { name: 'cena-agua-50', w: 1440, h: 900, water: 50, occ: 0, viewerOnly: true },
  { name: 'mobile-vazio', w: 390, h: 844, water: 0, occ: 0 },
  { name: 'mobile-cheio-ocupantes', w: 390, h: 844, water: 100, occ: 6 },
  { name: 'mobile-cena-12-ocupantes', w: 390, h: 844, water: 75, occ: 12, viewerOnly: true },
];

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
for (const s of shots) {
  if (only && !s.name.includes(only)) continue;
  const mobile = s.w < 600;
  const ctx = await browser.newContext({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile });
  const page = await ctx.newPage();
  await page.goto(base);
  await ready(page);
  await setRange(page, 'water-level', s.water);
  await setRange(page, 'occupants-range', s.occ);
  if (s.camera) {
    await page.evaluate(([a, p, z]) => (window as unknown as { __spaCamera: () => { nudge: (a: number, p: number, z: number) => void } }).__spaCamera()?.nudge(a, p, z), s.camera);
  }
  await page.waitForTimeout(1500);
  const file = `${out}/${s.name}.png`;
  if (s.viewerOnly) {
    // rola o cartão para logo abaixo do cabeçalho fixo e recorta pela caixa visível
    await page.locator('.visual-card').evaluate((el) => {
      el.scrollIntoView({ block: 'start' });
      window.scrollBy(0, -(document.querySelector('.site-header')?.getBoundingClientRect().height ?? 0) - 8);
    });
    await page.waitForTimeout(300);
    const box = (await page.locator('.visual-card').boundingBox())!;
    await page.screenshot({ path: file, clip: box });
  }
  else if (mobile) await page.screenshot({ path: file, fullPage: true });
  else await page.screenshot({ path: file });
  console.log('ok', file);
  await ctx.close();
}
await browser.close();
