import { describe, expect, it } from 'vitest';
import { NEW_VANCOUVER } from '../../src/catalog/newVancouver.ts';
import { sdfRoundedRect } from '../../src/model/contour.ts';
import { buildProfile } from '../../src/model/profile.ts';
import { analyseOccupancy, bodiesFor } from '../../src/occupants/analysis.ts';
import { segmentDistance } from '../../src/occupants/collision.ts';

const cfg = NEW_VANCOUVER;
const profile = buildProfile(cfg.dimensions, cfg.shell);

describe('distância segmento-segmento', () => {
  it('casos conhecidos', () => {
    expect(segmentDistance([0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0])).toBeCloseTo(1, 9);
    expect(segmentDistance([0, 0, 0], [1, 0, 0], [0.5, -1, 1], [0.5, 1, 1])).toBeCloseTo(1, 9);
    expect(segmentDistance([0, 0, 0], [0, 0, 0], [3, 4, 0], [3, 4, 0])).toBeCloseTo(5, 9);
  });
});

describe('assentos', () => {
  it('12 assentos únicos e ordem de preenchimento cobre todos', () => {
    const ids = cfg.seats.map((s) => s.id);
    expect(new Set(ids).size).toBe(12);
    expect(new Set(cfg.seatFillOrder)).toEqual(new Set(ids));
    expect(cfg.seats.length).toBe(cfg.informedCapacity);
  });
});

describe('ocupação sem interseções relevantes', () => {
  for (let n = 1; n <= 12; n++) {
    it(`${n} ocupante(s): sem corpo×corpo e sem corpo×casco além da tolerância`, () => {
      const r = analyseOccupancy(cfg, cfg.seatFillOrder.slice(0, n));
      expect(r.issues).toEqual([]);
    });
  }

  it('todos os segmentos do corpo ficam dentro da projeção externa do spa', () => {
    for (const b of bodiesFor(cfg, cfg.seatFillOrder)) {
      for (const c of b.caps) {
        for (const p of [c.a, c.b]) {
          expect(sdfRoundedRect(p[0], p[2], profile.A, profile.B, cfg.shell.outerCornerRadius)).toBeLessThan(0);
        }
      }
    }
  });

  it('pés apoiados no fundo (tornozelo/pé acima do piso, no máximo 12 cm)', () => {
    for (const b of bodiesFor(cfg, cfg.seatFillOrder)) {
      for (const c of b.caps.filter((k) => k.part === 'footL' || k.part === 'footR')) {
        const low = Math.min(c.a[1], c.b[1]) - c.radius;
        expect(low).toBeGreaterThan(cfg.shell.floorY - 0.02);
        expect(low).toBeLessThan(cfg.shell.floorY + 0.12);
      }
    }
  });
});
