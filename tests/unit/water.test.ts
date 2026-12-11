import { describe, expect, it } from 'vitest';
import { NEW_VANCOUVER } from '../../src/catalog/newVancouver.ts';
import { sdfRoundedRect } from '../../src/model/contour.ts';
import { buildProfile, cavitySectionAt, floorY } from '../../src/model/profile.ts';
import { makeShellDistance } from '../../src/occupants/collision.ts';
import { clampPct, percentToY, stepWater } from '../../src/water/level.ts';
import { buildWaterSurface, WATER_WALL_GAP } from '../../src/water/waterGeometry.ts';

const cfg = NEW_VANCOUVER;
const profile = buildProfile(cfg.dimensions, cfg.shell);
const dist = makeShellDistance(profile);

describe('nível da água', () => {
  it('0% fica no fundo e 100% no nível máximo, abaixo da borda', () => {
    expect(percentToY(cfg, 0)).toBeGreaterThan(floorY(profile));
    expect(percentToY(cfg, 100)).toBeCloseTo(cfg.water.maxLevelY, 9);
    expect(cfg.water.maxLevelY).toBeLessThan(cfg.dimensions.height - 0.05);
  });
  it('é monotônico e limita entradas inválidas', () => {
    let prev = -Infinity;
    for (let p = 0; p <= 100; p += 5) {
      const y = percentToY(cfg, p);
      expect(y).toBeGreaterThan(prev);
      prev = y;
    }
    expect(clampPct(-10)).toBe(0);
    expect(clampPct(150)).toBe(100);
    expect(clampPct(Number.NaN)).toBe(0);
  });
  it('encher, pausar e esvaziar progressivamente', () => {
    let s = { pct: 0, mode: 'filling' as const as 'filling' | 'idle' | 'draining' };
    s = stepWater(s.pct, s.mode, 1);
    expect(s.pct).toBeGreaterThan(0);
    expect(s.pct).toBeLessThan(100);
    for (let i = 0; i < 100 && s.mode !== 'idle'; i++) s = stepWater(s.pct, s.mode, 0.5);
    expect(s).toEqual({ pct: 100, mode: 'idle' });
    expect(stepWater(40, 'idle', 1)).toEqual({ pct: 40, mode: 'idle' });
    s = { pct: 100, mode: 'draining' };
    for (let i = 0; i < 100 && s.mode !== 'idle'; i++) s = stepWater(s.pct, s.mode, 0.5);
    expect(s).toEqual({ pct: 0, mode: 'idle' });
  });
});

describe('superfície da água nunca atravessa o casco', () => {
  const levels = [1, 10, 25, 33, 40, 48, 50, 60, 75, 90, 100];
  for (const pct of levels) {
    it(`nível ${pct}%: todos os vértices dentro da cavidade e com folga da parede`, () => {
      const y = percentToY(cfg, pct);
      const w = buildWaterSurface(profile, y)!;
      expect(w).not.toBeNull();
      const sec = cavitySectionAt(profile, y)!;
      for (let i = 0; i < w.positions.length; i += 3) {
        const x = w.positions[i];
        const z = w.positions[i + 2];
        expect(w.positions[i + 1]).toBeCloseTo(y, 6); // float32: 1 µm
        // dentro da seção interna naquela altura, recuado pelo menos WATER_WALL_GAP
        expect(sdfRoundedRect(x, z, sec.a, sec.b, sec.r)).toBeLessThanOrEqual(-WATER_WALL_GAP + 1e-5);
        // e do lado "ar/água" da superfície do casco
        expect(dist([x, y, z])).toBeGreaterThan(0);
      }
    });
  }

  it('superfície cobre o banco quando o nível passa da altura do assento', () => {
    const below = buildWaterSurface(profile, cfg.shell.benchY - 0.02)!;
    const above = buildWaterSurface(profile, cfg.shell.benchY + 0.02)!;
    expect(above.a).toBeGreaterThan(below.a + 0.15);
  });
});
