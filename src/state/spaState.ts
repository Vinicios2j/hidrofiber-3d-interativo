import { clampPct, stepWater, type WaterMode } from '../water/level.ts';

export interface SpaState {
  modelId: string;
  waterPct: number;
  waterMode: WaterMode;
  occupants: number;
  maxOccupants: number;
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
  | { type: 'model/select'; id: string; maxOccupants: number };

export function initialState(modelId: string, maxOccupants: number): SpaState {
  return { modelId, waterPct: 0, waterMode: 'idle', occupants: 0, maxOccupants };
}

export function spaReducer(state: SpaState, action: SpaAction): SpaState {
  switch (action.type) {
    case 'water/fill':
      return state.waterPct >= 100 ? { ...state, waterMode: 'idle' } : { ...state, waterMode: 'filling' };
    case 'water/pause':
      return { ...state, waterMode: 'idle' };
    case 'water/drain':
      return state.waterPct <= 0 ? { ...state, waterMode: 'idle' } : { ...state, waterMode: 'draining' };
    case 'water/set':
      return { ...state, waterPct: clampPct(action.pct), waterMode: 'idle' };
    case 'water/tick': {
      const r = stepWater(state.waterPct, state.waterMode, action.dt);
      if (r.pct === state.waterPct && r.mode === state.waterMode) return state;
      return { ...state, waterPct: r.pct, waterMode: r.mode };
    }
    case 'occupants/add':
      return { ...state, occupants: Math.min(state.maxOccupants, state.occupants + 1) };
    case 'occupants/remove':
      return { ...state, occupants: Math.max(0, state.occupants - 1) };
    case 'occupants/set': {
      const c = Math.round(Number.isFinite(action.count) ? action.count : 0);
      return { ...state, occupants: Math.min(state.maxOccupants, Math.max(0, c)) };
    }
    case 'model/select':
      return { ...initialState(action.id, action.maxOccupants) };
    default:
      return state;
  }
}
