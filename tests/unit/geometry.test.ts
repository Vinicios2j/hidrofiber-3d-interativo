import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NEW_VANCOUVER } from '../../src/catalog/newVancouver.ts';
import { contourVertexCount, rayToContour, roundedRectContour, sdfRoundedRect } from '../../src/model/contour.ts';
import { computeHeadrests, computeJets } from '../../src/model/details.ts';
import { buildProfile, cavitySectionAt, floorY } from '../../src/model/profile.ts';
import { buildSweptMesh } from '../../src/model/shell.ts';
import { makeShellDistance } from '../../src/occupants/collision.ts';

const cfg = NEW_VANCOUVER;
const profile = buildProfile(cfg.dimensions, cfg.shell);

describe('contorno em planta', () => {
  it('tem número fixo de vértices para qualquer raio', () => {
    expect(roundedRectContour(1, 0.5, 0.1).length).toBe(contourVertexCount());
    expect(roundedRectContour(0.6, 0.3, 0.29).length).toBe(contourVertexCount());
  });
  it('SDF negativo dentro, positivo fora, zero na borda', () => {
    expect(sdfRoundedRect(0, 0, 1, 0.5, 0.1)).toBeLessThan(0);
    expect(sdfRoundedRect(2, 0, 1, 0.5, 0.1)).toBeGreaterThan(0);
    for (const [x, z] of roundedRectContour(1, 0.5, 0.2)) expect(Math.abs(sdfRoundedRect(x, z, 1, 0.5, 0.2))).toBeLessThan(1e-9);
  });
  it('raio atinge a borda na direção pedida', () => {
    const p = rayToContour([0, 0], [1, 0], 1, 0.5, 0.2);
    expect(p[0]).toBeCloseTo(1, 6);
  });
});

describe('perfil e casco', () => {
  it('respeita as medidas externas informadas (2,92 × 2,22 × 0,96 m)', () => {
    const mesh = buildSweptMesh(profile);
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < mesh.positions.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], mesh.positions[i + k]);
        max[k] = Math.max(max[k], mesh.positions[i + k]);
      }
    }
    expect(max[0] - min[0]).toBeCloseTo(2.92, 4);
    expect(max[1] - min[1]).toBeCloseTo(0.96, 4);
    expect(max[2] - min[2]).toBeCloseTo(2.22, 4);
    expect(min[1]).toBeCloseTo(0, 6);
  });

  it('cavidade monotônica: da borda ao fundo y nunca sobe e o recuo nunca diminui', () => {
    const pts = profile.points.slice(profile.cavityStart);
    for (let i = 1; i < pts.length; i++) {
      expect(pts[i].y).toBeLessThanOrEqual(pts[i - 1].y + 1e-9);
      expect(pts[i].s).toBeGreaterThanOrEqual(pts[i - 1].s - 1e-9);
    }
  });

  it('seções da cavidade são aninhadas (a de baixo cabe dentro da de cima)', () => {
    let prev = cavitySectionAt(profile, profile.H)!;
    for (let y = profile.H - 0.01; y >= floorY(profile); y -= 0.01) {
      const sec = cavitySectionAt(profile, y)!;
      for (const [x, z] of roundedRectContour(sec.a, sec.b, sec.r)) {
        expect(sdfRoundedRect(x, z, prev.a, prev.b, prev.r)).toBeLessThan(1e-6);
      }
      prev = sec;
    }
  });

  it('malha fechada (cada aresta compartilhada por exatamente 2 triângulos, exceto degenerados)', () => {
    const mesh = buildSweptMesh(profile);
    const pos = mesh.positions;
    const key = (i: number) => `${pos[i * 3].toFixed(6)},${pos[i * 3 + 1].toFixed(6)},${pos[i * 3 + 2].toFixed(6)}`;
    const edges = new Map<string, number>();
    for (let t = 0; t < mesh.indices.length; t += 3) {
      const v = [key(mesh.indices[t]), key(mesh.indices[t + 1]), key(mesh.indices[t + 2])];
      if (v[0] === v[1] || v[1] === v[2] || v[0] === v[2]) continue; // triângulos degenerados no centro das tampas
      for (let e = 0; e < 3; e++) {
        const a = v[e];
        const b = v[(e + 1) % 3];
        const k = a < b ? `${a}|${b}` : `${b}|${a}`;
        edges.set(k, (edges.get(k) ?? 0) + 1);
      }
    }
    const bad = [...edges.values()].filter((c) => c !== 2).length;
    expect(bad).toBe(0);
  });

  it('normais orientadas: parede externa para fora, fundo interno para cima', () => {
    const mesh = buildSweptMesh(profile);
    const n = mesh.ringSize;
    const normalOfQuad = (ring: number, j: number) => {
      const p = (r: number, k: number) => {
        const o = (r * n + (k % n)) * 3;
        return [mesh.positions[o], mesh.positions[o + 1], mesh.positions[o + 2]];
      };
      const a = p(ring, j);
      const c = p(ring + 1, j + 1);
      const b = p(ring, j + 1);
      const u = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const v = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    };
    // anel 10 = primeiro ponto do perfil (base); 11 → parede externa; vértice 0 fica no lado +X
    const outer = normalOfQuad(11, 0);
    expect(outer[0]).toBeGreaterThan(0);
    // últimos anéis = fundo interno
    const floor = normalOfQuad(mesh.ringCount - 4, 3);
    expect(floor[1]).toBeGreaterThan(0);
  });
});

describe('GLB exportado pelo Blender', () => {
  const buf = readFileSync(new URL('../../public/models/new-vancouver.glb', import.meta.url));
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));

  it('é um glTF 2.0 binário válido', () => {
    expect(buf.subarray(0, 4).toString()).toBe('glTF');
    expect(buf.readUInt32LE(4)).toBe(2);
    expect(gltf.asset.version).toBe('2.0');
  });

  it('casco com as medidas externas e cores de oclusão', () => {
    const mesh = gltf.meshes.find((m: { name: string }) => m.name === 'ShellMesh');
    const attr = mesh.primitives[0].attributes;
    expect(attr.COLOR_0).toBeDefined();
    const acc = gltf.accessors[attr.POSITION];
    const size = acc.max.map((v: number, i: number) => v - acc.min[i]);
    expect(size[0]).toBeCloseTo(2.92, 3);
    expect(size[1]).toBeCloseTo(0.96, 3);
    expect(size[2]).toBeCloseTo(2.22, 3);
  });

  it('contém 12 encostos e os jatos da especificação, sem texturas externas', () => {
    const names: string[] = gltf.nodes.map((n: { name: string }) => n.name);
    expect(names.filter((n) => n.startsWith('Headrest_')).length).toBe(12);
    expect(names.filter((n) => n.startsWith('Jet_')).length).toBe(computeJets(cfg).length);
    expect(gltf.images ?? []).toHaveLength(0);
    expect(JSON.stringify(gltf.buffers)).not.toMatch(/https?:/);
  });

  it('é leve (< 1 MB)', () => {
    expect(buf.length).toBeLessThan(1024 * 1024);
  });
});

describe('detalhes', () => {
  it('um encosto por assento, sobre a borda', () => {
    const h = computeHeadrests(cfg);
    expect(h).toHaveLength(cfg.seats.length);
    for (const r of h) expect(r.position[1]).toBeGreaterThan(cfg.dimensions.height);
  });
  it('jatos ficam na superfície interna (|distância| < 6 mm)', () => {
    const dist = makeShellDistance(profile);
    for (const j of computeJets(cfg)) expect(Math.abs(dist(j.position))).toBeLessThan(0.006);
  });
});
