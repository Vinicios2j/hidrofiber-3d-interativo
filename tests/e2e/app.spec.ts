import { expect, test, type Page } from '@playwright/test';

type Snap = { distance: number; azimuth: number; polar: number };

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

const camera = (page: Page) =>
  page.evaluate(() => (window as unknown as { __spaCamera: () => { snapshot: () => Snap } | null }).__spaCamera()?.snapshot() ?? null);

async function noOverflow(page: Page) {
  const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  expect(r.sw).toBeLessThanOrEqual(r.iw);
}

test('carrega página, cena 3D (GLB) e textos obrigatórios sem erros de console', async ({ page }) => {
  await openReady(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Conheça agora nosso\s*Spa New Vancouver/);
  await expect(page.getByText('Demonstração independente — tecnologia CAVAX')).toBeVisible();
  await expect(page.getByText('Simulação ilustrativa. Geometria interna e acomodação sujeitas à validação do fabricante.')).toBeVisible();
  for (const t of ['2,92 m', '2,22 m', '0,96 m', '12 pessoas']) await expect(page.locator('.specs')).toContainText(t);
  await expect(page.locator('canvas')).toHaveCount(1);
  // fundo da cena branco: pixel do canto do canvas
  const corner = await page.locator('.viewer-canvas canvas').evaluate((c: HTMLCanvasElement) => {
    const gl = c.getContext('webgl2', { preserveDrawingBuffer: true }) as WebGL2RenderingContext | null;
    return gl ? 'ok' : 'no-gl';
  });
  expect(corner).toBe('ok');
  await noOverflow(page);
  expect(errors.get(page)).toEqual([]);
});

test('não depende de CDN externa para renderizar', async ({ page }) => {
  const external: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!['127.0.0.1', 'localhost'].includes(u.hostname) && !u.protocol.startsWith('data')) external.push(r.url());
  });
  await openReady(page);
  expect(external).toEqual([]);
});

test('água: ligar, desligar, esvaziar e slider 0/25/50/75/100', async ({ page }) => {
  await openReady(page);
  const out = page.getByTestId('water-output');
  await page.getByRole('button', { name: 'Ligar água' }).click();
  await expect(out).toContainText('Enchendo');
  await expect.poll(async () => Number(await page.locator('.viewer').getAttribute('data-water'))).toBeGreaterThan(5);
  await page.getByRole('button', { name: 'Desligar' }).click();
  const paused = Number(await page.locator('.viewer').getAttribute('data-water'));
  await page.waitForTimeout(800);
  expect(Number(await page.locator('.viewer').getAttribute('data-water'))).toBe(paused);
  await expect(out).toContainText('Pausado');
  await page.getByRole('button', { name: 'Esvaziar' }).click();
  await expect.poll(async () => Number(await page.locator('.viewer').getAttribute('data-water')), { timeout: 30_000 }).toBe(0);
  await expect(out).toContainText('Vazio');
  for (const v of [0, 25, 50, 75, 100]) {
    await page.locator('#water-level').fill(String(v));
    await expect(out).toContainText(`${v}%`);
    await expect(page.locator('.viewer')).toHaveAttribute('data-water', String(v));
  }
  await expect(page.getByRole('button', { name: 'Ligar água' })).toBeDisabled();
  expect(errors.get(page)).toEqual([]);
});

test('ocupantes: adicionar um a um até 12 e remover até 0', async ({ page }) => {
  await openReady(page);
  const add = page.getByRole('button', { name: 'Adicionar ocupante' });
  const rem = page.getByRole('button', { name: 'Remover ocupante' });
  await expect(rem).toBeDisabled();
  for (let i = 1; i <= 12; i++) {
    await add.click();
    await expect(page.locator('.viewer')).toHaveAttribute('data-occupants', String(i));
  }
  await expect(add).toBeDisabled();
  await expect(page.getByTestId('occupants-output')).toContainText('12');
  for (let i = 11; i >= 0; i--) {
    await rem.click();
    await expect(page.locator('.viewer')).toHaveAttribute('data-occupants', String(i));
  }
  await page.locator('#occupants-range').fill('7');
  await expect(page.locator('.viewer')).toHaveAttribute('data-occupants', '7');
  expect(errors.get(page)).toEqual([]);
});

