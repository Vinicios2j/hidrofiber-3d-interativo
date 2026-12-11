import { AdaptiveDpr, PerformanceMonitor, useProgress } from '@react-three/drei';
import { Canvas } from '@react-three/fiber';
import { Suspense, useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { CameraApi } from '../camera/CameraRig.tsx';
import type { SpaModelConfig } from '../model/types.ts';
import { SceneErrorBoundary } from '../scene/SpaModel.tsx';
import { SpaScene } from '../scene/SpaScene.tsx';
import { fxStats } from '../effects/WaterSystem.tsx';
import { resolveQuality, type QualityLevel, type QualityPreference } from '../quality.ts';
import type { WaterStatus } from '../state/spaState.ts';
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

/** Nome do renderizador WebGL (para diagnóstico e detecção de renderização por software). */
function rendererName(ctx: WebGLRenderingContext | WebGL2RenderingContext): string {
  try {
    const ext = ctx.getExtension('WEBGL_debug_renderer_info');
    return String(ext ? ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ctx.getParameter(ctx.RENDERER));
  } catch {
    return 'desconhecido';
  }
}

export function isSoftwareRenderer(name: string): boolean {
  return /swiftshader|llvmpipe|softpipe|software|basic render driver/i.test(name);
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
  waterStatus,
  inflow,
  massage,
  occupants,
  overflowLimited,
  qualityPref,
  onQualityResolved,
  onReady,
}: {
  config: SpaModelConfig;
  waterPct: number;
  waterStatus: WaterStatus;
  inflow: boolean;
  massage: boolean;
  occupants: number;
  overflowLimited: boolean;
  qualityPref: QualityPreference;
  onQualityResolved?: (q: QualityLevel) => void;
  onReady?: () => void;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const camera = useRef<CameraApi>(null);
  const [webgl] = useState(hasWebGL);
  const [fullscreen, setFullscreen] = useState(false);
  const [source, setSource] = useState<'glb' | 'procedural' | null>(null);
  const reducedMotion = useReducedMotion();
  const lowPower = useLowPowerDevice();
  // "auto": econômico em aparelho fraco ou quando o monitor de desempenho detecta queda
  const [declined, setDeclined] = useState(false);
  // renderização por software (SwiftShader/llvmpipe): o Auto escolhe Econômico desde o início
  const [software, setSoftware] = useState(false);
  const quality = resolveQuality(qualityPref, lowPower || software, declined);
  useEffect(() => onQualityResolved?.(quality.level), [quality.level, onQualityResolved]);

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
    (window as unknown as { __spaFx?: () => typeof fxStats }).__spaFx = () => ({ ...fxStats });
  }, []);

  const cssFullscreen = fullscreen && !document.fullscreenElement;

  return (
    <div
      ref={wrap}
      className={`viewer${cssFullscreen ? ' viewer--pseudo-fullscreen' : ''}${fullscreen ? ' is-fullscreen' : ''}`}
      data-model-source={source ?? 'loading'}
      data-water={Math.round(waterPct)}
      data-occupants={occupants}
      data-massage={massage ? 'on' : 'off'}
      data-quality={quality.level}
      data-water-status={waterStatus}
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
              dpr={[1, quality.dprMax]}
              camera={{ position: config.camera.position, fov: config.camera.fov, near: 0.05, far: 60 }}
              gl={{ antialias: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' }}
              frameloop="always"
              onCreated={({ gl, scene }) => {
                if (import.meta.env.DEV) (window as unknown as { __spaDebug?: unknown }).__spaDebug = { gl, scene };
                const renderer = rendererName(gl.getContext());
                if (isSoftwareRenderer(renderer)) setSoftware(true);
                // diagnóstico de recursos da GPU (somente leitura; usado nos testes de limpeza)
                (window as unknown as { __spaStats?: unknown }).__spaStats = () => ({
                  geometries: gl.info.memory.geometries,
                  textures: gl.info.memory.textures,
                  programs: gl.info.programs?.length ?? 0,
                  calls: gl.info.render.calls,
                  dpr: gl.getPixelRatio(),
                  renderer,
                  software: isSoftwareRenderer(renderer),
                });
              }}
            >
              <PerformanceMonitor onDecline={() => setDeclined(true)} />
              <AdaptiveDpr pixelated={false} />
              <Suspense fallback={null}>
                <SpaScene
                  config={config}
                  waterPct={waterPct}
                  inflow={inflow}
                  massage={massage}
                  occupants={occupants}
                  cameraApi={camera}
                  reducedMotion={reducedMotion}
                  quality={quality}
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
      <div className="viewer-status" aria-hidden="true">
        <span className={`status-chip status-chip--${waterStatus.toLowerCase()}`}>
          {waterStatus} · {Math.round(waterPct)}%
        </span>
        <span className={`status-chip${massage ? ' status-chip--on' : ''}`}>Hidromassagem {massage ? 'ligada' : 'desligada'}</span>
        {overflowLimited && <span className="status-chip status-chip--warn">Nível limitado ao máximo</span>}
      </div>
      {source === 'procedural' && <p className="viewer-note">Modelo carregado em modo alternativo (malha procedural).</p>}
    </div>
  );
}
