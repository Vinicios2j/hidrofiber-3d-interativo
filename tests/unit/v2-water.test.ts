import { describe, expect, it } from 'vitest';
import { NEW_VANCOUVER } from '../../src/catalog/newVancouver.ts';
import { makeCavityLookup } from '../../src/effects/cavity.ts';
import { checkInlet, impactTime } from '../../src/effects/inlet.ts';
import { FluidSim, MAX_SUBSTEPS, SIM_STEP, type SimInput } from '../../src/effects/sim.ts';
import { computeJets } from '../../src/model/details.ts';
import { buildProfile } from '../../src/model/profile.ts';
import { buildBody } from '../../src/occupants/body.ts';
import { QUALITY, resolveQuality } from '../../src/quality.ts';
import { initialState, spaReducer, waterStatus, type SpaAction, type SpaState } from '../../src/state/spaState.ts';
import { getWaterModel } from '../../src/water/volume.ts';
import { WATER_WALL_GAP } from '../../src/water/waterGeometry.ts';
import { BottomMap, createSurfaceBuffers, fillSurface } from '../../src/water/waterSurface.ts';

const cfg = NEW_VANCOUVER;
const profile = buildProfile(cfg.dimensions, cfg.shell);
const look = makeCavityLookup(profile);
const jets = computeJets(cfg, profile).map((j) => ({ position: j.position, normal: j.normal }));
const wm = getWaterModel(cfg);
const bodiesFor = (n: number) => cfg.seatFillOrder.slice(0, n).map((id) => buildBody(cfg.seats.find((s) => s.id === id)!));

const start = () => initialState(cfg.id, cfg.seats.length);
const run = (s: SpaState, ...actions: SpaAction[]) => actions.reduce(spaReducer, s);
const tick = (s: SpaState, total: number, dt: number) => {
  let t = 0;
  while (t < total - 1e-12) {
    const d = Math.min(dt, total - t);
    s = spaReducer(s, { type: 'water/tick', dt: d });
    t += d;
  }
  return s;
};

describe('V2 — enchimento, pausa, esvaziamento e status', () => {
  it('ligar enche gradualmente; desligar preserva o nível; esvaziar reduz gradualmente', () => {
    let s = run(start(), { type: 'water/fill' });
    expect(waterStatus(s)).toBe('Enchendo');
    s = tick(s, 2, 1 / 60);
    const filled = s.waterPct;
    expect(filled).toBeGreaterThan(5);
    expect(filled).toBeLessThan(60);
    s = run(s, { type: 'water/pause' });
    expect(waterStatus(s)).toBe('Pausado');
    s = tick(s, 3, 1 / 60);
    expect(s.waterPct).toBe(filled);
    s = run(s, { type: 'water/drain' });
    expect(waterStatus(s)).toBe('Esvaziando');
    const before = s.waterPct;
    s = tick(s, 0.5, 1 / 60);
    expect(s.waterPct).toBeLessThan(before);
    expect(s.waterPct).toBeGreaterThan(0);
    s = tick(s, 30, 1 / 60);
    expect(s.waterPct).toBe(0);
    expect(s.waterVolume).toBe(0);
    expect(waterStatus(s)).toBe('Vazio');
    expect(s.waterMode).toBe('idle');
  });

  it('limite máximo: enchimento para em 100% (Cheio) e não passa disso', () => {
    let s = run(start(), { type: 'water/fill' });
    s = tick(s, 60, 1 / 30);
    expect(s.waterPct).toBe(100);
    expect(s.waterMode).toBe('idle');
    expect(waterStatus(s)).toBe('Cheio');
    expect(run(s, { type: 'water/fill' }).waterMode).toBe('idle');
    expect(wm.pctToY(s.waterPct)).toBeCloseTo(cfg.water.maxLevelY, 6);
  });

  it('slider: ajuste direto sincroniza nível e volume e interrompe o fluxo', () => {
    let s = run(start(), { type: 'water/fill' }, { type: 'water/set', pct: 37 });
    expect(s.waterPct).toBe(37);
    expect(s.waterMode).toBe('idle');
    expect(s.waterVolume).toBeCloseTo(wm.volumeAtLevel(wm.pctToY(37), 0), 9);
    s = run(s, { type: 'water/set', pct: 250 });
    expect(s.waterPct).toBe(100);
    s = run(s, { type: 'water/set', pct: Number.NaN });
    expect(s.waterPct).toBe(0);
  });

  it('independência do FPS: mesmo tempo total com 30, 60 e 144 Hz dá o mesmo nível', () => {
    const at = (dt: number) => tick(run(start(), { type: 'water/fill' }), 4, dt).waterPct;
    const a = at(1 / 30);
    expect(at(1 / 60)).toBeCloseTo(a, 6);
    expect(at(1 / 144)).toBeCloseTo(a, 6);
  });
});

