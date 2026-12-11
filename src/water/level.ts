import { buildProfile, floorY } from '../model/profile.ts';
import type { SpaModelConfig } from '../model/types.ts';

export type WaterMode = 'idle' | 'filling' | 'draining';

/** Velocidade visual de enchimento/esvaziamento (% do nível por segundo). */
export const WATER_RATE = 9;

/** Altura mínima de lâmina d'água acima do fundo (evita z-fighting com o piso). */
export const WATER_FLOOR_OFFSET = 0.004;

/**
 * Converte o percentual (nível visual, NÃO volume nem litros) para a altura Y
 * da superfície: 0% = fundo, 100% = nível máximo configurado.
 */
export function percentToY(config: SpaModelConfig, pct: number): number {
  const floor = floorY(buildProfile(config.dimensions, config.shell)) + WATER_FLOOR_OFFSET;
  const p = clampPct(pct);
  return floor + (p / 100) * (config.water.maxLevelY - floor);
}

export function clampPct(pct: number): number {
  if (!Number.isFinite(pct)) return 0;
  return Math.min(100, Math.max(0, pct));
}

/** Avança o nível no tempo; ao atingir o limite o modo volta para "idle". */
export function stepWater(pct: number, mode: WaterMode, dt: number, rate = WATER_RATE): { pct: number; mode: WaterMode } {
  if (mode === 'idle' || dt <= 0) return { pct: clampPct(pct), mode };
  const next = clampPct(pct + (mode === 'filling' ? 1 : -1) * rate * dt);
  if (mode === 'filling' && next >= 100) return { pct: 100, mode: 'idle' };
  if (mode === 'draining' && next <= 0) return { pct: 0, mode: 'idle' };
  return { pct: next, mode };
}
