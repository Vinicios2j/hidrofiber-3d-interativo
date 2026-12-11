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

/** Distância que enquadra a caixa (comprimento × largura × altura) no campo de visão. */
export function fitDistance(dim: { length: number; width: number; height: number }, fovDeg: number, aspect: number): number {
  const radius = 0.5 * Math.hypot(dim.length, dim.width, dim.height);
  const vFov = (fovDeg * Math.PI) / 180;
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
  const fov = Math.min(vFov, hFov);
  return (radius / Math.sin(fov / 2)) * 0.8;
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
    const dist = THREE.MathUtils.clamp(fitDistance(dimensions, config.fov, aspect), config.minDistance, config.maxDistance);
    home.current = { pos: target.clone().add(dir.multiplyScalar(dist)), target };
  }, [config, dimensions, size.width, size.height]);

  const applyHome = () => {
    const c = controls.current;
    if (!c || !home.current) return;
    camera.position.copy(home.current.pos);
    c.target.copy(home.current.target);
    c.update();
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
