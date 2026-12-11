/**
 * Tipos da configuração reutilizável de modelos de spa.
 * Unidade: metros. Eixos: X = comprimento, Z = largura, Y = altura (chão em Y = 0).
 */

export type Vec3 = [number, number, number];

export type ProfilePart =
  | 'base'
  | 'outer'
  | 'rim'
  | 'wall'
  | 'bench'
  | 'footwell'
  | 'floor';

/** Ponto do perfil varrido: s = recuo a partir da borda externa, y = altura, r = raio do canto em planta. */
export interface ProfilePoint {
  s: number;
  y: number;
  r: number;
  part: ProfilePart;
}

/** Parâmetros do casco usados para gerar o perfil (hipóteses documentadas em docs/MODELO-3D.md). */
export interface ShellParams {
  /** Raio do canto externo em planta. */
  outerCornerRadius: number;
  /** Raio do arredondamento externo da borda (lábio). */
  lipRadius: number;
  /** Recuo onde a parede interna começa (largura da borda). */
  rimInset: number;
  /** Raio do arredondamento interno da borda. */
  rimInnerRadius: number;
  /** Recuo da parede interna junto ao banco (inclinação do encosto). */
  wallBottomInset: number;
  /** Altura do topo do banco perimetral. */
  benchY: number;
  /** Recuo da borda frontal do banco. */
  benchFrontInset: number;
  /** Recuo da parede do poço junto ao fundo. */
  footwellBottomInset: number;
  /** Altura do fundo interno. */
  floorY: number;
  /** Raios de canto em planta: topo da parede, base da parede, frente do banco, fundo. */
  cornerRadii: { wallTop: number; wallBottom: number; benchFront: number; floor: number };
}

export interface SeatPose {
  id: string;
  /** Rótulo legível, p.ex. "Lado longo A — centro". */
  label: string;
  kind: 'long' | 'short' | 'corner';
  /** Centro do quadril (articulação) em coordenadas de mundo. */
  hip: Vec3;
  /** Rotação em Y: frente do ocupante = (sin yaw, 0, cos yaw). */
  yaw: number;
  /** Ajustes de postura das pernas (configuráveis por assento). */
  legYaw: number;
  kneeSpread: number;
  shinForward: number;
}

export interface CameraConfig {
  position: Vec3;
  target: Vec3;
  fov: number;
  minDistance: number;
  maxDistance: number;
  minPolarAngle: number;
  maxPolarAngle: number;
}

export interface MaterialConfig {
  shellColor: string;
  shellRoughness: number;
  shellClearcoat: number;
  headrestColor: string;
  jetColor: string;
  waterColor: string;
  waterOpacity: number;
}

/**
 * Bica DEMONSTRATIVA de enchimento (hipótese visual, não é a posição real da válvula de
 * entrada do fabricante). Separada dos jatos de hidromassagem.
 */
export interface InletSpec {
  id: string;
  /** Saída da bica (m). */
  origin: Vec3;
  /** Velocidade inicial ilustrativa do filete (m/s). */
  velocity: Vec3;
  /** Normal da parede onde a bica está fixada (aponta para fora da cavidade). */
  wallNormal: Vec3;
}

export interface SpaModelConfig {
  id: string;
  name: string;
  available: boolean;
  /** Fonte dos dados comerciais/técnicos exibidos. */
  source: { url: string; checkedAt: string };
  /** Medidas externas informadas (m). */
  dimensions: { length: number; width: number; height: number };
  /** Capacidade informada pelo fabricante (não validada ergonomicamente). */
  informedCapacity: number;
  /** Arquivo GLB relativo a BASE_URL; se falhar, usa a malha procedural. */
  glbPath: string | null;
  shell: ShellParams;
  water: { maxLevelY: number };
  /** Bicas demonstrativas de enchimento (geradas por scripts/find-inlets.ts e validadas em teste). */
  inlets: InletSpec[];
  seats: SeatPose[];
  /** Ordem em que os assentos são ocupados ao adicionar pessoas. */
  seatFillOrder: string[];
  camera: CameraConfig;
  materials: MaterialConfig;
}
