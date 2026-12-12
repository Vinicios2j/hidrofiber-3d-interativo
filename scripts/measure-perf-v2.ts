/**
 * V2: mede FPS e tempos de quadro (rAF) por perfil de qualidade e estado da água.
 * Modos: "gpu" (ANGLE/OpenGL com a GPU da máquina) ou "software" (SwiftShader, CPU).
 * Uso: npx tsx scripts/measure-perf-v2.ts [url] [gpu|software] [segundos]
 * Os números valem só para a máquina e o navegador headless usados; não são promessa.
 */
import { chromium } from '@playwright/test';

const url = process.argv[2] ?? 'http://127.0.0.1:4173/';
const mode = process.argv[3] ?? 'gpu';
const secs = Number(process.argv[4] ?? 4);
const args = mode === 'software' ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=gl', '--ignore-gpu-blocklist', '--enable-gpu'];
const browser = await chromium.launch({ args });
const SAMPLE = `new Promise((res) => { const d = []; let last = performance.now(); const t0 = last;
  const tick = (t) => { d.push(t - last); last = t; if (t - t0 < ${secs * 1000}) requestAnimationFrame(tick); else {
    d.shift(); d.sort((a, b) => a - b); const sum = d.reduce((a, b) => a + b, 0);
    res({ fps: (d.length * 1000) / sum, med: d[Math.floor(d.length * 0.5)], p95: d[Math.floor(d.length * 0.95)], max: d[d.length - 1] }); } };
  requestAnimationFrame(tick); })`;
const rows: string[] = [];
for (const vp of [
  { name: 'desktop 1440x900', width: 1440, height: 900, mobile: false },
  { name: 'mobile 390x844', width: 390, height: 844, mobile: true },
]) {
  for (const q of ['Alto', 'Econômico']) {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.mobile, hasTouch: vp.mobile, deviceScaleFactor: vp.mobile ? 2 : 1 });
    const page = await ctx.newPage();
    await page.goto(url);
    await page.waitForSelector('.viewer[data-model-source="glb"]', { timeout: 120000 });
    await page.getByText(q, { exact: true }).click();
    await page.locator('.viewer').scrollIntoViewIfNeeded();
    await page.waitForTimeout(1500);
    const st = (await page.evaluate('window.__spaStats()')) as { renderer: string; software: boolean; dpr: number };
    const m = async (label: string) => {
      const r = (await page.evaluate(SAMPLE)) as { fps: number; med: number; p95: number; max: number };
      rows.push(`| ${vp.name} | ${q} | ${label} | ${r.fps.toFixed(1)} | ${r.med.toFixed(1)} | ${r.p95.toFixed(1)} | ${r.max.toFixed(1)} | ${st.dpr} |`);
    };
    await m('vazio');
    await page.getByRole('button', { name: /Ligar água/ }).click();
    await page.waitForTimeout(500);
    await m('enchendo (filetes)');
    await page.locator('#water-level').fill('75');
    await page.locator('#occupants-range').fill('12');
    await page.getByTestId('massage-toggle').click();
    await page.waitForTimeout(1500);
    await m('75% + 12 + hidromassagem');
    if (rows.length <= 3) console.log(`renderizador: ${st.renderer} | software: ${st.software}`);
    await ctx.close();
  }
}
console.log(`modo ${mode}, amostra ${secs}s por estado`);
console.log('| viewport | perfil | estado | fps médio | quadro mediano (ms) | p95 (ms) | pior (ms) | DPR |\n|---|---|---|---|---|---|---|---|');
console.log(rows.join('\n'));
await browser.close();
