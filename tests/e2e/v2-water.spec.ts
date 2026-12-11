import { expect, test, type Page } from '@playwright/test';

/** Testes E2E da V2: enchimento animado, hidromassagem, deslocamento, qualidade e recursos. */

type Fx = {
  levelY: number;
  drops: number;
  splashes: number;
  bubbles: number;
  activeJets: number;
  submergedJets: number;
  streamsVisible: number;
  paused: boolean;
  simTime: number;
  outside: number;
};
type Stats = { geometries: number; textures: number; programs: number; calls: number; dpr: number; renderer: string; software: boolean };

const errors = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
  const list: string[] = [];
  errors.set(page, list);
  page.on('console', (m) => {
    if (m.type() === 'error') list.push(m.text());
  });
  page.on('pageerror', (e) => list.push(String(e)));
});

async function openReady(page: Page) {
  await page.goto('/');
  await expect(page.locator('.viewer')).toHaveAttribute('data-model-source', 'glb', { timeout: 60_000 });
}

const fx = (page: Page) => page.evaluate(() => (window as unknown as { __spaFx: () => Fx }).__spaFx());
const stats = (page: Page) => page.evaluate(() => (window as unknown as { __spaStats: () => Stats }).__spaStats());
const pctOf = async (page: Page) => Number((await page.getByTestId('water-output').textContent())?.match(/(\d+)%/)?.[1]);

test('enchimento animado: filetes, respingos, pausa preserva nível, esvaziar reduz', async ({ page }) => {
  await openReady(page);
  const viewer = page.locator('.viewer');
  await page.getByRole('button', { name: 'Ligar água' }).click();
  await expect(viewer).toHaveAttribute('data-water-status', 'Enchendo');
  await expect.poll(async () => (await fx(page)).streamsVisible, { timeout: 15_000 }).toBe(2);
  await expect.poll(async () => (await fx(page)).splashes, { timeout: 15_000 }).toBeGreaterThan(0);
  await expect.poll(() => pctOf(page), { timeout: 20_000 }).toBeGreaterThanOrEqual(20);

  await page.getByRole('button', { name: 'Desligar', exact: true }).click();
  await expect(viewer).toHaveAttribute('data-water-status', 'Pausado');
  const kept = await pctOf(page);
  // o filete restante cai e some; o nível fica preservado
  await expect.poll(async () => (await fx(page)).streamsVisible, { timeout: 15_000 }).toBe(0);
  await page.waitForTimeout(800);
  expect(await pctOf(page)).toBe(kept);
  await expect(page.locator('.viewer-status')).toContainText(`Pausado · ${kept}%`);

  await page.getByRole('button', { name: 'Esvaziar' }).click();
  await expect(viewer).toHaveAttribute('data-water-status', 'Esvaziando');
  await expect.poll(() => pctOf(page), { timeout: 10_000 }).toBeLessThan(kept);
  const draining = await pctOf(page);
  expect(draining).toBeLessThan(kept);
  expect(draining).toBeGreaterThan(0);
  await expect(viewer).toHaveAttribute('data-water-status', 'Vazio', { timeout: 15_000 });
  expect((await fx(page)).outside).toBe(0);
  expect(errors.get(page)).toEqual([]);
});

test('limite máximo: enche até 100% (Cheio) e para', async ({ page }) => {
  await openReady(page);
  await page.locator('#water-level').fill('95');
  await page.getByRole('button', { name: 'Ligar água' }).click();
  await expect(page.locator('.viewer')).toHaveAttribute('data-water-status', 'Cheio', { timeout: 10_000 });
  await expect(page.getByTestId('water-output')).toHaveText('100% · Cheio');
  await expect(page.getByRole('button', { name: 'Ligar água' })).toBeDisabled();
  await expect.poll(async () => (await fx(page)).streamsVisible, { timeout: 15_000 }).toBe(0);
});