describe('V2 — deslocamento por ocupantes', () => {
  it('adicionar pessoas sobe o nível sem criar água; remover devolve o nível', () => {
    let s = run(start(), { type: 'water/set', pct: 50 });
    const v = s.waterVolume;
    s = run(s, { type: 'occupants/set', count: 6 });
    expect(s.waterVolume).toBeCloseTo(v, 12);
    expect(s.waterPct).toBeGreaterThan(50.5);
    s = run(s, { type: 'occupants/set', count: 0 });
    expect(s.waterPct).toBeCloseTo(50, 6);
  });

  it('deslocamento cresce com o número de ocupantes', () => {
    const base = run(start(), { type: 'water/set', pct: 60 });
    const lv = [0, 3, 6, 9, 12].map((n) => run(base, { type: 'occupants/set', count: n }).waterPct);
    for (let i = 1; i < lv.length; i++) expect(lv[i]).toBeGreaterThan(lv[i - 1]);
  });

  it('extravasamento: nível limitado ao máximo, com aviso', () => {
    let s = run(start(), { type: 'water/set', pct: 100 });
    s = run(s, { type: 'occupants/set', count: 12 });
    expect(s.waterPct).toBe(100);
    expect(s.overflowLimited).toBe(true);
    expect(wm.levelForVolume(s.waterVolume, 12)).toBeLessThanOrEqual(cfg.water.maxLevelY + 1e-6);
    // ajuste manual limpa o aviso
    expect(run(s, { type: 'water/set', pct: 80 }).overflowLimited).toBe(false);
  });

  it('sem água, ocupantes não geram nível', () => {
    expect(run(start(), { type: 'occupants/set', count: 12 }).waterPct).toBe(0);
  });

  it('volume do corpo estimado é plausível e só conta a parte submersa', () => {
    const one = wm.bodyVolume(2, 1);
    expect(one).toBeGreaterThan(0.03);
    expect(one).toBeLessThan(0.09);
    expect(wm.bodyVolume(wm.minY, 1)).toBeLessThan(one * 0.05);
  });
});

describe('V2 — entrada de enchimento (hipótese demonstrativa)', () => {
  const bodies12 = bodiesFor(12).flat();
  it('bicas não atravessam casco nem corpos e caem no poço', () => {
    for (const inlet of cfg.inlets) {
      const c = checkInlet(inlet, look, bodies12);
      expect(c.wallClearance).toBeGreaterThan(0);
      expect(c.bodyClearance).toBeGreaterThan(0);
      expect(c.landsInFootwell).toBe(true);
      expect(c.apexY).toBeLessThan(profile.H);
      expect(look.sdf(...inlet.origin)).toBeLessThan(0);
    }
  });

  it('bicas são separadas dos jatos de hidromassagem', () => {
    for (const inlet of cfg.inlets)
      for (const j of jets) expect(Math.hypot(...([0, 1, 2].map((k) => inlet.origin[k] - j.position[k]) as [number, number, number]))).toBeGreaterThan(0.1);
  });

  it('trajetória visível encurta quando o nível sobe', () => {
    const inlet = cfg.inlets[0];
    const times = [0, 25, 50, 75, 100].map((p) => impactTime(inlet, wm.pctToY(p), look.floor));
    for (let i = 1; i < times.length; i++) expect(times[i]).toBeLessThan(times[i - 1]);
  });
});

function makeSim(cap = QUALITY.alto) {
  return new FluidSim({ inlets: cfg.inlets, jets, look, capacity: { drops: cap.streamDrops, splashes: cap.splashes, bubbles: cap.bubbles }, seed: 3 });
}

