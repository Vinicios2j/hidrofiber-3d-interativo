import { expect, test } from '@playwright/test';

/** Só para o build estático (playwright.pages.config.ts): nenhuma chamada ao servidor, /motorista funciona offline. */
test.skip(!process.env.HF_PAGES, 'roda só com playwright.pages.config.ts');

test('versão online: sem chamadas a /api, logística local e /motorista com o mesmo navegador', async ({ page, isMobile }) => {
  const api: string[] = [];
  const errors: string[] = [];
  page.on('request', (r) => r.url().includes('/api/') && api.push(r.url()));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('./#logistica');
  await expect(page.getByTestId('session-bar')).toContainText('Versão online de demonstração');
  await expect(page.getByTestId('open-login')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Integração WhatsApp' }).click();
  await expect(page.getByTestId('wa-offline')).toContainText('Versão online sem servidor');
  await page.getByRole('tab', { name: 'Expedição' }).click();
  await page.getByRole('button', { name: /Montar roteiro com 3 paradas/ }).click();
  await page.getByLabel('Revisei a ordem, o motorista, o veículo e as janelas').check();
  await page.getByRole('button', { name: 'Confirmar roteiro' }).click();

  await page.goto('./motorista/');
  await expect(page.getByTestId('static-note')).toBeVisible();
  await page.getByRole('button', { name: 'Começar rota' }).click();
  await expect(page.getByTestId('route-status')).toHaveText('Em rota');
  await expect(page.getByTestId('current-stop')).toContainText('Parada 1 de 3');
  if (isMobile) expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  // volta ao site: o acompanhamento vê a rota iniciada no /motorista (mesmo armazenamento local)
  await page.goto('./#logistica');
  await page.getByRole('tab', { name: 'Acompanhamento' }).click();
  await expect(page.getByTestId('tracking-route')).toContainText('em andamento');
  expect(api).toEqual([]);
  expect(errors).toEqual([]);
});
