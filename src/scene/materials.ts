import * as THREE from 'three';
import type { MaterialConfig } from '../model/types.ts';

/** Materiais PBR compartilhados (criados uma vez por configuração de modelo). */
export function createSpaMaterials(m: MaterialConfig) {
  return {
    acrylic: new THREE.MeshPhysicalMaterial({
      name: 'Acrylic',
      vertexColors: true,
      color: m.shellColor,
      roughness: m.shellRoughness,
      metalness: 0,
      clearcoat: m.shellClearcoat,
      clearcoatRoughness: 0.04,
      specularIntensity: 0.6,
      envMapIntensity: 0.42,
    }),
    headrest: new THREE.MeshStandardMaterial({ name: 'Headrest', color: m.headrestColor, roughness: 0.5, metalness: 0 }),
    chrome: new THREE.MeshStandardMaterial({ name: 'Chrome', color: m.jetColor, roughness: 0.12, metalness: 1, envMapIntensity: 1.3 }),
    nozzle: new THREE.MeshStandardMaterial({ name: 'JetNozzle', color: '#2a2e33', roughness: 0.45 }),
    water: new THREE.MeshPhysicalMaterial({
      name: 'Water',
      color: m.waterColor,
      transparent: true,
      opacity: m.waterOpacity,
      roughness: 0.03,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.02,
      ior: 1.33,
      envMapIntensity: 1.4,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  };
}

export type SpaMaterials = ReturnType<typeof createSpaMaterials>;