describe('V2 — simulação de partículas', () => {
  const full: SimInput = { levelY: wm.pctToY(80), hasWater: true, inflow: true, massage: true };

  it('determinística e independente do FPS (30 Hz × 144 Hz)', () => {
    const a = makeSim();
    const b = makeSim();
    for (let i = 0; i < 60; i++) a.advance(1 / 30, full);
    for (let i = 0; i < 288; i++) b.advance(1 / 144, full);
    expect(a.time).toBeCloseTo(b.time, 9);
    expect(Array.from(a.bubbles.py)).toEqual(Array.from(b.bubbles.py));
    expect(Array.from(a.splashes.px)).toEqual(Array.from(b.splashes.px));
    expect(Array.from(a.ripples)).toEqual(Array.from(b.ripples));
  });

  it('limita subpassos por quadro (aba voltando do segundo plano)', () => {
    const s = makeSim();
    expect(s.advance(5, full)).toBe(MAX_SUBSTEPS);
    expect(s.time).toBeCloseTo(MAX_SUBSTEPS * SIM_STEP, 9);
  });

  it('nenhuma partícula fora da cavidade, acima da borda ou dentro dos corpos (12 ocupantes)', () => {
    const s = makeSim();
    s.setBodies(bodiesFor(12));
    const caps = bodiesFor(12).flat();
    const inside = (x: number, y: number, z: number) =>
      caps.some((c) => {
        const e = [c.b[0] - c.a[0], c.b[1] - c.a[1], c.b[2] - c.a[2]];
        const l2 = e[0] ** 2 + e[1] ** 2 + e[2] ** 2;
        const t = Math.max(0, Math.min(1, ((x - c.a[0]) * e[0] + (y - c.a[1]) * e[1] + (z - c.a[2]) * e[2]) / l2));
        return Math.hypot(c.a[0] + e[0] * t - x, c.a[1] + e[1] * t - y, c.a[2] + e[2] * t - z) < c.radius;
      });
    let checked = 0;
    for (let f = 0; f < 600; f++) {
      const lvl = wm.pctToY(30 + (f / 600) * 60);
      s.advance(1 / 60, { ...full, levelY: lvl });
      if (f % 20) continue;
      for (const pool of [s.drops, s.splashes, s.bubbles]) {
        for (let i = 0; i < pool.capacity; i++) {
          if (pool.life[i] <= 0) continue;
          checked++;
          const [x, y, z] = [pool.px[i], pool.py[i], pool.pz[i]];
          expect(look.sdf(x, y, z)).toBeLessThan(0);
          expect(y).toBeLessThan(profile.H);
          expect(inside(x, y, z)).toBe(false);
        }
      }
      for (let i = 0; i < s.bubbles.capacity; i++) if (s.bubbles.life[i] > 0) expect(s.bubbles.py[i]).toBeLessThanOrEqual(lvl);
    }
    expect(checked).toBeGreaterThan(1000);
  });

  it('hidromassagem: bolhas só com água cobrindo jatos; jatos secos não funcionam', () => {
    const dry = makeSim();
    for (let i = 0; i < 120; i++) dry.advance(1 / 60, { levelY: look.floor, hasWater: false, inflow: false, massage: true });
    expect(dry.bubbles.alive).toBe(0);
    expect(dry.activeJets).toBe(0);
    // nível abaixo de todos os jatos (os mais baixos ficam a 0,24 m)
    const low = makeSim();
    for (let i = 0; i < 120; i++) low.advance(1 / 60, { levelY: 0.2, hasWater: true, inflow: false, massage: true });
    expect(low.bubbles.alive).toBe(0);
    // só os jatos do poço submersos
    const mid = makeSim();
    for (let i = 0; i < 120; i++) mid.advance(1 / 60, { levelY: 0.5, hasWater: true, inflow: false, massage: true });
    const expected = jets.filter((j) => j.position[1] < 0.5 - 0.03).length;
    expect(mid.activeJets).toBe(expected);
    expect(expected).toBeLessThan(jets.length);
    expect(mid.bubbles.alive).toBeGreaterThan(20);
    // desligada: nenhuma bolha nova; as existentes sobem e somem
    for (let i = 0; i < 600; i++) mid.advance(1 / 60, { levelY: 0.5, hasWater: true, inflow: false, massage: false });
    expect(mid.bubbles.alive).toBe(0);
  });

  it('bolhas estouram na superfície gerando ondulações', () => {
    const s = makeSim();
    for (let i = 0; i < 180; i++) s.advance(1 / 60, { ...full, inflow: false });
    let small = 0;
    for (let i = 8; i < 24; i++) if (s.ripples[i * 4 + 2] > 0) small++;
    expect(small).toBeGreaterThan(0);
  });

  it('desligar a água interrompe o fluxo: o filete cai e desaparece', () => {
    const s = makeSim();
    for (let i = 0; i < 60; i++) s.advance(1 / 60, { ...full, massage: false });
    expect(s.streams[0].impacting).toBe(true);
    for (let i = 0; i < 6; i++) s.advance(1 / 60, { ...full, inflow: false, massage: false });
    expect(s.streams[0].tStart).toBeGreaterThan(0);
    for (let i = 0; i < 60; i++) s.advance(1 / 60, { ...full, inflow: false, massage: false });
    expect(s.streams[0].tEnd - s.streams[0].tStart).toBeLessThan(1e-6);
    expect(s.streams[0].impacting).toBe(false);
  });

  it('pools reutilizam os mesmos buffers e respeitam a capacidade', () => {
    const s = makeSim(QUALITY.economico);
    const refs = [s.bubbles.px, s.splashes.py, s.drops.vx, s.ripples];
    for (let i = 0; i < 300; i++) s.advance(1 / 60, full);
    expect([s.bubbles.px, s.splashes.py, s.drops.vx, s.ripples]).toEqual(refs);
    expect(s.bubbles.alive).toBeLessThanOrEqual(QUALITY.economico.bubbles);
    s.reset();
    expect(s.bubbles.alive + s.splashes.alive + s.drops.alive).toBe(0);
  });

  it('onda de deslocamento registrada na posição do assento', () => {
    const s = makeSim();
    s.disturb(0.5, 0.6, 0.01);
    expect(Array.from(s.ripples.slice(0, 4))).toEqual([0.5, 0.6, 0, 0.01].map((v) => Math.fround(v)));
  });
});

