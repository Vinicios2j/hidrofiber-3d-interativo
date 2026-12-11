import { roundedRectContour, sdfNormal } from '../model/contour.ts';
import { buildProfile, cavitySectionAt, type ShellProfile } from '../model/profile.ts';
import type { InletSpec, SpaModelConfig, Vec3 } from '../model/types.ts';
import { buildBody, type Capsule } from '../occupants/body.ts';
import { segmentDistance } from '../occupants/collision.ts';
import { makeCavityLookup, type CavityLookup } from './cavity.ts';

/**
 * ENTRADA DE ENCHIMENTO — HIPÓTESE DEMONSTRATIVA.
 * A página do produto cita "01 válvula de entrada de água", sem posição. Os 66 jatos do
 * modelo são de HIDROMASSAGEM e não são usados como entrada. As bicas ficam na parede
 * interna, logo abaixo da borda, escolhidas para que o filete caia no poço central sem
 * tocar o casco nem os 12 manequins (busca em computeInlets, validada em teste).
 */

export const GRAVITY = 9.81;
/** Raio do filete na saída (m). */
export const STREAM_RADIUS = 0.011;

export function positionAt(inlet: InletSpec, t: number, out: Vec3 = [0, 0, 0]): Vec3 {
  out[0] = inlet.origin[0] + inlet.velocity[0] * t;
  out[1] = inlet.origin[1] + inlet.velocity[1] * t - 0.5 * GRAVITY * t * t;
  out[2] = inlet.origin[2] + inlet.velocity[2] * t;
  return out;
}

/** Tempo analítico até a trajetória cruzar a altura y (descendo). */
export function timeToY(inlet: InletSpec, y: number): number {
  const vy = inlet.velocity[1];
  const dy = inlet.origin[1] - y;
  return (vy + Math.sqrt(Math.max(0, vy * vy + 2 * GRAVITY * dy))) / GRAVITY;
}

/**
 * Tempo de impacto: na superfície (levelY) ou no fundo do poço quando vazio.
 * Ao subir o nível, o trecho visível do filete encurta.
 */
export function impactTime(inlet: InletSpec, levelY: number, floorY: number): number {
  return timeToY(inlet, Math.max(levelY, floorY));
}

export interface InletCheck {
  /** Menor folga do filete até a parede ao longo da queda (m, positiva = dentro). */
  wallClearance: number;
  /** Menor folga do filete até os corpos (m). */
  bodyClearance: number;
  /** Ponto de impacto no fundo. */
  floorHit: Vec3;
  /** O impacto no fundo cai no poço (não no banco). */
  landsInFootwell: boolean;
  /** Ápice da trajetória (m). */
  apexY: number;
}

export function checkInlet(inlet: InletSpec, look: CavityLookup, bodies: Capsule[], samples = 80): InletCheck {
  const T = impactTime(inlet, look.floor, look.floor);
  let wall = Infinity;
  let body = Infinity;
  let apex = -Infinity;
  const a: Vec3 = [0, 0, 0];
  const b: Vec3 = [0, 0, 0];
  for (let i = 0; i <= samples; i++) {
    positionAt(inlet, (T * i) / samples, a);
    positionAt(inlet, (T * Math.min(samples, i + 1)) / samples, b);
    apex = Math.max(apex, a[1]);
    wall = Math.min(wall, -look.sdf(a[0], a[1], a[2]) - STREAM_RADIUS);
    for (const c of bodies) body = Math.min(body, segmentDistance(a, b, c.a, c.b) - c.radius - STREAM_RADIUS);
  }
  const floorHit = positionAt(inlet, T);
  const landsInFootwell = look.sdf(floorHit[0], look.floor + 0.02, floorHit[2]) < -0.06;
  return { wallClearance: wall, bodyClearance: body, floorHit, landsInFootwell, apexY: apex };
}

/**
 * Busca (lenta, ~8 s; usada por scripts/find-inlets.ts) de um par simétrico de bicas com
 * maior folga aos 12 corpos.
 */
export function computeInlets(config: SpaModelConfig, profile: ShellProfile = buildProfile(config.dimensions, config.shell)): InletSpec[] {
  const look = makeCavityLookup(profile);
  const bodies = config.seats.flatMap((s) => buildBody(s));
  let best: { score: number; inlet: InletSpec } | null = null;
  for (const y of [profile.H - 0.06, profile.H - 0.1, profile.H - 0.15]) {
    const sec = cavitySectionAt(profile, y)!;
    const ring = roundedRectContour(sec.a - 0.004, sec.b - 0.004, Math.max(0.01, sec.r - 0.004), { corner: 24, long: 40, short: 30 });
    for (const [x, z] of ring) {
      if (x < 0) continue; // metade +X; a outra bica é o espelho
      const n = sdfNormal(x, z, sec.a, sec.b, sec.r);
      for (const speed of [0.9, 1.1, 1.3, 1.5, 1.7]) {
        for (const up of [0, 0.3, 0.6, 0.9]) {
          const inlet: InletSpec = {
            id: 'inlet-A',
            origin: [x - n[0] * 0.03, y, z - n[1] * 0.03],
            velocity: [-n[0] * speed, up, -n[1] * speed],
            wallNormal: [n[0], 0, n[1]],
          };
          const c = checkInlet(inlet, look, bodies, 40);
          if (!c.landsInFootwell || c.wallClearance < 0 || c.apexY > profile.H - 0.01) continue;
          if (!best || c.bodyClearance > best.score) best = { score: c.bodyClearance, inlet };
        }
      }
    }
  }
  if (!best) throw new Error('Nenhuma posição válida de bica encontrada');
  const a = best.inlet;
  return [
    a,
    {
      id: 'inlet-B',
      origin: [-a.origin[0], a.origin[1], -a.origin[2]],
      velocity: [-a.velocity[0], a.velocity[1], -a.velocity[2]],
      wallNormal: [-a.wallNormal[0], 0, -a.wallNormal[2]],
    },
  ];
}
