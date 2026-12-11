import { ContactShadows, Environment, Lightformer } from '@react-three/drei';
import { memo, useEffect, useMemo, useRef, useState, type Ref } from 'react';
import type * as THREE from 'three';
import { CameraRig, type CameraApi } from '../camera/CameraRig.tsx';
import type { SpaModelConfig } from '../model/types.ts';
import { Occupants } from '../occupants/Occupants.tsx';
import { WaterSystem } from '../effects/WaterSystem.tsx';
import type { QualitySettings } from '../quality.ts';
import { addCaustics, createWaterUniforms } from '../water/waterShader.ts';
import { createSpaMaterials } from './materials.ts';
import { SpaModel } from './SpaModel.tsx';

/**
 * Iluminação de ambiente e sombra de contato memoizadas: a cena re-renderiza a cada quadro
 * durante o enchimento, e o ContactShadows do drei recria render targets e geometria quando
 * recebe um array `scale` novo (BUG-004: vazamento de GPU). Props primitivas e memo evitam isso.
 */
const StudioEnvironment = memo(function StudioEnvironment({ resolution }: { resolution: number }) {
  return (
    <Environment resolution={resolution} frames={1}>
      <color attach="background" args={['#565d60']} />
      <Lightformer form="rect" intensity={2.2} position={[0, 5, 0]} rotation-x={Math.PI / 2} scale={[8, 4, 1]} />
      <Lightformer form="rect" intensity={1.4} position={[-5, 2, 1]} rotation-y={Math.PI / 2} scale={[6, 2, 1]} />
      <Lightformer form="rect" intensity={1.1} position={[5, 2, -1]} rotation-y={-Math.PI / 2} scale={[6, 2, 1]} />
      <Lightformer form="rect" intensity={0.8} position={[0, 2, 6]} scale={[8, 1.5, 1]} />
      <Lightformer form="ring" color="#dff5ea" intensity={0.6} position={[0, 3, -6]} scale={3} />
    </Environment>
  );
});

const StableContactShadows = memo(function StableContactShadows({ sx, sz, resolution }: { sx: number; sz: number; resolution: number }) {
  const scale = useMemo<[number, number]>(() => [sx, sz], [sx, sz]);
  return <ContactShadows position={[0, 0.001, 0]} scale={scale} resolution={resolution} opacity={0.42} blur={2.6} far={1.2} color="#1c2b26" frames={1} />;
});

/** Cena de estúdio: fundo branco, luz suave, reflexos por Lightformers locais (sem HDR externo). */
export function SpaScene({
  config,
  waterPct,
  inflow,
  massage,
  occupants,
  cameraApi,
  reducedMotion,
  quality,
  onModelSource,
}: {
  config: SpaModelConfig;
  waterPct: number;
  inflow: boolean;
  massage: boolean;
  occupants: number;
  cameraApi: Ref<CameraApi>;
  reducedMotion: boolean;
  quality: QualitySettings;
  onModelSource?: (s: 'glb' | 'procedural') => void;
}) {
  const uniforms = useMemo(() => createWaterUniforms(), []);
  const materials = useMemo(() => {
    const m = createSpaMaterials(config.materials);
    addCaustics(m.acrylic, uniforms);
    return m;
  }, [config.materials, uniforms]);
  useEffect(() => () => Object.values(materials).forEach((m) => m.dispose()), [materials]);
  const { length, width } = config.dimensions;
  // a sombra de contato é desenhada uma vez; refaz quando o casco termina de carregar
  const [shadowKey, setShadowKey] = useState('init');
  // troca de perfil: descarta o mapa de sombra antigo antes de mudar a resolução
  const keyLight = useRef<THREE.DirectionalLight>(null);
  useEffect(() => {
    const l = keyLight.current;
    if (!l) return;
    if (l.shadow.mapSize.x !== quality.shadowMapSize) {
      l.shadow.map?.dispose();
      l.shadow.map = null;
      l.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
    }
  }, [quality.shadowMapSize]);

  return (
    <>
      <color attach="background" args={['#ffffff']} />
      <hemisphereLight args={['#ffffff', '#cfd9d6', 0.22]} />
      <directionalLight
        ref={keyLight}
        position={[-2.7, 3.1, 1.4]}
        intensity={2.7}
        castShadow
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
      <StudioEnvironment resolution={quality.envResolution} />

      <group name="SpaRoot">
        <SpaModel
          config={config}
          materials={materials}
          onSource={(src) => {
            setShadowKey(`${config.id}-${src}`);
            onModelSource?.(src);
          }}
        />
        <WaterSystem
          config={config}
          pct={waterPct}
          inflow={inflow}
          massage={massage}
          occupants={occupants}
          quality={quality}
          reducedMotion={reducedMotion}
          uniforms={uniforms}
          materials={materials}
        />
        <Occupants config={config} count={occupants} castShadow={quality.occupantShadows} />
      </group>

      <StableContactShadows key={shadowKey} sx={length * 1.9} sz={width * 2.2} resolution={quality.contactShadowRes} />
      <CameraRig config={config.camera} dimensions={config.dimensions} apiRef={cameraApi} reducedMotion={reducedMotion} />
    </>
  );
}
