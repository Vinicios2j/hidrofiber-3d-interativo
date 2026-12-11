/**
 * Mede quadros por segundo (requestAnimationFrame) e tempo até o modelo carregar.
 * Modos: "gpu" (ANGLE/OpenGL com a GPU da máquina) ou "software" (SwiftShader, CPU —
 * serve só para comparar estados, não representa aparelho real).
 * Uso: npx tsx scripts/measure-perf.ts [url] [gpu|software]
 */
import { chromium } from '@playwright/test';

const url = process.argv[2] ?? 'http://127.0.0.1:4173/';
const mode = process.argv[3] ?? 'gpu';
const args = mode === 'software' ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=gl', '--ignore-gpu-blocklist', '--enable-gpu'];
const browser = await chromium.launch({ args });
{
  const p = await browser.newPage();
  const gpu = await p.evaluate(`(() => { const gl = document.createElement('canvas').getContext('webgl2'); const e = gl && gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'desconhecido'; })()`);
  console.log(`renderizador: ${gpu}`);
  await p.close();
}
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
  // código como string: evita helpers injetados pelo transpilador (ex.: __name)
  const FPS_JS = `new Promise((res) => { let n = 0; const t0 = performance.now();
    const tick = () => { n++; if (performance.now() - t0 < 4000) requestAnimationFrame(tick); else res((n * 1000) / (performance.now() - t0)); };
    requestAnimationFrame(tick); })`;
  const fps = async () => (await page.evaluate(FPS_JS)) as number;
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