describe('V2 — superfície respeita o contorno interno em todos os níveis', () => {
  const bottom = new BottomMap(look, profile.A, profile.B);
  const buf = createSurfaceBuffers();
  it.each([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100])('%i%%: vértices dentro da seção (parede inclinada) e profundidade ≥ 0', (pct) => {
    const y = wm.pctToY(pct);
    const n0 = buf.vertexCount;
    expect(fillSurface(buf, profile, bottom, y)).not.toBeNull();
    expect(buf.vertexCount).toBe(n0);
    for (let i = 0; i < buf.vertexCount; i++) {
      const x = buf.positions[i * 3];
      const z = buf.positions[i * 3 + 2];
      expect(look.sdf(x, y, z)).toBeLessThanOrEqual(-WATER_WALL_GAP + 2e-4);
      expect(buf.depth[i]).toBeGreaterThanOrEqual(0);
      expect(buf.edge[i]).toBeGreaterThanOrEqual(0);
    }
    // a borda não ondula (peso zero) para nunca atravessar o casco
    expect(buf.edge[0]).toBe(0);
  });
});

describe('V2 — perfis de qualidade', () => {
  it('Auto escolhe pelo aparelho e cai para Econômico quando o desempenho cai', () => {
    expect(resolveQuality('auto', false, false).level).toBe('alto');
    expect(resolveQuality('auto', true, false).level).toBe('economico');
    expect(resolveQuality('auto', false, true).level).toBe('economico');
    expect(resolveQuality('alto', true, true).level).toBe('alto');
    expect(resolveQuality('economico', false, false).level).toBe('economico');
  });

  it('Econômico reduz DPR, partículas, sombras e desliga a refração', () => {
    const a = QUALITY.alto;
    const e = QUALITY.economico;
    expect(e.dprMax).toBeLessThan(a.dprMax);
    expect(e.bubbles).toBeLessThan(a.bubbles);
    expect(e.splashes).toBeLessThan(a.splashes);
    expect(e.streamDrops).toBeLessThan(a.streamDrops);
    expect(e.shadowMapSize).toBeLessThan(a.shadowMapSize);
    expect(e.refraction).toBe(false);
    expect(a.refraction).toBe(true);
    expect(e.occupantShadows).toBe(false);
  });

  it('trocar de modelo preserva a preferência de qualidade', () => {
    const s = run(start(), { type: 'quality/set', quality: 'economico' }, { type: 'massage/set', on: true }, { type: 'model/select', id: cfg.id, maxOccupants: 12 });
    expect(s.quality).toBe('economico');
    expect(s.massage).toBe(false);
  });
});
