import { DEFAULT_COUNTS, roundedRectContour, type ContourCounts, type Vec2 } from './contour.ts';
import type { ShellProfile } from './profile.ts';

export interface MeshData {
  positions: Float32Array;
  /** Oclusão ambiente aproximada por vértice (RGB, 0–1). */
  colors: Float32Array;
  indices: Uint32Array;
  ringSize: number;
  ringCount: number;
}

/** Anel do perfil: contorno do retângulo arredondado na altura y. */
export function profileRing(profile: ShellProfile, s: number, r: number, counts: ContourCounts = DEFAULT_COUNTS): Vec2[] {
  return roundedRectContour(profile.A - s, profile.B - s, r, counts);
}

/**
 * Varre o perfil ao longo de retângulos arredondados e fecha base e fundo com
 * anéis concêntricos. Gera uma malha fechada, contínua e com winding consistente
 * (normais para fora do material: externas para fora, internas para a cavidade).
 */
export function buildSweptMesh(profile: ShellProfile, counts: ContourCounts = DEFAULT_COUNTS, capRings = 10): MeshData {
  const rings: { pts: Vec2[]; y: number; ao: number }[] = [];
  const first = profile.points[0];
  const last = profile.points[profile.points.length - 1];
  const firstRing = profileRing(profile, first.s, first.r, counts);
  const lastRing = profileRing(profile, last.s, last.r, counts);

  // Tampa inferior: do centro (escala ~0) até o primeiro anel
  for (let k = 0; k < capRings; k++) {
    const f = k / capRings;
    rings.push({ pts: firstRing.map(([x, z]) => [x * f, z * f]), y: first.y, ao: 0.9 });
  }
  profile.points.forEach((p, i) => rings.push({ pts: profileRing(profile, p.s, p.r, counts), y: p.y, ao: ambientOcclusion(profile, i) }));
  // Fundo interno: do último anel até o centro
  for (let k = capRings - 1; k >= 0; k--) {
    const f = k / capRings;
    rings.push({ pts: lastRing.map(([x, z]) => [x * f, z * f]), y: last.y, ao: ambientOcclusion(profile, profile.points.length - 1) - 0.03 * (1 - f) });
  }

  const n = firstRing.length;
  const positions = new Float32Array(rings.length * n * 3);
  const colors = new Float32Array(rings.length * n * 3);
  rings.forEach((ring, i) => {
    ring.pts.forEach(([x, z], j) => {
      const o = (i * n + j) * 3;
      positions[o] = x;
      positions[o + 1] = ring.y;
      positions[o + 2] = z;
      colors[o] = colors[o + 1] = colors[o + 2] = ring.ao;
    });
  });
  const idx: number[] = [];
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < n; j++) {
      const j1 = (j + 1) % n;
      const a = i * n + j;
      const b = i * n + j1;
      const c = (i + 1) * n + j1;
      const d = (i + 1) * n + j;
      idx.push(a, c, b, a, d, c);
    }
  }
  return { positions, colors, indices: new Uint32Array(idx), ringSize: n, ringCount: rings.length };
}

/**
 * Oclusão ambiente aproximada (sem bake): escurece a cavidade com a profundidade
 * e reforça os cantos côncavos (filete parede→banco e poço→fundo). Exterior = 1.
 * A mesma fórmula é aplicada no Blender (scripts/blender_build_spa.py).
 */
export function ambientOcclusion(profile: ShellProfile, index: number): number {
  const p = profile.points[index];
  if (index <= profile.cavityStart) return p.part === 'base' ? 0.9 : 1;
  const floor = profile.points[profile.points.length - 1].y;
  const depth = Math.min(1, Math.max(0, (profile.H - p.y) / (profile.H - floor)));
  let ao = 1 - 0.3 * depth;
  if (p.part === 'bench' && index > 0 && profile.points[index - 1].part === 'wall') ao -= 0.06;
  if (p.part === 'floor') ao -= 0.06;
  return Math.max(0.6, ao);
}
