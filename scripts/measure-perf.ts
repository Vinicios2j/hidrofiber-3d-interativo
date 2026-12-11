/**
 * Mede quadros por segundo (requestAnimationFrame) e tempo até o modelo carregar.
 * ATENÇÃO: em headless o WebGL roda por software (SwiftShader, CPU) — os números
 * servem para comparar estados entre si, não representam GPU real.
 * Uso: npx tsx scripts/measure-perf.ts [url]
 */
import { chromium } from '@playwright/test';

const url = process.argv[2] ?? 'http://127.0.0.1:4173/';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
for (const vp of [
  { name: 'desktop 1440x900', width: 1440, height: 900, mobile: false },
  { name: 'mobile 390x844', width: 390, height: 844, mobile: true },
]) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.mobile, hasTouch: vp.mobile, deviceScaleFactor: vp.mobile ? 2 : 1 });
  const page = await ctx.newPage();
  const t0 = Date.now();
  await page.goto(url);
  await page.waitForSelector('.viewer[data-model-source="glb"]', { timeout: 90000 });
  const loadMs = Date.now() - t0;
  const fps = async () =>
    page.evaluate(
      () =>
        new Promise<number>((res) => {
          let n = 0;
          const start = performance.now();
          const tick = () => {
            n++;
            if (performance.now() - start < 4000) requestAnimationFrame(tick);
            else res((n * 1000) / (performance.now() - start));
          };
          requestAnimationFrame(tick);
        }),
    );
  await page.waitForTimeout(1500);
  const empty = await fps();
  await page.locator('#water-level').fill('75');
  await page.locator('#occupants-range').fill('12');
  await page.waitForTimeout(1500);
  const full = await fps();
  console.log(`${vp.name}: modelo pronto em ${loadMs} ms | vazio ${empty.toFixed(1)} fps | água 75% + 12 ocupantes ${full.toFixed(1)} fps`);
  await ctx.close();
}
await browser.close();
