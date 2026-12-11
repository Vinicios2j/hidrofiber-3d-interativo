import type { ProfilePart, ProfilePoint, ShellParams } from './types.ts';

export interface Dimensions {
  length: number;
  width: number;
  height: number;
}

export interface ShellProfile {
  points: ProfilePoint[];
  /** Índice do primeiro ponto da cavidade (fim da borda plana). */
  cavityStart: number;
  /** Meias-medidas externas. */
  A: number;
  B: number;
  H: number;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Gera o perfil do casco: base → parede externa → borda arredondada → parede interna
 * (encosto) → banco perimetral → parede do poço → fundo. O perfil é varrido ao longo
 * de retângulos arredondados (ver shell.ts), produzindo uma superfície contínua.
 */
export function buildProfile(dim: Dimensions, p: ShellParams): ShellProfile {
  const A = dim.length / 2;
  const B = dim.width / 2;
  const H = dim.height;
  const R = p.outerCornerRadius;
  const pts: ProfilePoint[] = [];
  const add = (s: number, y: number, r: number, part: ProfilePart) => pts.push({ s, y, r, part });

  // Base com pequeno chanfro
  add(0.025, 0, R - 0.025, 'base');
  add(0, 0.025, R, 'outer');
  for (const y of [0.25, 0.5, 0.75]) add(0, y * (H - p.lipRadius), R, 'outer');
  add(0, H - p.lipRadius, R, 'outer');

  // Arredondamento externo da borda
  const nLip = 6;
  for (let i = 1; i <= nLip; i++) {
    const a = Math.PI - (Math.PI / 2) * (i / nLip);
    const s = p.lipRadius + p.lipRadius * Math.cos(a);
    add(s, H - p.lipRadius + p.lipRadius * Math.sin(a), R - s, 'rim');
  }
  // Topo plano da borda
  const rimFlatEnd = p.rimInset - p.rimInnerRadius;
  add(lerp(p.lipRadius, rimFlatEnd, 0.5), H, R - lerp(p.lipRadius, rimFlatEnd, 0.5), 'rim');
  add(rimFlatEnd, H, R - rimFlatEnd, 'rim');
  const cavityStart = pts.length - 1;

  // Arredondamento interno da borda (raio de canto migra para o da cavidade)
  const rStart = R - rimFlatEnd;
  const nIn = 6;
  for (let i = 1; i <= nIn; i++) {
    const t = i / nIn;
    const a = Math.PI / 2 - (Math.PI / 2) * t;
    add(
      rimFlatEnd + p.rimInnerRadius * Math.cos(a),
      H - p.rimInnerRadius + p.rimInnerRadius * Math.sin(a),
      lerp(rStart, p.cornerRadii.wallTop, t * t * (3 - 2 * t)),
      'wall',
    );
  }

  // Parede interna inclinada (encosto) até o filete com o banco
  const filletR = 0.05;
  const wallTopY = H - p.rimInnerRadius;
  const wallBotY = p.benchY + filletR;
  const nWall = 8;
  for (let i = 1; i <= nWall; i++) {
    const t = i / nWall;
    add(lerp(p.rimInset, p.wallBottomInset, t), lerp(wallTopY, wallBotY, t), lerp(p.cornerRadii.wallTop, p.cornerRadii.wallBottom, t), 'wall');
  }

  // Filete parede→banco
  const benchStart = p.wallBottomInset + filletR;
  const frontR = 0.035;
  const benchEnd = p.benchFrontInset - frontR;
  const rAt = (s: number) => lerp(p.cornerRadii.wallBottom, p.cornerRadii.benchFront, (s - p.wallBottomInset) / (p.benchFrontInset - p.wallBottomInset));
  const nF = 5;
  for (let i = 1; i <= nF; i++) {
    const a = Math.PI + (Math.PI / 2) * (i / nF);
    const s = benchStart + filletR * Math.cos(a);
    add(s, p.benchY + filletR + filletR * Math.sin(a), rAt(s), 'bench');
  }
  // Assento plano
  const nBench = 5;
  for (let i = 1; i <= nBench; i++) {
    const s = lerp(benchStart, benchEnd, i / nBench);
    add(s, p.benchY, rAt(s), 'bench');
  }
  // Arredondamento frontal do banco
  for (let i = 1; i <= 5; i++) {
    const a = Math.PI / 2 - (Math.PI / 2) * (i / 5);
    const s = benchEnd + frontR * Math.cos(a);
    add(s, p.benchY - frontR + frontR * Math.sin(a), rAt(s), 'bench');
  }

  // Parede do poço central
  const footTopY = p.benchY - frontR;
  const floorFillet = 0.05;
  const footBotY = p.floorY + floorFillet;
  const footBotS = p.footwellBottomInset;
  const nFoot = 6;
  for (let i = 1; i <= nFoot; i++) {
    const t = i / nFoot;
    add(lerp(p.benchFrontInset, footBotS, t), lerp(footTopY, footBotY, t), lerp(p.cornerRadii.benchFront, p.cornerRadii.floor, t), 'footwell');
  }
  // Filete poço→fundo
  for (let i = 1; i <= 5; i++) {
    const a = Math.PI + (Math.PI / 2) * (i / 5);
    add(footBotS + floorFillet + floorFillet * Math.cos(a), p.floorY + floorFillet + floorFillet * Math.sin(a), p.cornerRadii.floor, 'floor');
  }

  return { points: pts, cavityStart, A, B, H };
}

export interface CavitySection {
  /** Recuo da parede interna na altura pedida. */
  s: number;
  /** Raio de canto em planta. */
  r: number;
  /** Meias-medidas do contorno interno. */
  a: number;
  b: number;
}

/**
 * Contorno interno da cavidade na altura y (seção horizontal). Percorre o perfil
 * da borda para o fundo; como a cavidade é monotônica em y, o primeiro segmento que
 * contém y define o contorno. Acima do topo devolve o contorno da borda; abaixo do
 * fundo devolve null.
 */
export function cavitySectionAt(profile: ShellProfile, y: number): CavitySection | null {
  const pts = profile.points;
  const last = pts[pts.length - 1];
  if (y < last.y) return null;
  for (let i = profile.cavityStart; i < pts.length - 1; i++) {
    const p1 = pts[i];
    const p2 = pts[i + 1];
    if (p1.y >= y && y >= p2.y && p1.y > p2.y) {
      const t = (p1.y - y) / (p1.y - p2.y);
      const s = lerp(p1.s, p2.s, t);
      const r = lerp(p1.r, p2.r, t);
      return { s, r, a: profile.A - s, b: profile.B - s };
    }
  }
  const top = pts[profile.cavityStart];
  if (y >= top.y) return { s: top.s, r: top.r, a: profile.A - top.s, b: profile.B - top.s };
  return { s: last.s, r: last.r, a: profile.A - last.s, b: profile.B - last.s };
}

/** Altura do fundo interno (piso do poço). */
export function floorY(profile: ShellProfile): number {
  return profile.points[profile.points.length - 1].y;
}