test('slider sincroniza nível, status, painel e cena', async ({ page }) => {
  await openReady(page);
  for (const p of [0, 25, 50, 75, 100]) {
    await page.locator('#water-level').fill(String(p));
    await expect(page.locator('.viewer')).toHaveAttribute('data-water', String(p));
    await expect(page.getByTestId('water-output')).toContainText(`${p}%`);
    await expect(page.locator('.viewer-status')).toContainText(`${p}%`);
  }
  // nível exibido na cena converge suavemente para o alvo (100% = 0,84 m; 40% ≈ 0,37 m)
  await expect.poll(async () => (await fx(page)).levelY, { timeout: 20_000 }).toBeGreaterThan(0.835);
  await page.locator('#water-level').fill('40');
  await expect.poll(async () => (await fx(page)).levelY, { timeout: 20_000 }).toBeLessThan(0.4);
  expect((await fx(page)).levelY).toBeGreaterThan(0.3);
});

test('hidromassagem: independente, só jatos submersos; sem água não funciona', async ({ page }) => {
  await openReady(page);
  const toggle = page.getByTestId('massage-toggle');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.viewer')).toHaveAttribute('data-massage', 'on');
  await expect(page.getByTestId('massage-output')).toContainText('sem água');
  await page.waitForTimeout(800);
  expect((await fx(page)).bubbles).toBe(0);
  expect((await fx(page)).activeJets).toBe(0);

  // 50%: só os jatos do poço cobertos
  await page.locator('#water-level').fill('50');
  await expect.poll(async () => (await fx(page)).bubbles, { timeout: 20_000 }).toBeGreaterThan(10);
  const mid = await fx(page);
  expect(mid.activeJets).toBe(mid.submergedJets);
  expect(mid.activeJets).toBeGreaterThan(0);
  expect(mid.activeJets).toBeLessThan(66);
  // 100%: mais jatos submersos
  await page.locator('#water-level').fill('100');
  await expect.poll(async () => (await fx(page)).activeJets, { timeout: 20_000 }).toBeGreaterThan(mid.activeJets);
  expect((await fx(page)).outside).toBe(0);

  // água pausada continua independente da hidromassagem
  await expect(page.locator('.viewer')).toHaveAttribute('data-water-status', 'Cheio');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(async () => (await fx(page)).bubbles, { timeout: 30_000 }).toBe(0);
  await expect(page.locator('.viewer')).toHaveAttribute('data-water', '100');
  expect(errors.get(page)).toEqual([]);
});

test('deslocamento: ocupantes sobem o nível; 12 a 100% limita com aviso', async ({ page }) => {
  await openReady(page);
  await page.locator('#water-level').fill('50');
  await page.locator('#occupants-range').fill('6');
  const with6 = await pctOf(page);
  expect(with6).toBeGreaterThan(50);
  await page.locator('#occupants-range').fill('12');
  expect(await pctOf(page)).toBeGreaterThan(with6);
  await page.locator('#occupants-range').fill('0');
  expect(await pctOf(page)).toBe(50);

  await page.locator('#water-level').fill('100');
  await page.locator('#occupants-range').fill('12');
  await expect(page.getByTestId('overflow-warning')).toBeVisible();
  await expect(page.locator('.viewer-status')).toContainText('Nível limitado ao máximo');
  expect(await pctOf(page)).toBe(100);
  expect(errors.get(page)).toEqual([]);
});

