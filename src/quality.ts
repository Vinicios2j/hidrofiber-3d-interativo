/** Perfis de qualidade gráfica. "auto" escolhe pelo dispositivo e cai para econômico se o FPS cair. */
export type QualityPreference = 'auto' | 'alto' | 'economico';
export type QualityLevel = 'alto' | 'economico';

export interface QualitySettings {
  level: QualityLevel;
  dprMax: number;
  shadowMapSize: number;
  contactShadowRes: number;
  envResolution: number;
  /** Refração por render target (transmission do MeshPhysicalMaterial). */
  refraction: boolean;
  /** Tamanhos dos pools de partículas. */
  streamDrops: number;
  splashes: number;
  bubbles: number;
  caustics: boolean;
  /** Ocupantes projetam sombra. */
  occupantShadows: boolean;
}

export const QUALITY: Record<QualityLevel, QualitySettings> = {
  alto: {
    level: 'alto',
    dprMax: 2,
    shadowMapSize: 2048,
    contactShadowRes: 512,
    envResolution: 256,
    refraction: true,
    streamDrops: 220,
    splashes: 360,
    bubbles: 900,
    caustics: true,
    occupantShadows: true,
  },
  economico: {
    level: 'economico',
    dprMax: 1.25,
    shadowMapSize: 1024,
    // env e sombra de contato são renderizados uma única vez: mesma resolução nos dois perfis
    // (trocar a resolução recriaria alvos de renderização internos do drei)
    contactShadowRes: 512,
    envResolution: 256,
    refraction: false,
    streamDrops: 80,
    splashes: 120,
    bubbles: 300,
    caustics: true,
    occupantShadows: false,
  },
};

/** Resolve o nível efetivo: preferência explícita, ou "auto" por dispositivo e desempenho medido. */
export function resolveQuality(pref: QualityPreference, lowPowerDevice: boolean, declined: boolean): QualitySettings {
  if (pref === 'alto') return QUALITY.alto;
  if (pref === 'economico') return QUALITY.economico;
  return lowPowerDevice || declined ? QUALITY.economico : QUALITY.alto;
}
