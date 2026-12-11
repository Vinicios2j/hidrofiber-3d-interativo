import { buildProfile } from '../model/profile.ts';
import type { SpaModelConfig } from '../model/types.ts';
import { buildBody, type Capsule } from './body.ts';
import { capsuleClearance, capsuleShellClearance, makeShellDistance } from './collision.ts';

/** Peças que apoiam no casco por contato (tolerância de "afundamento" no estofado/assento). */
const CONTACT_PARTS = new Set(['pelvis', 'torsoL', 'torsoR', 'thighL', 'thighR', 'footL', 'footR', 'head', 'neck']);
export const CONTACT_TOLERANCE = 0.02;
export const SHELL_TOLERANCE = 0.005;
export const BODY_MARGIN = 0.005;

export interface CollisionIssue {
  kind: 'shell' | 'body';
  seat: string;
  part: string;
  other?: string;
  clearance: number;
}

/** Analisa as colisões de um conjunto de assentos ocupados. */
export function analyseOccupancy(config: SpaModelConfig, seatIds: string[]) {
  const profile = buildProfile(config.dimensions, config.shell);
  const dist = makeShellDistance(profile);
  const bodies = seatIds.map((id) => {
    const seat = config.seats.find((s) => s.id === id);
    if (!seat) throw new Error(`Assento inexistente: ${id}`);
    return { id, caps: buildBody(seat) };
  });
  const issues: CollisionIssue[] = [];
  let minShell = Infinity;
  let minBody = Infinity;
  for (const b of bodies) {
    for (const c of b.caps) {
      const cl = capsuleShellClearance(c, dist);
      minShell = Math.min(minShell, cl);
      const tol = CONTACT_PARTS.has(c.part) ? -CONTACT_TOLERANCE : -SHELL_TOLERANCE;
      if (cl < tol) issues.push({ kind: 'shell', seat: b.id, part: c.part, clearance: cl });
    }
  }
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      for (const c1 of bodies[i].caps) {
        for (const c2 of bodies[j].caps) {
          const cl = capsuleClearance(c1, c2);
          minBody = Math.min(minBody, cl);
          if (cl < BODY_MARGIN) issues.push({ kind: 'body', seat: bodies[i].id, part: c1.part, other: `${bodies[j].id}:${c2.part}`, clearance: cl });
        }
      }
    }
  }
  return { issues, minShell, minBody };
}

export function bodiesFor(config: SpaModelConfig, seatIds: string[]): { id: string; caps: Capsule[] }[] {
  return seatIds.map((id) => ({ id, caps: buildBody(config.seats.find((s) => s.id === id)!) }));
}