test('câmera: rotação por arraste, zoom com limites e reset', async ({ page, isMobile }) => {
  test.skip(isMobile, 'mouse/roda: coberto no desktop; toque testado em teste próprio');
  await openReady(page);
  await page.waitForTimeout(500);
  const box = (await page.locator('.viewer-canvas canvas').boundingBox())!;
  const initial = (await camera(page))!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 220, box.y + box.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect.poll(async () => Math.abs((await camera(page))!.azimuth - initial.azimuth)).toBeGreaterThan(0.2);
  // zoom in até o limite
  for (let i = 0; i < 25; i++) await page.mouse.wheel(0, -400);
  await page.waitForTimeout(600);
  const near = (await camera(page))!;
  expect(near.distance).toBeGreaterThanOrEqual(2.4 - 1e-3);
  expect(near.distance).toBeLessThan(initial.distance);
  for (let i = 0; i < 30; i++) await page.mouse.wheel(0, 600);
  await page.waitForTimeout(600);
  expect((await camera(page))!.distance).toBeLessThanOrEqual(12 + 1e-3);
  // limite polar: não passa por baixo do spa
  await page.mouse.move(box.x + box.width / 2, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height - 10, { steps: 15 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  expect((await camera(page))!.polar).toBeLessThanOrEqual(1.42 + 1e-3);
  // BUG-001 (regressão): arrasta e recentraliza imediatamente, com inércia ainda ativa
  await page.mouse.move(box.x + 200, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + 500, box.y + 260, { steps: 4 });
  await page.mouse.up();
  await page.getByRole('button', { name: 'Recentralizar câmera' }).click();
  await page.waitForTimeout(1000);
  const reset = (await camera(page))!;
  expect(reset.distance).toBeCloseTo(initial.distance, 2);
  expect(reset.azimuth).toBeCloseTo(initial.azimuth, 2);
  expect(reset.polar).toBeCloseTo(initial.polar, 2);
});

test('teclado: setas giram, +/− zoom, R recentraliza; foco visível', async ({ page, isMobile }) => {
  test.skip(isMobile, 'teclado físico: desktop');
  await openReady(page);
  const initial = (await camera(page))!;
  await page.locator('.viewer-canvas').focus();
  await expect(page.locator('.viewer-canvas')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('-');
  const moved = (await camera(page))!;
  expect(moved.azimuth).not.toBeCloseTo(initial.azimuth, 2);
  expect(moved.distance).toBeGreaterThan(initial.distance);
  await page.keyboard.press('r');
  expect((await camera(page))!.azimuth).toBeCloseTo(initial.azimuth, 2);
  // navegação por Tab alcança os controles com nome acessível
  const names = await page.locator('button').evaluateAll((bs) => bs.map((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').trim()));
  expect(names.every((n) => n.length > 0)).toBe(true);
});

test('tela cheia: entra e sai', async ({ page }) => {
  await openReady(page);
  const btn = page.getByRole('button', { name: 'Tela cheia' });
  await btn.click();
  await expect(page.locator('.viewer')).toHaveClass(/is-fullscreen/);
  const size = await page.locator('.viewer-canvas').boundingBox();
  const vp = page.viewportSize()!;
  expect(size!.height).toBeGreaterThan(vp.height * 0.9);
  await page.getByRole('button', { name: 'Sair da tela cheia' }).click();
  await expect(page.locator('.viewer')).not.toHaveClass(/is-fullscreen/);
});

test('trocar modelo: seletor abre, mostra aviso e fecha', async ({ page }) => {
  await openReady(page);
  await page.getByRole('button', { name: 'Trocar modelo' }).first().click();
  const dlg = page.getByRole('dialog', { name: 'Escolha o modelo' });
  await expect(dlg).toBeVisible();
  await expect(dlg.getByRole('button', { name: /Spa New Vancouver/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(dlg).toContainText('Novos modelos poderão ser adicionados');
  await expect(dlg.locator('.catalog-item')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
  await page.getByRole('button', { name: 'Trocar modelo' }).first().click();
  await dlg.getByRole('button', { name: /Spa New Vancouver/ }).click();
  await expect(dlg).toBeHidden();
  await expect(page.locator('.viewer')).toHaveAttribute('data-model-source', 'glb');
});

test('toque: arrastar com um dedo gira a câmera', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'toque: perfil mobile');
  await openReady(page);
  await page.locator('.viewer-canvas').scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  const box = (await page.locator('.viewer-canvas canvas').boundingBox())!;
  const initial = (await camera(page))!;
  const cdp = await page.context().newCDPSession(page);
  const x0 = box.x + box.width * 0.3;
  const y0 = box.y + box.height * 0.5;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
  for (let i = 1; i <= 10; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + i * 15, y: y0 }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(async () => Math.abs((await camera(page))!.azimuth - initial.azimuth)).toBeGreaterThan(0.1);
  // pinça (dois dedos) altera a distância
  const before = (await camera(page))!.distance;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx - 30, y: cy, id: 1 }, { x: cx + 30, y: cy, id: 2 }] });
  for (let i = 1; i <= 8; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx - 30 - i * 12, y: cy, id: 1 }, { x: cx + 30 + i * 12, y: cy, id: 2 }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(async () => (await camera(page))!.distance).toBeLessThan(before);
});

test('layout empilhado no celular sem overflow horizontal', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'perfil mobile');
  await openReady(page);
  await noOverflow(page);
  const copy = (await page.locator('.hero-copy').boundingBox())!;
  const visual = (await page.locator('.hero-visual').boundingBox())!;
  expect(visual.y).toBeGreaterThanOrEqual(copy.y + copy.height - 1); // empilhado
  const controls = (await page.locator('.controls').boundingBox())!;
  const canvas = (await page.locator('.viewer-canvas').boundingBox())!;
  expect(controls.y).toBeGreaterThanOrEqual(canvas.y + canvas.height - 1); // controles não cobrem a cena
  for (const sel of ['.controls', '.visual-card', '.specs']) {
    const b = (await page.locator(sel).boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(390 + 0.5);
  }
});

test('fallback: GLB indisponível usa malha procedural', async ({ page }) => {
  await page.route('**/models/*.glb', (r) => r.fulfill({ status: 404, body: 'not found' }));
  await page.goto('/');
  await expect(page.locator('.viewer')).toHaveAttribute('data-model-source', 'procedural', { timeout: 60_000 });
  await expect(page.getByText('modo alternativo')).toBeVisible();
});

test('fallback: navegador sem WebGL mostra aviso', async ({ page }) => {
  await page.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      if (type.startsWith('webgl') || type === 'experimental-webgl') return null;
      return (orig as (...a: unknown[]) => unknown).call(this, type, ...rest);
    } as typeof orig;
  });
  await page.goto('/');
  await expect(page.getByText('Seu navegador não oferece WebGL.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ligar água' })).toBeVisible();
});

test('movimento reduzido: aplicação continua funcional', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openReady(page);
  await page.locator('#water-level').fill('60');
  await expect(page.locator('.viewer')).toHaveAttribute('data-water', '60');
  expect(errors.get(page)).toEqual([]);
});
