import { sdfRoundedRect } from '../model/contour.ts';
import { cavitySectionAt, type ShellProfile } from '../model/profile.ts';
import type { Vec3 } from '../model/types.ts';
import type { Capsule } from './body.ts';

/** Distância mínima entre dois segmentos 3D (Ericson, Real-Time Collision Detection). */
export function segmentDistance(p1: Vec3, q1: Vec3, p2: Vec3, q2: Vec3): number {
  const d1 = [q1[0] - p1[0], q1[1] - p1[1], q1[2] - p1[2]];
  const d2 = [q2[0] - p2[0], q2[1] - p2[1], q2[2] - p2[2]];
  const r = [p1[0] - p2[0], p1[1] - p2[1], p1[2] - p2[2]];
  const dot = (u: number[], v: number[]) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const a = dot(d1, d1);
  const e = dot(d2, d2);
  const f = dot(d2, r);
  let s: number;
  let t: number;
  const EPS = 1e-12;
  if (a <= EPS && e <= EPS) {
    s = 0;
    t = 0;
  } else if (a <= EPS) {
    s = 0;
    t = Math.min(1, Math.max(0, f / e));
  } else {
    const c = dot(d1, r);
    if (e <= EPS) {
      t = 0;
      s = Math.min(1, Math.max(0, -c / a));
    } else {
      const b = dot(d1, d2);
      const denom = a * e - b * b;
      s = denom !== 0 ? Math.min(1, Math.max(0, (b * f - c * e) / denom)) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = Math.min(1, Math.max(0, -c / a));
      } else if (t > 1) {
        t = 1;
        s = Math.min(1, Math.max(0, (b - c) / a));
      }
    }
  }
  const c1 = [p1[0] + d1[0] * s, p1[1] + d1[1] * s, p1[2] + d1[2] * s];
  const c2 = [p2[0] + d2[0] * t, p2[1] + d2[1] * t, p2[2] + d2[2] * t];
  return Math.hypot(c1[0] - c2[0], c1[1] - c2[1], c1[2] - c2[2]);
}

/** Folga entre duas cápsulas (negativa = interseção). */
export function capsuleClearance(c1: Capsule, c2: Capsule): number {
  return segmentDistance(c1.a, c1.b, c2.a, c2.b) - c1.radius - c2.radius;
}

/**
 * Distância com sinal de um ponto à superfície interna do casco.
 * Positiva = dentro da cavidade (ar/água); negativa = dentro do material.
 * Aproxima a superfície varrida por anéis densos do perfil (passo ~4 mm).
 */
export function makeShellDistance(profile: ShellProfile) {
  // inclui a borda superior (lábio) para que ombros/cabeça acima dela também sejam medidos
  const pts = profile.points.slice(profile.points.findIndex((q) => q.part === 'rim'));
  const rings: { s: number; y: number; r: number }[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p = pts[i];
    const q = pts[i + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(q.s - p.s, q.y - p.y) / 0.004));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      rings.push({ s: p.s + (q.s - p.s) * t, y: p.y + (q.y - p.y) * t, r: p.r + (q.r - p.r) * t });
    }
  }
  const lastP = pts[pts.length - 1];
  rings.push(lastP);
  const floor = lastP.y;
  const top = profile.H;

  return (p: Vec3): number => {
    const [x, y, z] = p;
    // distância ao fundo plano (tampa)
    const floorSdf = sdfRoundedRect(x, z, profile.A - lastP.s, profile.B - lastP.s, lastP.r);
    let best = floorSdf <= 0 ? Math.abs(y - floor) : Math.hypot(floorSdf, y - floor);
    for (const ring of rings) {
      const d = sdfRoundedRect(x, z, profile.A - ring.s, profile.B - ring.s, ring.r);
      const dist = Math.hypot(d, y - ring.y);
      if (dist < best) best = dist;
    }
    let inside: boolean;
    if (y >= top) inside = true;
    else if (y < floor) inside = false;
    else {
      const sec = cavitySectionAt(profile, y);
      inside = !!sec && sdfRoundedRect(x, z, sec.a, sec.b, sec.r) < 0;
    }
    return inside ? best : -best;
  };
}

/** Menor folga de uma cápsula em relação ao casco (amostrada a cada 1 cm). */
export function capsuleShellClearance(c: Capsule, dist: (p: Vec3) => number): number {
  const len = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1], c.b[2] - c.a[2]);
  const n = Math.max(1, Math.ceil(len / 0.01));
  let min = Infinity;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p: Vec3 = [c.a[0] + (c.b[0] - c.a[0]) * t, c.a[1] + (c.b[1] - c.a[1]) * t, c.a[2] + (c.b[2] - c.a[2]) * t];
    min = Math.min(min, dist(p) - c.radius);
  }
  return min;
}
