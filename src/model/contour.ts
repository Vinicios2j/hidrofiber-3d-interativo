/**
 * Contornos de retângulo arredondado em planta (XZ) com número fixo de vértices,
 * para que anéis consecutivos possam ser costurados em quads.
 */

export type Vec2 = [number, number];

export interface ContourCounts {
  /** Segmentos por canto (quarto de círculo). */
  corner: number;
  /** Segmentos em cada lado longo (X). */
  long: number;
  /** Segmentos em cada lado curto (Z). */
  short: number;
}

export const DEFAULT_COUNTS: ContourCounts = { corner: 14, long: 16, short: 10 };

export function contourVertexCount(c: ContourCounts = DEFAULT_COUNTS): number {
  return 4 * c.corner + 2 * c.long + 2 * c.short;
}

/**
 * Gera o contorno (sentido anti-horário visto de cima, +Y) de um retângulo
 * arredondado com meias-medidas (a, b) e raio r. Começa no meio do lado +X.
 */
export function roundedRectContour(a: number, b: number, r: number, c: ContourCounts = DEFAULT_COUNTS): Vec2[] {
  const rr = Math.max(1e-4, Math.min(r, a - 1e-4, b - 1e-4));
  const ax = a - rr;
  const bz = b - rr;
  const pts: Vec2[] = [];
  const line = (from: Vec2, to: Vec2, n: number) => {
    for (let i = 0; i < n; i++) {
      const t = i / n;
      pts.push([from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]);
    }
  };
  const arc = (cx: number, cz: number, a0: number, n: number) => {
    for (let i = 0; i < n; i++) {
      const ang = a0 + (Math.PI / 2) * (i / n);
      pts.push([cx + rr * Math.cos(ang), cz + rr * Math.sin(ang)]);
    }
  };
  const halfShort = Math.floor(c.short / 2);
  // metade superior do lado +X (z de 0 até bz)
  line([a, 0], [a, bz], halfShort);
  arc(ax, bz, 0, c.corner); // canto +X+Z
  line([ax, b], [-ax, b], c.long); // lado +Z
  arc(-ax, bz, Math.PI / 2, c.corner); // canto -X+Z
  line([-a, bz], [-a, -bz], c.short); // lado -X
  arc(-ax, -bz, Math.PI, c.corner); // canto -X-Z
  line([-ax, -b], [ax, -b], c.long); // lado -Z
  arc(ax, -bz, (3 * Math.PI) / 2, c.corner); // canto +X-Z
  line([a, -bz], [a, 0], c.short - halfShort); // metade inferior do lado +X
  return pts;
}

/** Distância com sinal de um ponto (x, z) ao retângulo arredondado (negativa = dentro). */
export function sdfRoundedRect(x: number, z: number, a: number, b: number, r: number): number {
  const rr = Math.max(0, Math.min(r, a, b));
  const qx = Math.abs(x) - (a - rr);
  const qz = Math.abs(z) - (b - rr);
  const ox = Math.max(qx, 0);
  const oz = Math.max(qz, 0);
  return Math.hypot(ox, oz) + Math.min(Math.max(qx, qz), 0) - rr;
}

/** Gradiente numérico (normal para fora) do SDF em planta. */
export function sdfNormal(x: number, z: number, a: number, b: number, r: number): Vec2 {
  const h = 1e-4;
  const dx = sdfRoundedRect(x + h, z, a, b, r) - sdfRoundedRect(x - h, z, a, b, r);
  const dz = sdfRoundedRect(x, z + h, a, b, r) - sdfRoundedRect(x, z - h, a, b, r);
  const l = Math.hypot(dx, dz) || 1;
  return [dx / l, dz / l];
}

/**
 * Lança um raio em planta a partir de `origin` (dentro do contorno) na direção `dir`
 * e devolve o ponto onde ele cruza o contorno (a, b, r).
 */
export function rayToContour(origin: Vec2, dir: Vec2, a: number, b: number, r: number): Vec2 {
  const l = Math.hypot(dir[0], dir[1]) || 1;
  const d: Vec2 = [dir[0] / l, dir[1] / l];
  let lo = 0;
  let hi = 2 * Math.hypot(a, b);
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    const v = sdfRoundedRect(origin[0] + d[0] * mid, origin[1] + d[1] * mid, a, b, r);
    if (v < 0) lo = mid;
    else hi = mid;
  }
  return [origin[0] + d[0] * lo, origin[1] + d[1] * lo];
}
