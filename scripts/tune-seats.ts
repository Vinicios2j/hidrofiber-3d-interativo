/**
 * Busca aleatória dos ajustes de postura (simétricos) que minimizam interseções.
 * Uso: npx tsx scripts/tune-seats.ts  → imprime o melhor conjunto de "tweaks".
 */
import { buildProfile } from '../src/model/profile.ts';
import { computeSeats, symmetricLayout, type SymmetricPosture } from '../src/model/seats.ts';
import { NEW_VANCOUVER, NEW_VANCOUVER_BASE_LAYOUT } from '../src/catalog/newVancouver.ts';
import { analyseOccupancy } from '../src/occupants/analysis.ts';

type P = SymmetricPosture;
const layoutFrom = (p: P) => symmetricLayout(NEW_VANCOUVER_BASE_LAYOUT, p);
const profile = buildProfile(NEW_VANCOUVER.dimensions, NEW_VANCOUVER.shell);
function score(p: P) {
  const cfg = { ...NEW_VANCOUVER, seats: computeSeats(profile, NEW_VANCOUVER.shell, layoutFrom(p)) };
  const r = analyseOccupancy(cfg, cfg.seats.map((s) => s.id));
  let pen = 0;
  for (const i of r.issues) pen += -Math.min(0, i.clearance - (i.kind === 'body' ? 0.005 : 0));
  return { pen, n: r.issues.length, r };
}
const ranges: Record<keyof P, [number, number]> = {
  longX: [0.48, 0.58], cYaw: [-0.6, 0.6], cLeg: [-0.6, 0.6], cSpread: [0.07, 0.12], cShin: [-0.05, 0.12], cAlong: [-0.12, 0.12],
  oLeg: [-0.4, 0.4], oSpread: [0.07, 0.12], oShin: [-0.05, 0.1], mSpread: [0.07, 0.13], mShin: [-0.05, 0.1], sSpread: [0.07, 0.13], sShin: [-0.05, 0.1],
};
const keys = Object.keys(ranges) as (keyof P)[];
const rnd = (k: keyof P) => ranges[k][0] + Math.random() * (ranges[k][1] - ranges[k][0]);
let best: P = Object.fromEntries(keys.map((k) => [k, (ranges[k][0] + ranges[k][1]) / 2])) as unknown as P;
best.cYaw = 0; best.cLeg = 0; best.oLeg = 0; best.cAlong = 0;
let bestS = score(best);
const iters = Number(process.argv[2] ?? 600);
for (let it = 0; it < iters; it++) {
  const cand = { ...best };
  const scale = it < iters / 3 ? 1 : it < (2 * iters) / 3 ? 0.4 : 0.15;
  for (const k of keys) if (Math.random() < 0.35) cand[k] = Math.min(ranges[k][1], Math.max(ranges[k][0], best[k] + (rnd(k) - (ranges[k][0] + ranges[k][1]) / 2) * scale));
  const s = score(cand);
  if (s.pen < bestS.pen) { best = cand; bestS = s; if (s.pen === 0) break; }
}
console.log('pen', bestS.pen.toFixed(4), 'issues', bestS.n, 'minShell', bestS.r.minShell.toFixed(3), 'minBody', bestS.r.minBody.toFixed(3));
console.log(JSON.stringify(Object.fromEntries(keys.map((k) => [k, +best[k].toFixed(3)]))));
for (const i of bestS.r.issues.slice(0, 15)) console.log(i.kind, i.seat, i.part, i.other ?? '', i.clearance.toFixed(3));
