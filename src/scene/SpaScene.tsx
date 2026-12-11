import { ContactShadows, Environment, Lightformer } from '@react-three/drei';
import { useEffect, useMemo, useState, type Ref } from 'react';
import { CameraRig, type CameraApi } from '../camera/CameraRig.tsx';
import type { SpaModelConfig } from '../model/types.ts';
import { Occupants } from '../occupants/Occupants.tsx';
import { Water } from '../water/Water.tsx';
import { createSpaMaterials } from './materials.ts';
import { SpaModel } from './SpaModel.tsx';

export interface SceneQuality {
  shadowMapSize: number;
  contactShadowRes: number;
  envResolution: number;
}

/** Cena de estúdio: fundo branco, luz suave, reflexos por Lightformers locais (sem HDR externo). */
export function SpaScene({
  config,
  waterPct,
  occupants,
  cameraApi,
  reducedMotion,
  quality,
  onModelSource,
}: {
  config: SpaModelConfig;
  waterPct: number;
  occupants: number;
  cameraApi: Ref<CameraApi>;
  reducedMotion: boolean;
  quality: SceneQuality;
  onModelSource?: (s: 'glb' | 'procedural') => void;
}) {
  const materials = useMemo(() => createSpaMaterials(config.materials), [config.materials]);
  useEffect(() => () => Object.values(materials).forEach((m) => m.dispose()), [materials]);
  const { length, width } = config.dimensions;
  // a sombra de contato é desenhada uma vez; refaz quando o casco termina de carregar
  const [shadowKey, setShadowKey] = useState('init');

  return (
    <>
      <color attach="background" args={['#ffffff']} />
      <hemisphereLight args={['#ffffff', '#cfd9d6', 0.22]} />
      <directionalLight
        position={[-2.7, 3.1, 1.4]}
        intensity={2.7}
        castShadow
        shadow-mapSize={[quality.shadowMapSize, quality.shadowMapSize]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
        shadow-camera-left={-2.2}
        shadow-camera-right={2.2}
        shadow-camera-top={2.2}
        shadow-camera-bottom={-2.2}
        shadow-camera-near={0.5}
        shadow-camera-far={12}
        shadow-radius={4}
      />
      <directionalLight position={[3.5, 2.2, -1.5]} intensity={0.5} />
      <Environment resolution={quality.envResolution} frames={1}>
        <color attach="background" args={['#565d60']} />
        <Lightformer form="rect" intensity={2.2} position={[0, 5, 0]} rotation-x={Math.PI / 2} scale={[8, 4, 1]} />
        <Lightformer form="rect" intensity={1.4} position={[-5, 2, 1]} rotation-y={Math.PI / 2} scale={[6, 2, 1]} />
        <Lightformer form="rect" intensity={1.1} position={[5, 2, -1]} rotation-y={-Math.PI / 2} scale={[6, 2, 1]} />
        <Lightformer form="rect" intensity={0.8} position={[0, 2, 6]} scale={[8, 1.5, 1]} />
        <Lightformer form="ring" color="#dff5ea" intensity={0.6} position={[0, 3, -6]} scale={3} />
      </Environment>

      <group name="SpaRoot">
        <SpaModel
          config={config}
          materials={materials}
          onSource={(src) => {
            setShadowKey(`${config.id}-${src}`);
            onModelSource?.(src);
          }}
        />
        <Water config={config} pct={waterPct} materials={materials} animate={!reducedMotion} />
        <Occupants config={config} count={occupants} />
      </group>

      <ContactShadows
        key={shadowKey}
        position={[0, 0.001, 0]}
        scale={[length * 1.9, width * 2.2]}
        resolution={quality.contactShadowRes}
        opacity={0.42}
        blur={2.6}
        far={1.2}
        color="#1c2b26"
        frames={1}
      />
      <CameraRig config={config.camera} dimensions={config.dimensions} apiRef={cameraApi} reducedMotion={reducedMotion} />
    </>
  );
}
