/**
 * Gera models/new-vancouver.spec.json a partir da configuração TypeScript.
 * O Blender (scripts/blender_build_spa.py) lê este JSON e exporta o GLB, garantindo
 * que casco, água e assentos usem exatamente o mesmo perfil.
 */
import { writeFileSync } from 'node:fs';
import { NEW_VANCOUVER } from '../src/catalog/newVancouver.ts';
import { DEFAULT_COUNTS } from '../src/model/contour.ts';
import { computeHeadrests, computeJets } from '../src/model/details.ts';
import { buildProfile } from '../src/model/profile.ts';
import { ambientOcclusion } from '../src/model/shell.ts';

const cfg = NEW_VANCOUVER;
const profile = buildProfile(cfg.dimensions, cfg.shell);
const r = (v: number) => Math.round(v * 1e5) / 1e5;
const spec = {
  generatedBy: 'scripts/generate-spec.ts',
  model: cfg.id,
  units: 'meters (X=length, Y=up, Z=width)',
  A: profile.A,
  B: profile.B,
  H: profile.H,
  counts: DEFAULT_COUNTS,
  capRings: 10,
  profile: profile.points.map((p, i) => ({ s: r(p.s), y: r(p.y), r: r(p.r), part: p.part, ao: r(ambientOcclusion(profile, i)) })),
  headrests: computeHeadrests(cfg, profile).map((h) => ({ ...h, position: h.position.map(r), yaw: r(h.yaw), tilt: r(h.tilt) })),
  jets: computeJets(cfg, profile).map((j) => ({ ...j, position: j.position.map(r), normal: j.normal.map(r) })),
  materials: cfg.materials,
};
const out = process.argv[2] ?? 'models/new-vancouver.spec.json';
writeFileSync(out, JSON.stringify(spec, null, 1));
console.log(`spec: ${out} — ${spec.profile.length} pontos de perfil, ${spec.headrests.length} encostos, ${spec.jets.length} jatos`);
