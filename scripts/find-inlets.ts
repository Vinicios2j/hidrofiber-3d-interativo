/**
 * Procura a posição demonstrativa das bicas de enchimento e imprime o resultado para
 * colar em src/catalog/<modelo>.ts (campo `inlets`). Uso: npm run model:inlets
 */
import { NEW_VANCOUVER } from '../src/catalog/newVancouver.ts';
import { checkInlet, computeInlets } from '../src/effects/inlet.ts';
import { makeCavityLookup } from '../src/effects/cavity.ts';
import { buildProfile } from '../src/model/profile.ts';
import { buildBody } from '../src/occupants/body.ts';

const cfg = NEW_VANCOUVER;
const look = makeCavityLookup(buildProfile(cfg.dimensions, cfg.shell));
const bodies = cfg.seats.flatMap((s) => buildBody(s));
const inlets = computeInlets(cfg);
const round = (v: number[]) => v.map((x) => +x.toFixed(4));
for (const i of inlets) {
  const c = checkInlet(i, look, bodies);
  console.log(
    JSON.stringify({ id: i.id, origin: round(i.origin), velocity: round(i.velocity), wallNormal: round(i.wallNormal) }),
    `folga corpos ${(c.bodyClearance * 1000).toFixed(1)} mm, parede ${(c.wallClearance * 1000).toFixed(1)} mm, ápice ${c.apexY.toFixed(3)} m`,
  );
}
