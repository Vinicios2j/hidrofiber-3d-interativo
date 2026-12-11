import { rayToContour, roundedRectContour } from './contour.ts';
import { buildProfile, cavitySectionAt, type ShellProfile } from './profile.ts';
import type { SpaModelConfig, Vec3 } from './types.ts';
import { makeShellDistance } from '../occupants/collision.ts';

export interface Headrest {
  seatId: string;
  position: Vec3;
  yaw: number;
  /** Inclinação para trás (rad). */
  tilt: number;
  size: Vec3;
}

export interface Jet {
  position: Vec3;
  normal: Vec3;
  radius: number;
  kind: 'back' | 'footwell';
}

const norm = (v: Vec3): Vec3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** Encostos de cabeça: um por assento, sobre a borda interna atrás do ocupante. */
export function computeHeadrests(config: SpaModelConfig, profile: ShellProfile = buildProfile(config.dimensions, config.shell)): Headrest[] {
  const sh = config.shell;
  const a = profile.A - sh.rimInset;
  const b = profile.B - sh.rimInset;
  return config.seats.map((seat) => {
    const back: [number, number] = [-Math.sin(seat.yaw), -Math.cos(seat.yaw)];
    const p = rayToContour([seat.hip[0], seat.hip[2]], back, a, b, sh.cornerRadii.wallTop);
    const out = 0.035;
    return {
      seatId: seat.id,
      position: [p[0] + back[0] * out, profile.H + 0.035, p[1] + back[1] * out],
      yaw: seat.yaw,
      tilt: (28 * Math.PI) / 180,
      size: [0.3, 0.13, 0.075],
    };
  });
}

/**
 * Jatos ilustrativos: 4 no encosto de cada assento e uma fileira na parede do poço.
 * A quantidade é visual (a página informa 12 jatos na configuração intermediária;
 * a foto pública mostra mais pontos). Ver docs/MODELO-3D.md.
 */
export function computeJets(config: SpaModelConfig, profile: ShellProfile = buildProfile(config.dimensions, config.shell)): Jet[] {
  const dist = makeShellDistance(profile);
  const jets: Jet[] = [];
  const gradient = (p: Vec3): Vec3 => {
    const h = 0.002;
    return norm([
      dist([p[0] + h, p[1], p[2]]) - dist([p[0] - h, p[1], p[2]]),
      dist([p[0], p[1] + h, p[2]]) - dist([p[0], p[1] - h, p[2]]),
      dist([p[0], p[1], p[2] + h]) - dist([p[0], p[1], p[2] - h]),
    ]);
  };
  for (const seat of config.seats) {
    const back: [number, number] = [-Math.sin(seat.yaw), -Math.cos(seat.yaw)];
    const lat: [number, number] = [Math.cos(seat.yaw), -Math.sin(seat.yaw)];
    for (const y of [0.62, 0.78]) {
      const sec = cavitySectionAt(profile, y)!;
      for (const l of [-0.085, 0.085]) {
        const o: [number, number] = [seat.hip[0] + lat[0] * l, seat.hip[2] + lat[1] * l];
        const w = rayToContour(o, back, sec.a, sec.b, sec.r);
        const pos: Vec3 = [w[0], y, w[1]];
        jets.push({ position: pos, normal: gradient(pos), radius: y > 0.7 ? 0.022 : 0.026, kind: 'back' });
      }
    }
  }
  const y = 0.24;
  const sec = cavitySectionAt(profile, y)!;
  const ring = roundedRectContour(sec.a, sec.b, sec.r, { corner: 4, long: 6, short: 4 });
  ring.forEach(([x, z], i) => {
    if (i % 2) return;
    const pos: Vec3 = [x, y, z];
    jets.push({ position: pos, normal: gradient(pos), radius: 0.02, kind: 'footwell' });
  });
  return jets;
}
