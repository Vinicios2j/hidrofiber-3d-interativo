import { NEW_VANCOUVER } from '../src/catalog/newVancouver.ts';
import { analyseOccupancy } from '../src/occupants/analysis.ts';
const all = NEW_VANCOUVER.seats.map((s) => s.id);
const r = analyseOccupancy(NEW_VANCOUVER, all);
console.log('minShell', r.minShell.toFixed(3), 'minBody', r.minBody.toFixed(3), 'issues', r.issues.length);
const agg = new Map<string, number>();
for (const i of r.issues) { const k = `${i.kind} ${i.seat}:${i.part}${i.other ? ' x ' + i.other : ''}`; agg.set(k, Math.min(agg.get(k) ?? 0, i.clearance)); }
for (const [k, v] of [...agg].sort((a, b) => a[1] - b[1]).slice(0, 40)) console.log(v.toFixed(3), k);
for (const s of NEW_VANCOUVER.seats) console.log(s.id, s.hip.map((v) => v.toFixed(3)).join(','), (s.yaw * 180 / Math.PI).toFixed(0));
