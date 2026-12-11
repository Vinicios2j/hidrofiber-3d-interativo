import { OrbitControls } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type { CameraConfig } from '../model/types.ts';

export interface CameraApi {
  reset: () => void;
  /** Gira (rad) em azimute/polar e aproxima/afasta (fator multiplicativo). */
  nudge: (dAzimuth: number, dPolar: number, zoomFactor: number) => void;
  /** Estado atual para testes/diagnóstico. */
  snapshot: () => { distance: number; azimuth: number; polar: number };
}

/**
 * Menor distância (ao longo da direção configurada) em que os 8 cantos da caixa
 * externa do spa (incluindo os encostos acima da borda) cabem no campo de visão,
 * com margem. BUG-002: a versão anterior usava a esfera envolvente × 0,8 e cortava
 * o produto em telas quadradas (celular).
 */
export function fitDistance(
  dim: { length: number; width: number; height: number },
  fovDeg: number,
  aspect: number,
  dir: [number, number, number] = [1, 1, 1],
  target: [number, number, number] = [0, dim.height / 2, 0],
  margin = 0.95,
): number {
  const d = new THREE.Vector3(...dir).normalize();
  const up = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(up, d).normalize();
  const camUp = new THREE.Vector3().crossVectors(d, right).normalize();
  const tv = Math.tan(((fovDeg * Math.PI) / 180) / 2) * margin;
  const th = tv * aspect;
  const top = dim.height + 0.08; // encostos sobre a borda
  const corners: THREE.Vector3[] = [];
  for (const x of [-dim.length / 2, dim.length / 2])
    for (const y of [0, top]) for (const z of [-dim.width / 2, dim.width / 2]) corners.push(new THREE.Vector3(x, y, z).sub(new THREE.Vector3(...target)));
  const fits = (dist: number) =>
    corners.every((c) => {
      const depth = dist - c.dot(d);
      if (depth <= 0.01) return false;
      return Math.abs(c.dot(right)) / depth <= th && Math.abs(c.dot(camUp)) / depth <= tv;
    });
  let lo = 0.5;
  let hi = 50;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid)) hi = mid;
    else lo = mid;
  }
  return hi;
}

export function CameraRig({
  config,
  dimensions,
  apiRef,
  reducedMotion,
}: {
  config: CameraConfig;
  dimensions: { length: number; width: number; height: number };
  apiRef: Ref<CameraApi>;
  reducedMotion: boolean;
}) {
  const controls = useRef<OrbitControlsImpl>(null);
  const { camera, size, invalidate } = useThree();

  const home = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);

  // Enquadramento inicial: mantém a direção configurada e ajusta a distância ao aspecto
  useEffect(() => {
    const aspect = size.width / Math.max(1, size.height);
    const target = new THREE.Vector3(...config.target);
    const dir = new THREE.Vector3(...config.position).sub(target).normalize();
    const d: [number, number, number] = [dir.x, dir.y, dir.z];
    const dist = THREE.MathUtils.clamp(fitDistance(dimensions, config.fov, aspect, d, config.target), config.minDistance, config.maxDistance);
    home.current = { pos: target.clone().add(dir.multiplyScalar(dist)), target };
  }, [config, dimensions, size.width, size.height]);

  const applyHome = () => {
    const c = controls.current;
    if (!c || !home.current) return;
    // BUG-001: zera a inércia (damping) pendente antes de reposicionar; sem isso a
    // rotação residual do último arraste continuava após o reset.
    const damping = c.enableDamping;
    c.enableDamping = false;
    c.update();
    camera.position.copy(home.current.pos);
    c.target.copy(home.current.target);
    c.update();
    c.enableDamping = damping;
    invalidate();
  };

  // posiciona a câmera na primeira montagem e quando o modelo muda
  const lastKey = useRef('');
  useEffect(() => {
    const key = JSON.stringify(config);
    if (lastKey.current !== key && home.current) {
      lastKey.current = key;
      applyHome();
    }
  });

  useImperativeHandle(apiRef, () => ({
    reset: applyHome,
    nudge: (dAz, dPol, zoom) => {
      const c = controls.current;
      if (!c) return;
      const offset = camera.position.clone().sub(c.target);
      const sph = new THREE.Spherical().setFromVector3(offset);
      sph.theta += dAz;
      sph.phi = THREE.MathUtils.clamp(sph.phi + dPol, config.minPolarAngle, config.maxPolarAngle);
      sph.radius = THREE.MathUtils.clamp(sph.radius * zoom, config.minDistance, config.maxDistance);
      camera.position.copy(c.target).add(new THREE.Vector3().setFromSpherical(sph));
      c.update();
      invalidate();
    },
    snapshot: () => {
      const c = controls.current;
      const t = c ? c.target : new THREE.Vector3();
      const sph = new THREE.Spherical().setFromVector3(camera.position.clone().sub(t));
      return { distance: sph.radius, azimuth: sph.theta, polar: sph.phi };
    },
  }));

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping={!reducedMotion}
      dampingFactor={0.08}
      enablePan={false}
      minDistance={config.minDistance}
      maxDistance={config.maxDistance}
      minPolarAngle={config.minPolarAngle}
      maxPolarAngle={config.maxPolarAngle}
      target={config.target}
      rotateSpeed={0.7}
      zoomSpeed={0.8}
    />
  );
}
