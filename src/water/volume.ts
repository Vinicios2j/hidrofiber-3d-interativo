import { buildProfile, cavitySectionAt, floorY, type ShellProfile } from '../model/profile.ts';
import type { SpaModelConfig } from '../model/types.ts';
import { buildBody, type Capsule } from '../occupants/body.ts';
import { WATER_FLOOR_OFFSET } from './level.ts';

/**
 * Modelo de volume (ILUSTRATIVO). Separa o volume de água simulado do nível resultante:
 *   nível y tal que  V_cavidade(y) − V_corpos_submersos(y) = V_água
 * Ao adicionar ocupantes o volume de água não muda — o nível sobe pelo deslocamento.
 * A geometria interna é a hipótese documentada em docs/MODELO-3D.md; valores não são
 * especificação do fabricante.
 */

const STEP = 0.001; // resolução vertical das tabelas (1 mm)
const VOXEL = 0.02; // voxel da estimativa de volume dos corpos (2 cm)

export interface WaterModel {
  /** Altura correspondente a 0% (lâmina mínima). */
  minY: number;
  /** Altura correspondente a 100% (nível máximo configurado). */
  maxY: number;
  /** Volume da cavidade (m³) do fundo até y. */
  cavityVolume: (y: number) => number;
  /** Volume submerso (m³) dos `count` primeiros ocupantes (ordem de preenchimento) até y. */
  bodyVolume: (y: number, count: number) => number;
  /** Volume de água (m³) necessário para o nível y com `count` ocupantes. */
  volumeAtLevel: (y: number, count: number) => number;
  /** Nível resultante (altura) para um volume de água e `count` ocupantes. */
  levelForVolume: (volume: number, count: number) => number;
  /** Volume de água para 100% sem ocupantes. */
  maxVolume: number;
  pctToY: (pct: number) => number;
  yToPct: (y: number) => number;
}

function sectionArea(profile: ShellProfile, y: number): number {
  const s = cavitySectionAt(profile, y);
  if (!s) return 0;
  return 4 * s.a * s.b - (4 - Math.PI) * s.r * s.r;
}

function pointSegDist2(px: number, py: number, pz: number, c: Capsule): number {
  const [ax, ay, az] = c.a;
  const dx = c.b[0] - ax;
  const dy = c.b[1] - ay;
  const dz = c.b[2] - az;
  const len2 = dx * dx + dy * dy + dz * dz;
  let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy + (pz - az) * dz) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const qx = ax + dx * t - px;
  const qy = ay + dy * t - py;
  const qz = az + dz * t - pz;
  return qx * qx + qy * qy + qz * qz;
}

/**
 * Volume do corpo por camada de altura (voxels de 2 cm, união das cápsulas — sem contar
 * sobreposições duas vezes). Devolve a tabela cumulativa a partir de y0 com passo STEP.
 */
export function bodyVolumeTable(caps: Capsule[], y0: number, n: number): Float64Array {
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const c of caps) {
    for (const p of [c.a, c.b]) {
      minX = Math.min(minX, p[0] - c.radius);
      minY = Math.min(minY, p[1] - c.radius);
      minZ = Math.min(minZ, p[2] - c.radius);
      maxX = Math.max(maxX, p[0] + c.radius);
      maxY = Math.max(maxY, p[1] + c.radius);
      maxZ = Math.max(maxZ, p[2] + c.radius);
    }
  }
  const layers = new Float64Array(Math.ceil((maxY - minY) / VOXEL) + 1);
  const cell = VOXEL * VOXEL * VOXEL;
  for (let iy = 0; iy < layers.length; iy++) {
    const y = minY + (iy + 0.5) * VOXEL;
    const active = caps.filter((c) => Math.min(c.a[1], c.b[1]) - c.radius <= y && Math.max(c.a[1], c.b[1]) + c.radius >= y);
    if (!active.length) continue;
    let count = 0;
    for (let x = minX + VOXEL / 2; x < maxX; x += VOXEL) {
      for (let z = minZ + VOXEL / 2; z < maxZ; z += VOXEL) {
        for (const c of active) {
          if (pointSegDist2(x, y, z, c) <= c.radius * c.radius) {
            count++;
            break;
          }
        }
      }
    }
    layers[iy] = count * cell;
  }
  // tabela cumulativa em passos de 1 mm (interpolação linear dentro de cada camada)
  const table = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const y = y0 + i * STEP;
    const f = (y - minY) / VOXEL;
    let v = 0;
    const full = Math.max(0, Math.min(layers.length, Math.floor(f)));
    for (let k = 0; k < full; k++) v += layers[k];
    if (f > 0 && full < layers.length) v += layers[full] * (f - full);
    table[i] = v;
  }
  return table;
}

const cache = new Map<string, WaterModel>();

export function getWaterModel(config: SpaModelConfig): WaterModel {
  const hit = cache.get(config.id);
  if (hit) return hit;
  const profile = buildProfile(config.dimensions, config.shell);
  const floor = floorY(profile);
  const minY = floor + WATER_FLOOR_OFFSET;
  const maxY = config.water.maxLevelY;
  const top = profile.H;
  const n = Math.ceil((top - floor) / STEP) + 2;

  const cav = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const y = floor + (i - 0.5) * STEP;
    cav[i] = cav[i - 1] + sectionArea(profile, Math.min(y, top)) * STEP;
  }
  // volume dos corpos: calculado sob demanda por assento e acumulado na ordem de preenchimento
  const perSeat = new Map<string, Float64Array>();
  const seatTable = (id: string) => {
    let t = perSeat.get(id);
    if (!t) {
      const seat = config.seats.find((s) => s.id === id)!;
      t = bodyVolumeTable(buildBody(seat), floor, n);
      perSeat.set(id, t);
    }
    return t;
  };
  const sample = (table: Float64Array, y: number) => {
    const f = (y - floor) / STEP;
    if (f <= 0) return table[0];
    if (f >= n - 1) return table[n - 1];
    const i = Math.floor(f);
    return table[i] + (table[i + 1] - table[i]) * (f - i);
  };
  const cavityVolume = (y: number) => sample(cav, y);
  const bodyVolume = (y: number, count: number) => {
    let v = 0;
    for (const id of config.seatFillOrder.slice(0, count)) v += sample(seatTable(id), y);
    return v;
  };
  const volumeAtLevel = (y: number, count: number) => Math.max(0, cavityVolume(y) - bodyVolume(y, count));
  const levelForVolume = (volume: number, count: number) => {
    if (volume <= 0) return floor;
    let lo = floor;
    let hi = top;
    if (volumeAtLevel(hi, count) <= volume) return hi;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (volumeAtLevel(mid, count) < volume) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  };
  const pctToY = (pct: number) => minY + (Math.min(100, Math.max(0, pct)) / 100) * (maxY - minY);
  const yToPct = (y: number) => ((y - minY) / (maxY - minY)) * 100;
  const model: WaterModel = {
    minY,
    maxY,
    cavityVolume,
    bodyVolume,
    volumeAtLevel,
    levelForVolume,
    maxVolume: volumeAtLevel(maxY, 0),
    pctToY,
    yToPct,
  };
  cache.set(config.id, model);
  return model;
}
