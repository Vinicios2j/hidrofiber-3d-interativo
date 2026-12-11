import { getModel } from '../catalog/catalog.ts';
import type { QualityPreference } from '../quality.ts';
import { clampPct, WATER_RATE, type WaterMode } from '../water/level.ts';
import { getWaterModel } from '../water/volume.ts';

export interface SpaState {
  modelId: string;
  /** Volume de água simulado (m³, ilustrativo). Não muda ao adicionar/remover pessoas. */
  waterVolume: number;
  /** Nível resultante (% visual) = f(volume, ocupantes). */
  waterPct: number;
  waterMode: WaterMode;
  occupants: number;
  maxOccupants: number;
  /** Hidromassagem demonstrativa ligada. */
  massage: boolean;
  /** O deslocamento levaria o nível acima do máximo: nível limitado e aviso exibido. */
  overflowLimited: boolean;
  quality: QualityPreference;
}

export type SpaAction =
  | { type: 'water/fill' }
  | { type: 'water/pause' }
  | { type: 'water/drain' }
  | { type: 'water/set'; pct: number }
  | { type: 'water/tick'; dt: number }
  | { type: 'occupants/add' }
  | { type: 'occupants/remove' }
  | { type: 'occupants/set'; count: number }
  | { type: 'massage/toggle' }
  | { type: 'massage/set'; on: boolean }
  | { type: 'quality/set'; quality: QualityPreference }
  | { type: 'model/select'; id: string; maxOccupants: number };

export type WaterStatus = 'Vazio' | 'Enchendo' | 'Pausado' | 'Cheio' | 'Esvaziando';

export function waterStatus(s: Pick<SpaState, 'waterMode' | 'waterPct'>): WaterStatus {
  if (s.waterMode === 'filling') return 'Enchendo';
  if (s.waterMode === 'draining') return 'Esvaziando';
  if (s.waterPct <= 0.05) return 'Vazio';
  if (s.waterPct >= 99.95) return 'Cheio';
  return 'Pausado';
}

export function initialState(modelId: string, maxOccupants: number, quality: QualityPreference = 'auto'): SpaState {
  return { modelId, waterVolume: 0, waterPct: 0, waterMode: 'idle', occupants: 0, maxOccupants, massage: false, overflowLimited: false, quality };
}

const wm = (s: SpaState) => getWaterModel(getModel(s.modelId));

/** Recalcula o nível a partir do volume; limita ao máximo (sinalizando) se o deslocamento exceder. */
function resolveLevel(s: SpaState, volume: number, occupants: number, fromOccupants: boolean): SpaState {
  const m = wm(s);
  let v = Math.max(0, volume);
  let y = m.levelForVolume(v, occupants);
  let overflow = fromOccupants ? s.overflowLimited : false;
  if (y > m.maxY + 1e-6) {
    y = m.maxY;
    v = m.volumeAtLevel(m.maxY, occupants);
    overflow = fromOccupants ? true : overflow;
  }
  const pct = v <= 0 ? 0 : clampPct(m.yToPct(y));
  return { ...s, waterVolume: v, waterPct: pct, occupants, overflowLimited: overflow };
}

export function spaReducer(state: SpaState, action: SpaAction): SpaState {
  switch (action.type) {
    case 'water/fill':
      return state.waterPct >= 100 ? { ...state, waterMode: 'idle' } : { ...state, waterMode: 'filling', overflowLimited: false };
    case 'water/pause':
      return { ...state, waterMode: 'idle' };
    case 'water/drain':
      return state.waterPct <= 0 ? { ...state, waterMode: 'idle' } : { ...state, waterMode: 'draining', overflowLimited: false };
    case 'water/set': {
      const pct = clampPct(action.pct);
      const m = wm(state);
      const v = pct <= 0 ? 0 : m.volumeAtLevel(m.pctToY(pct), state.occupants);
      return { ...state, waterVolume: v, waterPct: pct, waterMode: 'idle', overflowLimited: false };
    }
    case 'water/tick': {
      if (state.waterMode === 'idle' || action.dt <= 0) return state;
      const m = wm(state);
      // vazão visual: 100% (sem ocupantes) em ~11 s; não é especificação de vazão real
      const rate = (m.maxVolume * WATER_RATE) / 100;
      const dir = state.waterMode === 'filling' ? 1 : -1;
      const next = resolveLevel(state, state.waterVolume + dir * rate * action.dt, state.occupants, false);
      if (dir > 0 && next.waterPct >= 100) return { ...next, waterPct: 100, waterMode: 'idle' };
      if (dir < 0 && next.waterVolume <= 0) return { ...next, waterVolume: 0, waterPct: 0, waterMode: 'idle' };
      return next;
    }
    case 'occupants/add':
      return resolveLevel(state, state.waterVolume, Math.min(state.maxOccupants, state.occupants + 1), true);
    case 'occupants/remove':
      return resolveLevel(state, state.waterVolume, Math.max(0, state.occupants - 1), true);
    case 'occupants/set': {
      const c = Math.round(Number.isFinite(action.count) ? action.count : 0);
      return resolveLevel(state, state.waterVolume, Math.min(state.maxOccupants, Math.max(0, c)), true);
    }
    case 'massage/toggle':
      return { ...state, massage: !state.massage };
    case 'massage/set':
      return { ...state, massage: action.on };
    case 'quality/set':
      return { ...state, quality: action.quality };
    case 'model/select':
      return { ...initialState(action.id, action.maxOccupants, state.quality) };
    default:
      return state;
  }
}
