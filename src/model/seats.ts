import { rayToContour, sdfNormal } from './contour.ts';
import { cavitySectionAt, type ShellProfile } from './profile.ts';
import type { SeatPose, ShellParams } from './types.ts';

export interface SeatLayout {
  /** Posições X dos assentos em cada lado longo. */
  longXs: number[];
  /** Altura do quadril acima do banco. */
  hipAboveBench: number;
  /** Distância do quadril até a parede (na altura do quadril). */
  hipFromWall: number;
  /** Ajustes por assento (abertura, giro e avanço das pernas). */
  tweaks: Record<string, Partial<Pick<SeatPose, 'legYaw' | 'kneeSpread' | 'shinForward'>> & { along?: number; yawOffset?: number }>;
}

const DEFAULT_LEG = { legYaw: 0, kneeSpread: 0.1, shinForward: 0.02 };

/**
 * Calcula os 12 pontos de assento a partir da geometria: 3 em cada lado longo,
 * 1 em cada lado curto e 4 nos cantos (disposição observada na foto pública do produto).
 */
export function computeSeats(profile: ShellProfile, shell: ShellParams, layout: SeatLayout): SeatPose[] {
  const hipY = shell.benchY + layout.hipAboveBench;
  const sec = cavitySectionAt(profile, hipY);
  if (!sec) throw new Error('Altura do quadril fora da cavidade');
  const seats: SeatPose[] = [];
  const make = (id: string, label: string, kind: SeatPose['kind'], wall: [number, number], inwardIn: [number, number]): SeatPose => {
    let inward = inwardIn;
    const t = layout.tweaks[id] ?? {};
    const along = t.along ?? 0;
    if (t.yawOffset) {
      const c = Math.cos(t.yawOffset);
      const sn = Math.sin(t.yawOffset);
      inward = [inward[0] * c + inward[1] * sn, -inward[0] * sn + inward[1] * c];
    }
    // deslocamento ao longo da parede (perpendicular à direção para dentro)
    const tang: [number, number] = [-inward[1], inward[0]];
    const hx = wall[0] + inward[0] * layout.hipFromWall + tang[0] * along;
    const hz = wall[1] + inward[1] * layout.hipFromWall + tang[1] * along;
    return {
      id,
      label,
      kind,
      hip: [hx, hipY, hz],
      yaw: Math.atan2(inward[0], inward[1]),
      legYaw: t.legYaw ?? DEFAULT_LEG.legYaw,
      kneeSpread: t.kneeSpread ?? DEFAULT_LEG.kneeSpread,
      shinForward: t.shinForward ?? DEFAULT_LEG.shinForward,
    };
  };

  for (const side of [1, -1] as const) {
    const name = side > 0 ? 'A' : 'B';
    layout.longXs.forEach((x, i) => {
      const pos = ['esquerda', 'centro', 'direita'][i] ?? String(i);
      seats.push(make(`long-${name}-${i}`, `Lado longo ${name} — ${pos}`, 'long', [x, side * sec.b], [0, -side]));
    });
  }
  for (const side of [1, -1] as const) {
    const name = side > 0 ? 'A' : 'B';
    seats.push(make(`short-${name}`, `Cabeceira ${name}`, 'short', [side * sec.a, 0], [-side, 0]));
  }
  for (const sx of [1, -1] as const) {
    for (const sz of [1, -1] as const) {
      // ponto da parede na bissetriz do canto arredondado
      const cx = sx * (sec.a - sec.r);
      const cz = sz * (sec.b - sec.r);
      const wall = rayToContour([cx, cz], [sx, sz], sec.a, sec.b, sec.r);
      const n = sdfNormal(wall[0], wall[1], sec.a, sec.b, sec.r);
      const id = `corner-${sx > 0 ? 'p' : 'n'}${sz > 0 ? 'p' : 'n'}`;
      seats.push(make(id, `Canto ${sx > 0 ? 'direito' : 'esquerdo'} ${sz > 0 ? 'A' : 'B'}`, 'corner', wall, [-n[0], -n[1]]));
    }
  }
  return seats;
}

/** Parâmetros simétricos de postura (espelhados nos 4 quadrantes). */
export interface SymmetricPosture {
  longX: number;
  cYaw: number;
  cLeg: number;
  cSpread: number;
  cShin: number;
  cAlong: number;
  oLeg: number;
  oSpread: number;
  oShin: number;
  mSpread: number;
  mShin: number;
  sSpread: number;
  sShin: number;
}

/** Converte a postura simétrica em ajustes por assento (sinal espelhado por quadrante). */
export function symmetricLayout(base: Omit<SeatLayout, 'tweaks' | 'longXs'>, p: SymmetricPosture): SeatLayout {
  const tweaks: SeatLayout['tweaks'] = {};
  const corners = [
    ['corner-pp', 1, 1],
    ['corner-pn', 1, -1],
    ['corner-np', -1, 1],
    ['corner-nn', -1, -1],
  ] as const;
  for (const [id, sx, sz] of corners) {
    const g = sx * sz;
    tweaks[id] = { yawOffset: g * p.cYaw, legYaw: g * p.cLeg, kneeSpread: p.cSpread, shinForward: p.cShin, along: g * p.cAlong };
  }
  const outer = [
    ['long-A-0', -1, 1],
    ['long-A-2', 1, 1],
    ['long-B-0', -1, -1],
    ['long-B-2', 1, -1],
  ] as const;
  for (const [id, sx, sz] of outer) tweaks[id] = { legYaw: sx * sz * p.oLeg, kneeSpread: p.oSpread, shinForward: p.oShin };
  for (const id of ['long-A-1', 'long-B-1']) tweaks[id] = { kneeSpread: p.mSpread, shinForward: p.mShin };
  for (const id of ['short-A', 'short-B']) tweaks[id] = { kneeSpread: p.sSpread, shinForward: p.sShin };
  return { ...base, longXs: [-p.longX, 0, p.longX], tweaks };
}
