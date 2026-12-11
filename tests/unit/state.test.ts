import { describe, expect, it } from 'vitest';
import { CATALOG, DEFAULT_MODEL_ID, getModel } from '../../src/catalog/catalog.ts';
import { fitDistance } from '../../src/camera/CameraRig.tsx';
import { initialState, spaReducer, type SpaState } from '../../src/state/spaState.ts';
import { formatMeters } from '../../src/ui/format.ts';

const s0 = initialState(DEFAULT_MODEL_ID, 12);

describe('estado do configurador', () => {
  it('ocupantes entre 0 e 12, um a um', () => {
    let s: SpaState = s0;
    s = spaReducer(s, { type: 'occupants/remove' });
    expect(s.occupants).toBe(0);
    for (let i = 0; i < 20; i++) s = spaReducer(s, { type: 'occupants/add' });
    expect(s.occupants).toBe(12);
    s = spaReducer(s, { type: 'occupants/remove' });
    expect(s.occupants).toBe(11);
    expect(spaReducer(s, { type: 'occupants/set', count: 99 }).occupants).toBe(12);
    expect(spaReducer(s, { type: 'occupants/set', count: -3 }).occupants).toBe(0);
    expect(spaReducer(s, { type: 'occupants/set', count: Number.NaN }).occupants).toBe(0);
  });
  it('água: ligar, pausar, esvaziar e ajuste direto', () => {
    let s = spaReducer(s0, { type: 'water/fill' });
    expect(s.waterMode).toBe('filling');
    s = spaReducer(s, { type: 'water/tick', dt: 1 });
    expect(s.waterPct).toBeGreaterThan(0);
    s = spaReducer(s, { type: 'water/pause' });
    const paused = s.waterPct;
    s = spaReducer(s, { type: 'water/tick', dt: 1 });
    expect(s.waterPct).toBe(paused);
    s = spaReducer(s, { type: 'water/drain' });
    s = spaReducer(s, { type: 'water/tick', dt: 100 });
    expect(s.waterPct).toBe(0);
    expect(s.waterMode).toBe('idle');
    s = spaReducer(s, { type: 'water/set', pct: 75 });
    expect(s.waterPct).toBe(75);
    expect(spaReducer(s, { type: 'water/set', pct: 400 }).waterPct).toBe(100);
    expect(spaReducer(spaReducer(s0, { type: 'water/drain' }), { type: 'water/tick', dt: 1 }).waterMode).toBe('idle');
  });
  it('trocar de modelo reinicia o estado', () => {
    const s = spaReducer({ ...s0, occupants: 5, waterPct: 40 }, { type: 'model/select', id: DEFAULT_MODEL_ID, maxOccupants: 12 });
    expect(s.occupants).toBe(0);
    expect(s.waterPct).toBe(0);
  });
});

describe('catálogo', () => {
  it('somente modelos com dados reais; New Vancouver disponível', () => {
    expect(CATALOG.map((c) => c.id)).toEqual(['new-vancouver']);
    expect(getModel('new-vancouver').dimensions).toEqual({ length: 2.92, width: 2.22, height: 0.96 });
    expect(() => getModel('inexistente')).toThrow();
  });
});

describe('câmera e formatação', () => {
  it('enquadramento cabe nos limites configurados', () => {
    const m = getModel(DEFAULT_MODEL_ID);
    const dir = m.camera.position.map((v, i) => v - m.camera.target[i]) as [number, number, number];
    for (const aspect of [0.75, 1, 1.6, 2]) {
      const d = fitDistance(m.dimensions, m.camera.fov, aspect, dir, m.camera.target);
      expect(d).toBeGreaterThan(m.camera.minDistance);
      expect(d).toBeLessThan(m.camera.maxDistance);
    }
  });
  it('BUG-002: tela quadrada exige câmera mais distante que tela larga', () => {
    const m = getModel(DEFAULT_MODEL_ID);
    const dir = m.camera.position.map((v, i) => v - m.camera.target[i]) as [number, number, number];
    expect(fitDistance(m.dimensions, m.camera.fov, 1, dir, m.camera.target)).toBeGreaterThan(
      fitDistance(m.dimensions, m.camera.fov, 1.6, dir, m.camera.target),
    );
  });
  it('formata metros em pt-BR', () => {
    expect(formatMeters(2.92)).toBe('2,92 m');
    expect(formatMeters(0.96)).toBe('0,96 m');
  });
});
