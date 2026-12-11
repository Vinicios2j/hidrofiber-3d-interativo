import { contourVertexCount, roundedRectContour, type ContourCounts } from '../model/contour.ts';
import { cavitySectionAt, type ShellProfile } from '../model/profile.ts';
import type { CavityLookup } from '../effects/cavity.ts';
import { WATER_WALL_GAP } from './waterGeometry.ts';

/**
 * Superfície da água com número FIXO de vértices: os buffers são alocados uma vez e
 * apenas reescritos quando o nível muda. O contorno externo é a seção interna exata da
 * cavidade na altura da água (recuada WATER_WALL_GAP), inclusive nas paredes inclinadas.
 */
export const SURFACE_COUNTS: ContourCounts = { corner: 12, long: 22, short: 14 };
export const SURFACE_RINGS = 26;

/** Mapa de altura do fundo/banco (independente do nível) para a profundidade da coluna. */
export class BottomMap {
  readonly nx: number;
  readonly nz: number;
  readonly A: number;
  readonly B: number;
  readonly data: Float32Array;
  constructor(look: CavityLookup, A: number, B: number, cell = 0.02) {
    this.A = A;
    this.B = B;
    this.nx = Math.ceil((2 * A) / cell) + 1;
    this.nz = Math.ceil((2 * B) / cell) + 1;
    this.data = new Float32Array(this.nx * this.nz);
    for (let i = 0; i < this.nx; i++) {
      for (let k = 0; k < this.nz; k++) {
        const x = -A + (2 * A * i) / (this.nx - 1);
        const z = -B + (2 * B * k) / (this.nz - 1);
        this.data[k * this.nx + i] = look.bottomAt(x, z, look.top);
      }
    }
  }
  sample(x: number, z: number): number {
    const fx = Math.min(this.nx - 1.001, Math.max(0, ((x + this.A) / (2 * this.A)) * (this.nx - 1)));
    const fz = Math.min(this.nz - 1.001, Math.max(0, ((z + this.B) / (2 * this.B)) * (this.nz - 1)));
    const i = Math.floor(fx);
    const k = Math.floor(fz);
    const tx = fx - i;
    const tz = fz - k;
    const d = this.data;
    const n = this.nx;
    return (d[k * n + i] * (1 - tx) + d[k * n + i + 1] * tx) * (1 - tz) + (d[(k + 1) * n + i] * (1 - tx) + d[(k + 1) * n + i + 1] * tx) * tz;
  }
}

export interface SurfaceBuffers {
  positions: Float32Array;
  edge: Float32Array;
  depth: Float32Array;
  indices: Uint32Array;
  vertexCount: number;
}

export function createSurfaceBuffers(rings = SURFACE_RINGS, counts = SURFACE_COUNTS): SurfaceBuffers {
  const n = contourVertexCount(counts);
  const vertexCount = rings * n + 1;
  const idx: number[] = [];
  for (let k = 0; k < rings - 1; k++) {
    for (let j = 0; j < n; j++) {
      const j1 = (j + 1) % n;
      const p0 = k * n + j;
      const p1 = k * n + j1;
      const q0 = (k + 1) * n + j;
      const q1 = (k + 1) * n + j1;
      idx.push(p0, q1, p1, p0, q0, q1);
    }
  }
  const last = (rings - 1) * n;
  for (let j = 0; j < n; j++) idx.push(last + j, rings * n, last + ((j + 1) % n));
  return {
    positions: new Float32Array(vertexCount * 3),
    edge: new Float32Array(vertexCount),
    depth: new Float32Array(vertexCount),
    indices: new Uint32Array(idx),
    vertexCount,
  };
}

/** Reescreve os buffers para o nível y. Devolve a seção usada (ou null se não houver água). */
export function fillSurface(buf: SurfaceBuffers, profile: ShellProfile, bottom: BottomMap, y: number, rings = SURFACE_RINGS, counts = SURFACE_COUNTS) {
  const sec = cavitySectionAt(profile, y);
  if (!sec) return null;
  const a = sec.a - WATER_WALL_GAP;
  const b = sec.b - WATER_WALL_GAP;
  const r = Math.max(0.005, sec.r - WATER_WALL_GAP);
  const outer = roundedRectContour(a, b, r, counts);
  const n = outer.length;
  const { positions, edge, depth } = buf;
  for (let k = 0; k < rings; k++) {
    const f = 1 - k / rings;
    const w = Math.min(1, (1 - f) * 5); // ondulação nula junto à parede
    const ew = w * w * (3 - 2 * w);
    for (let j = 0; j < n; j++) {
      const o = k * n + j;
      const x = outer[j][0] * f;
      const z = outer[j][1] * f;
      positions[o * 3] = x;
      positions[o * 3 + 1] = y;
      positions[o * 3 + 2] = z;
      edge[o] = ew;
      depth[o] = Math.max(0, y - bottom.sample(x, z));
    }
  }
  const c = rings * n;
  positions[c * 3] = 0;
  positions[c * 3 + 1] = y;
  positions[c * 3 + 2] = 0;
  edge[c] = 1;
  depth[c] = Math.max(0, y - bottom.sample(0, 0));
  return { a, b, r };
}
