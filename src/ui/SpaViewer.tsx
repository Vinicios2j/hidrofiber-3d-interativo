import { AdaptiveDpr, PerformanceMonitor, useProgress } from '@react-three/drei';
import { Canvas } from '@react-three/fiber';
import { Suspense, useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { CameraApi } from '../camera/CameraRig.tsx';
import type { SpaModelConfig } from '../model/types.ts';
import { SceneErrorBoundary } from '../scene/SpaModel.tsx';
import { SpaScene } from '../scene/SpaScene.tsx';
import { hasWebGL, useLowPowerDevice, useReducedMotion } from '../utils/env.ts';
import { IconExpand, IconReset, IconShrink } from './icons.tsx';

function Loader() {
  const { active, progress } = useProgress();
  if (!active) return null;
  return (
    <div className="viewer-loading" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      Carregando modelo 3D… {Math.round(progress)}%
    </div>
  );
}

function SceneFailure() {
  return (
    <div className="viewer-fallback" role="alert">
      <strong>Não foi possível exibir a cena 3D.</strong>
      <p>Atualize a página ou use um navegador com WebGL habilitado.</p>
    </div>
  );
}

export function SpaViewer({
  config,
  waterPct,
  occupants,
  onReady,
}: {
  config: SpaModelConfig;
  waterPct: number;
  occupants: number;
  onReady?: () => void;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const camera = useRef<CameraApi>(null);
  const [webgl] = useState(hasWebGL);
  const [fullscreen, setFullscreen] = useState(false);
  const [source, setSource] = useState<'glb' | 'procedural' | null>(null);
  const reducedMotion = useReducedMotion();
  const lowPower = useLowPowerDevice();
  const [dprMax, setDprMax] = useState(lowPower ? 1.5 : 2);

  useEffect(() => {
    const on = () => setFullscreen(document.fullscreenElement === wrap.current);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);

  // ESC fecha o modo tela cheia simulado (navegadores sem Fullscreen API, ex.: iPhone)
  useEffect(() => {
    if (!fullscreen || document.fullscreenElement) return;
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && setFullscreen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreen]);

  const toggleFullscreen = useCallback(async () => {
    const el = wrap.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (el.requestFullscreen) await el.requestFullscreen();
      else setFullscreen((f) => !f);
    } catch {
      setFullscreen((f) => !f); // fallback CSS
    }
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const api = camera.current;
    if (!api) return;
    const step = 0.12;
    const map: Record<string, () => void> = {
      ArrowLeft: () => api.nudge(-step, 0, 1),
      ArrowRight: () => api.nudge(step, 0, 1),
      ArrowUp: () => api.nudge(0, -step, 1),
      ArrowDown: () => api.nudge(0, step, 1),
      '+': () => api.nudge(0, 0, 0.9),
      '=': () => api.nudge(0, 0, 0.9),
      '-': () => api.nudge(0, 0, 1.1),
      r: () => api.reset(),
      R: () => api.reset(),
      f: () => void toggleFullscreen(),
      F: () => void toggleFullscreen(),
    };
    const fn = map[e.key];
    if (fn) {
      e.preventDefault();
      fn();
    }
  };

  useEffect(() => {
    if (source) onReady?.();
  }, [source, onReady]);

  // expõe a API da câmera para testes automatizados (somente leitura/diagnóstico)
  useEffect(() => {
    (window as unknown as { __spaCamera?: () => CameraApi | null }).__spaCamera = () => camera.current;
  }, []);

  const cssFullscreen = fullscreen && !document.fullscreenElement;

  return (
    <div
      ref={wrap}
      className={`viewer${cssFullscreen ? ' viewer--pseudo-fullscreen' : ''}${fullscreen ? ' is-fullscreen' : ''}`}
      data-model-source={source ?? 'loading'}
      data-water={Math.round(waterPct)}
      data-occupants={occupants}
    >
      <div
        className="viewer-canvas"
        tabIndex={0}
        role="application"
        aria-roledescription="Visualizador 3D"
        aria-label={`Visualizador 3D do ${config.name}. Arraste ou use as setas para girar, + e − para zoom, R para recentralizar, F para tela cheia.`}
        onKeyDown={onKeyDown}
      >
        {webgl ? (
          <SceneErrorBoundary fallback={<SceneFailure />} onError={(e) => console.error('[spa] falha na cena 3D:', e)}>
            <Canvas
              shadows="percentage"
              dpr={[1, dprMax]}
              camera={{ position: config.camera.position, fov: config.camera.fov, near: 0.05, far: 60 }}
              gl={{ antialias: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' }}
              frameloop="always"
              onCreated={({ gl, scene }) => {
                if (import.meta.env.DEV) (window as unknown as { __spaDebug?: unknown }).__spaDebug = { gl, scene };
              }}
            >
              <PerformanceMonitor onDecline={() => setDprMax(1)} onIncline={() => setDprMax(lowPower ? 1.5 : 2)} />
              <AdaptiveDpr pixelated={false} />
              <Suspense fallback={null}>
                <SpaScene
                  config={config}
                  waterPct={waterPct}
                  occupants={occupants}
                  cameraApi={camera}
                  reducedMotion={reducedMotion}
                  quality={
                    lowPower
                      ? { shadowMapSize: 1024, contactShadowRes: 256, envResolution: 128 }
                      : { shadowMapSize: 2048, contactShadowRes: 512, envResolution: 256 }
                  }
                  onModelSource={setSource}
                />
              </Suspense>
            </Canvas>
          </SceneErrorBoundary>
        ) : (
          <div className="viewer-fallback" role="alert">
            <strong>Seu navegador não oferece WebGL.</strong>
            <p>O configurador 3D precisa de WebGL. Tente um navegador atualizado (Chrome, Edge, Firefox ou Safari).</p>
          </div>
        )}
        {webgl && <Loader />}
      </div>

      <div className="viewer-tools" role="toolbar" aria-label="Câmera">
        <button type="button" className="icon-btn" onClick={() => camera.current?.reset()} aria-label="Recentralizar câmera" title="Recentralizar (R)">
          <IconReset />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={() => void toggleFullscreen()}
          aria-label={fullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
          aria-pressed={fullscreen}
          title="Tela cheia (F)"
        >
          {fullscreen ? <IconShrink /> : <IconExpand />}
        </button>
      </div>
      {source === 'procedural' && <p className="viewer-note">Modelo carregado em modo alternativo (malha procedural).</p>}
    </div>
  );
}