test('qualidade Econômico/Alto/Auto e liberação de recursos ao alternar', async ({ page, isMobile }) => {
  await openReady(page);
  const viewer = page.locator('.viewer');
  await page.locator('#water-level').fill('80');
  await page.getByTestId('massage-toggle').click();
  await page.getByText('Econômico', { exact: true }).click();
  await expect(viewer).toHaveAttribute('data-quality', 'economico');
  await expect(page.getByTestId('quality-output')).toContainText('Econômico');
  await expect.poll(async () => (await stats(page)).dpr, { timeout: 10_000 }).toBeLessThanOrEqual(1.25);
  await page.getByText('Alto', { exact: true }).click();
  await expect(viewer).toHaveAttribute('data-quality', 'alto');
  await page.waitForTimeout(800);
  const base = await stats(page);
  // alterna várias vezes: geometrias/texturas não devem crescer (recursos liberados)
  for (let i = 0; i < 4; i++) {
    await page.getByText('Econômico', { exact: true }).click();
    await page.waitForTimeout(300);
    await page.getByText('Alto', { exact: true }).click();
    await page.waitForTimeout(300);
  }
  await page.waitForTimeout(600);
  const after = await stats(page);
  expect(after.geometries).toBeLessThanOrEqual(base.geometries);
  expect(after.textures).toBeLessThanOrEqual(base.textures);
  await page.getByText('Auto', { exact: true }).click();
  await expect(page.getByTestId('quality-output')).toContainText('(automático)');
  // renderização por software (SwiftShader no CI local): Auto deve escolher Econômico
  if ((await stats(page)).software) await expect(viewer).toHaveAttribute('data-quality', 'economico');
  // no perfil móvel o Auto pode escolher Econômico; no desktop, conforme o FPS medido
  expect(['alto', 'economico']).toContain(await viewer.getAttribute('data-quality'));
  if (!isMobile) expect(errors.get(page)).toEqual([]);
});

test('redimensionamento mantém o canvas no tamanho do contêiner', async ({ page, isMobile }) => {
  await openReady(page);
  const sizes = isMobile
    ? [
        { width: 844, height: 390 },
        { width: 390, height: 844 },
      ]
    : [
        { width: 1100, height: 800 },
        { width: 820, height: 900 },
        { width: 1440, height: 900 },
      ];
  for (const s of sizes) {
    await page.setViewportSize(s);
    await expect
      .poll(async () =>
        page.locator('.viewer-canvas').evaluate((el) => {
          const c = el.querySelector('canvas')!;
          const r = el.getBoundingClientRect();
          return Math.abs(c.clientWidth - r.width) <= 2 && Math.abs(c.clientHeight - r.height) <= 2;
        }),
      )
      .toBe(true);
    const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
    expect(r.sw).toBeLessThanOrEqual(r.iw);
  }
  expect(errors.get(page)).toEqual([]);
});

test('BUG-004: recursos de GPU estáveis durante o enchimento', async ({ page }) => {
  await openReady(page);
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Ligar água' }).click();
  await expect.poll(async () => (await fx(page)).streamsVisible, { timeout: 15_000 }).toBe(2);
  const a = await stats(page);
  await expect.poll(() => pctOf(page), { timeout: 20_000 }).toBeGreaterThanOrEqual(40);
  const b = await stats(page);
  expect(b.geometries).toBeLessThanOrEqual(a.geometries + 1);
  expect(b.textures).toBeLessThanOrEqual(a.textures + 1);
});

test('aba oculta pausa os efeitos', async ({ page }) => {
  await openReady(page);
  await page.locator('#water-level').fill('80');
  await page.getByTestId('massage-toggle').click();
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(200);
  const a = await fx(page);
  await page.waitForTimeout(600);
  const b = await fx(page);
  expect(b.paused).toBe(true);
  expect(b.simTime).toBe(a.simTime);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(async () => (await fx(page)).simTime, { timeout: 10_000 }).toBeGreaterThan(b.simTime);
});

test('movimento reduzido: sem partículas, nível e status funcionam', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openReady(page);
  await page.getByRole('button', { name: 'Ligar água' }).click();
  await expect.poll(() => pctOf(page), { timeout: 8000 }).toBeGreaterThan(10);
  await page.getByTestId('massage-toggle').click();
  await page.waitForTimeout(500);
  const f = await fx(page);
  expect(f.bubbles + f.splashes + f.drops).toBe(0);
  await page.getByRole('button', { name: 'Desligar', exact: true }).click();
  await expect(page.locator('.viewer')).toHaveAttribute('data-water-status', 'Pausado');
  expect(errors.get(page)).toEqual([]);
});

test('controles novos acessíveis por teclado', async ({ page, isMobile }) => {
  test.skip(isMobile, 'teclado físico: desktop');
  await openReady(page);
  const toggle = page.getByTestId('massage-toggle');
  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('radio', { name: 'Alto' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Econômico' })).toBeChecked();
  await expect(page.locator('.viewer')).toHaveAttribute('data-quality', 'economico');
});
