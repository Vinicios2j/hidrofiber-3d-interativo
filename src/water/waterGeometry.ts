import { roundedRectContour, type ContourCounts } from '../model/contour.ts';
import { cavitySectionAt, type ShellProfile } from '../model/profile.ts';

export interface WaterSurfaceData {
  positions: Float32Array;
  indices: Uint32Array;
  /** Peso da ondulação por vértice (0 na borda → 1 no centro). */
  rippleWeight: Float32Array;
  y: number;
  /** Seção da cavidade usada (meias-medidas e raio já recuados). */
  a: number;
  b: number;
  r: number;
}

/** Recuo da lâmina d'água em relação à parede (evita que a água "atravesse" o casco). */
export const WATER_WALL_GAP = 0.003;

const COUNTS: ContourCounts = { corner: 10, long: 14, short: 8 };

/**
 * Superfície da água na altura y: contorno interno exato da cavidade naquela altura
 * (calculado do mesmo perfil do casco), triangulado em anéis concêntricos.
 */
export function buildWaterSurface(profile: ShellProfile, y: number, rings = 14): WaterSurfaceData | null {
  const sec = cavitySectionAt(profile, y);
  if (!sec) return null;
  const a = sec.a - WATER_WALL_GAP;
  const b = sec.b - WATER_WALL_GAP;
  const r = Math.max(0.005, sec.r - WATER_WALL_GAP);
  const outer = roundedRectContour(a, b, r, COUNTS);
  const n = outer.length;
  const positions = new Float32Array((rings * n + 1) * 3);
  const rippleWeight = new Float32Array(rings * n + 1);
  for (let k = 0; k < rings; k++) {
    const f = 1 - k / rings;
    const w = Math.min(1, (1 - f) * 4); // ondulação nula na borda, cresce para dentro
    for (let j = 0; j < n; j++) {
      const o = k * n + j;
      positions[o * 3] = outer[j][0] * f;
      positions[o * 3 + 1] = y;
      positions[o * 3 + 2] = outer[j][1] * f;
      rippleWeight[o] = w * w * (3 - 2 * w);
    }
  }
  const c = rings * n;
  positions[c * 3 + 1] = y;
  rippleWeight[c] = 1;
  const idx: number[] = [];
  for (let k = 0; k < rings - 1; k++) {
    for (let j = 0; j < n; j++) {
      const j1 = (j + 1) % n;
      const p0 = k * n + j;
      const p1 = k * n + j1;
      const q0 = (k + 1) * n + j;
      const q1 = (k + 1) * n + j1;
      // normal para +Y
      idx.push(p0, q1, p1, p0, q0, q1);
    }
  }
  const lastRing = (rings - 1) * n;
  for (let j = 0; j < n; j++) idx.push(lastRing + j, c, lastRing + ((j + 1) % n));
  return { positions, indices: new Uint32Array(idx), rippleWeight, y, a, b, r };
}
