import type { SeatPose, Vec3 } from '../model/types.ts';

/**
 * Manequim neutro articulado em postura sentada (~1,65 m em pé).
 * Cada segmento é uma cápsula (a → b, raio). As mesmas cápsulas servem para
 * renderização e para os testes de colisão — o que se vê é o que se testa.
 */

export type BodyPart =
  | 'pelvis'
  | 'torsoL'
  | 'torsoR'
  | 'shoulders'
  | 'neck'
  | 'head'
  | 'upperArmL'
  | 'upperArmR'
  | 'forearmL'
  | 'forearmR'
  | 'handL'
  | 'handR'
  | 'thighL'
  | 'thighR'
  | 'shinL'
  | 'shinR'
  | 'footL'
  | 'footR';

export interface Capsule {
  part: BodyPart;
  a: Vec3;
  b: Vec3;
  radius: number;
  /** Peças cobertas pela roupa de banho estilizada. */
  swimwear?: boolean;
}

export const BODY = {
  pelvisRadius: 0.1,
  pelvisHalfWidth: 0.075,
  recline: (15 * Math.PI) / 180,
  torsoFrom: 0.1,
  torsoTo: 0.4,
  torsoRadius: 0.092,
  torsoHalfSpread: 0.062,
  neckFrom: 0.45,
  neckTo: 0.54,
  headAt: 0.66,
  headRadius: 0.095,
  headTiltBack: (10 * Math.PI) / 180,
  shoulderAt: 0.42,
  shoulderHalfWidth: 0.175,
  upperArm: 0.27,
  thighLength: 0.4,
  thighRadius: 0.066,
  shinDrop: 0.37,
  shinRadius: 0.048,
  footLength: 0.16,
  footRadius: 0.034,
  armRadius: 0.042,
  forearmRadius: 0.036,
  handRadius: 0.038,
} as const;

type V = Vec3;
const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];

/** Converte coordenadas locais do assento (x lateral, y alto, z frente) para mundo. */
function toWorld(seat: SeatPose, local: V): V {
  const c = Math.cos(seat.yaw);
  const s = Math.sin(seat.yaw);
  // frente local +Z → (sin yaw, 0, cos yaw); lateral local +X → (cos yaw, 0, -sin yaw)
  return [seat.hip[0] + local[0] * c + local[2] * s, seat.hip[1] + local[1], seat.hip[2] - local[0] * s + local[2] * c];
}

/** Gira um vetor local em torno do eixo vertical (abertura das pernas). */
function yawLocal(v: V, ang: number): V {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
}

export function buildBody(seat: SeatPose): Capsule[] {
  const B = BODY;
  const spine: V = [0, Math.cos(B.recline), -Math.sin(B.recline)];
  const along = (t: number): V => mul(spine, t);
  const caps: Capsule[] = [];
  const push = (part: BodyPart, a: V, b: V, radius: number, swimwear = false) =>
    caps.push({ part, a: toWorld(seat, a), b: toWorld(seat, b), radius, swimwear });

  push('pelvis', [-B.pelvisHalfWidth, 0, 0], [B.pelvisHalfWidth, 0, 0], B.pelvisRadius, true);
  for (const side of [-1, 1] as const) {
    push(side < 0 ? 'torsoL' : 'torsoR', add(along(B.torsoFrom), [side * B.torsoHalfSpread, 0, 0]), add(along(B.torsoTo), [side * B.torsoHalfSpread, 0, 0]), B.torsoRadius, true);
  }
  // cintura escapular (ombros arredondados)
  push(
    'shoulders',
    add(along(B.shoulderAt), [-(B.shoulderHalfWidth - 0.035), 0, 0]),
    add(along(B.shoulderAt), [B.shoulderHalfWidth - 0.035, 0, 0]),
    0.055,
  );
  push('neck', along(B.neckFrom), along(B.neckTo), 0.045);
  const headDir: V = [0, Math.cos(B.recline + B.headTiltBack), -Math.sin(B.recline + B.headTiltBack)];
  const headC = add(along(B.neckTo), mul(headDir, B.headAt - B.neckTo));
  push('head', headC, headC, B.headRadius);

  for (const side of [-1, 1] as const) {
    const L = side < 0;
    const shoulder = add(along(B.shoulderAt), [side * B.shoulderHalfWidth, 0, 0]);
    const elbow = add(add(shoulder, mul(spine, -B.upperArm)), [side * 0.025, 0, 0.07]);
    const hand: V = [side * 0.13, 0.115, 0.27];
    push(L ? 'upperArmL' : 'upperArmR', shoulder, elbow, B.armRadius);
    push(L ? 'forearmL' : 'forearmR', elbow, hand, B.forearmRadius);
    push(L ? 'handL' : 'handR', hand, add(hand, [0, -0.01, 0.06]), B.handRadius);

    const hipJ: V = [side * B.pelvisHalfWidth, 0, 0];
    const legAng = seat.legYaw + side * 0.0;
    const knee = add(hipJ, yawLocal([side * (seat.kneeSpread - B.pelvisHalfWidth), -0.01, B.thighLength], legAng));
    const ankle = add(knee, yawLocal([0, -B.shinDrop, seat.shinForward], legAng));
    const toe = add(ankle, yawLocal([side * 0.01, -0.025, B.footLength], legAng));
    push(L ? 'thighL' : 'thighR', hipJ, knee, B.thighRadius);
    push(L ? 'shinL' : 'shinR', knee, ankle, B.shinRadius);
    push(L ? 'footL' : 'footR', ankle, toe, B.footRadius);
  }
  return caps;
}
