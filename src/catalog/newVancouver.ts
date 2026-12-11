import { buildProfile } from '../model/profile.ts';
import { computeSeats, symmetricLayout, type SymmetricPosture } from '../model/seats.ts';
import type { ShellParams, SpaModelConfig } from '../model/types.ts';

/**
 * Spa New Vancouver — reconstrução visual aproximada.
 * Medidas externas e capacidade: página pública do produto (consultada em 2026-12-11).
 * Toda a geometria interna abaixo é HIPÓTESE (sem CAD/medidas internas do fabricante).
 */

const dimensions = { length: 2.92, width: 2.22, height: 0.96 };

const shell: ShellParams = {
  outerCornerRadius: 0.32,
  lipRadius: 0.035,
  rimInset: 0.14,
  rimInnerRadius: 0.03,
  wallBottomInset: 0.26,
  benchY: 0.43,
  benchFrontInset: 0.62,
  footwellBottomInset: 0.66,
  floorY: 0.07,
  cornerRadii: { wallTop: 0.46, wallBottom: 0.4, benchFront: 0.2, floor: 0.16 },
};

/**
 * Postura dos ocupantes obtida por busca numérica (scripts/tune-seats.ts) minimizando
 * interseções corpo×corpo e corpo×casco nas cápsulas de colisão.
 */
export const NEW_VANCOUVER_POSTURE: SymmetricPosture = {
  longX: 0.492,
  cYaw: 0,
  cLeg: 0.089,
  cSpread: 0.07,
  cShin: 0.052,
  cAlong: 0.039,
  oLeg: 0.328,
  oSpread: 0.084,
  oShin: -0.027,
  mSpread: 0.072,
  mShin: 0.072,
  sSpread: 0.091,
  sShin: 0.1,
};

export const NEW_VANCOUVER_BASE_LAYOUT = { hipAboveBench: 0.088, hipFromWall: 0.118 };
export const NEW_VANCOUVER_LAYOUT = symmetricLayout(NEW_VANCOUVER_BASE_LAYOUT, NEW_VANCOUVER_POSTURE);

const profile = buildProfile(dimensions, shell);

export const NEW_VANCOUVER: SpaModelConfig = {
  id: 'new-vancouver',
  name: 'Spa New Vancouver',
  available: true,
  source: {
    url: 'https://hidrofiberdobrasil.com.br/produto/spa-new-vancouver-o-maior-do-brasil/',
    checkedAt: '2026-12-11',
  },
  dimensions,
  informedCapacity: 12,
  glbPath: 'models/new-vancouver.glb',
  shell,
  water: { maxLevelY: 0.84 },
  // Hipótese demonstrativa: duas bicas nas cabeceiras, entre o assento central e o canto,
  // com o filete caindo no poço sem tocar casco nem manequins (npm run model:inlets).
  inlets: [
    { id: 'inlet-A', origin: [1.278, 0.9, -0.2361], velocity: [-1.5, 0.6, 0], wallNormal: [1, 0, 0] },
    { id: 'inlet-B', origin: [-1.278, 0.9, 0.2361], velocity: [1.5, 0.6, 0], wallNormal: [-1, 0, 0] },
  ],
  seats: computeSeats(profile, shell, NEW_VANCOUVER_LAYOUT),
  seatFillOrder: [
    'long-A-1',
    'long-B-1',
    'short-A',
    'short-B',
    'long-A-0',
    'long-B-2',
    'long-A-2',
    'long-B-0',
    'corner-pp',
    'corner-nn',
    'corner-np',
    'corner-pn',
  ],
  camera: {
    position: [2.9, 3.35, 2.75],
    target: [0, 0.3, 0],
    fov: 34,
    minDistance: 2.4,
    maxDistance: 12,
    minPolarAngle: 0.12,
    maxPolarAngle: 1.42,
  },
  materials: {
    shellColor: '#fbfbf9',
    shellRoughness: 0.18,
    shellClearcoat: 1,
    headrestColor: '#151617',
    jetColor: '#c9ced3',
    waterColor: '#4fb8cc',
    waterOpacity: 0.42,
  },
};
