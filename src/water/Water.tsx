import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { buildProfile } from '../model/profile.ts';
import type { SpaModelConfig } from '../model/types.ts';
import type { SpaMaterials } from '../scene/materials.ts';
import { percentToY } from './level.ts';
import { buildWaterSurface } from './waterGeometry.ts';

const RIPPLE_AMPLITUDE = 0.0035;

/**
 * Lâmina d'água: o contorno é recalculado a cada nível a partir do perfil interno
 * do casco, portanto acompanha banco, poço e cantos sem atravessar a parede.
 */
export function Water({
  config,
  pct,
  materials,
  animate,
}: {
  config: SpaModelConfig;
  pct: number;
  materials: SpaMaterials;
  animate: boolean;
}) {
  const profile = useMemo(() => buildProfile(config.dimensions, config.shell), [config]);
  // quantiza para evitar reconstruir a malha a cada fração de milímetro
  const yq = Math.round(percentToY(config, pct) * 2000) / 2000;
  const data = useMemo(() => (pct > 0 ? buildWaterSurface(profile, yq) : null), [profile, yq, pct]);
  const geometry = useMemo(() => {
    if (!data) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(data.positions.slice(), 3));
    g.setIndex(new THREE.BufferAttribute(data.indices, 1));
    g.computeVertexNormals();
    return g;
  }, [data]);
  useEffect(() => () => geometry?.dispose(), [geometry]);
  const t = useRef(0);

  useFrame((_, dt) => {
    if (!geometry || !data || !animate) return;
    t.current += Math.min(dt, 0.05);
    const pos = geometry.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const base = data.positions;
    const w = data.rippleWeight;
    const time = t.current;
    for (let i = 0; i < w.length; i++) {
      const x = base[i * 3];
      const z = base[i * 3 + 2];
      const h =
        Math.sin(x * 7.0 + time * 1.6) * 0.55 + Math.sin(z * 9.0 - time * 1.25) * 0.35 + Math.sin((x + z) * 13.0 + time * 2.1) * 0.15;
      arr[i * 3 + 1] = data.y + h * RIPPLE_AMPLITUDE * w[i];
    }
    pos.needsUpdate = true;
    geometry.computeVertexNormals();
  });

  if (!geometry) return null;
  return <mesh name="Water" geometry={geometry} material={materials.water} renderOrder={2} />;
}
