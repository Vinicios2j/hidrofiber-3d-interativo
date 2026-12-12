import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { computeJets } from '../model/details.ts';
import { buildProfile, cavitySectionAt } from '../model/profile.ts';
import type { InletSpec, SpaModelConfig } from '../model/types.ts';
import { buildBody } from '../occupants/body.ts';
import type { QualitySettings } from '../quality.ts';
import type { SpaMaterials } from '../scene/materials.ts';
import { WATER_RATE } from '../water/level.ts';
import { getWaterModel } from '../water/volume.ts';
import { createWaterMaterial, type WaterUniforms } from '../water/waterShader.ts';
import { BottomMap, createSurfaceBuffers, fillSurface } from '../water/waterSurface.ts';
import { makeCavityLookup } from './cavity.ts';
import { GRAVITY, positionAt, STREAM_RADIUS } from './inlet.ts';
import { FluidSim, RIPPLE_SLOTS } from './sim.ts';

/** Estado observável dos efeitos (diagnóstico e testes E2E via window.__spaFx). */
export const fxStats = {
  levelY: 0,
  drops: 0,
  splashes: 0,
  bubbles: 0,
  activeJets: 0,
  submergedJets: 0,
  streamsVisible: 0,
  paused: false,
  simTime: 0,
  outside: 0,
};

const STREAM_SEG = 40;
const STREAM_RAD = 10;
const UP = new THREE.Vector3(0, 1, 0);

/** Peça cromada da bica demonstrativa, fixada na parede. */
function Spout({ inlet, material }: { inlet: InletSpec; material: THREE.Material }) {
  const { position, quaternion, length } = useMemo(() => {
    const o = new THREE.Vector3(...inlet.origin);
    const wall = o.clone().add(new THREE.Vector3(...inlet.wallNormal).multiplyScalar(0.034));
    const dir = new THREE.Vector3(...inlet.velocity).normalize();
    const len = wall.distanceTo(o) + 0.004;
    const mid = wall.clone().add(dir.clone().multiplyScalar(len / 2));
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    return { position: mid, quaternion: q, length: len };
  }, [inlet]);
  const plate = useMemo(() => {
    const n = new THREE.Vector3(...inlet.wallNormal);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
    const p = new THREE.Vector3(...inlet.origin).add(n.clone().multiplyScalar(0.03));
    return { p, q };
  }, [inlet]);
  return (
    <group name={`Inlet-${inlet.id}`}>
      <mesh position={position} quaternion={quaternion} material={material} castShadow>
        <cylinderGeometry args={[0.014, 0.017, length, 20]} />
      </mesh>
      <mesh position={plate.p} quaternion={plate.q} material={material}>
        <cylinderGeometry args={[0.036, 0.036, 0.008, 28]} />
      </mesh>
    </group>
  );
}

/**
 * Água completa: nível exibido (suavizado), superfície com shader, filetes de enchimento,
 * respingos, bolhas da hidromassagem, ondas de deslocamento e uniforms das cáusticas.
 */
export function WaterSystem({
  config,
  pct,
  inflow,
  massage,
  occupants,
  quality,
  reducedMotion,
  uniforms,
  materials,
}: {
  config: SpaModelConfig;
  pct: number;
  inflow: boolean;
  massage: boolean;
  occupants: number;
  quality: QualitySettings;
  reducedMotion: boolean;
  uniforms: WaterUniforms;
  materials: SpaMaterials;
}) {
  const profile = useMemo(() => buildProfile(config.dimensions, config.shell), [config]);
  const look = useMemo(() => makeCavityLookup(profile), [profile]);
  const bottom = useMemo(() => new BottomMap(look, profile.A, profile.B), [look, profile]);
  const jets = useMemo(() => computeJets(config, profile).map((j) => ({ position: j.position, normal: j.normal })), [config, profile]);
  const waterModel = useMemo(() => getWaterModel(config), [config]);
  const capacity = useMemo(
    () => (reducedMotion ? { drops: 0, splashes: 0, bubbles: 0 } : { drops: quality.streamDrops, splashes: quality.splashes, bubbles: quality.bubbles }),
    [quality, reducedMotion],
  );
  const sim = useMemo(() => new FluidSim({ inlets: config.inlets, jets, look, capacity, seed: 7 }), [config, jets, look, capacity]);
  const targetY = pct > 0 ? waterModel.pctToY(pct) : look.floor;
  const display = useRef(targetY);

  // ---- superfície (buffers fixos) -------------------------------------------------
  const surfaceBuf = useMemo(() => createSurfaceBuffers(), []);
  const surfaceGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(surfaceBuf.positions, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aEdge', new THREE.BufferAttribute(surfaceBuf.edge, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aDepth', new THREE.BufferAttribute(surfaceBuf.depth, 1).setUsage(THREE.DynamicDrawUsage));
    const normals = new Float32Array(surfaceBuf.vertexCount * 3);
    for (let i = 0; i < surfaceBuf.vertexCount; i++) normals[i * 3 + 1] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    g.setIndex(new THREE.BufferAttribute(surfaceBuf.indices, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), Math.hypot(profile.A, profile.B, 0.5));
    return g;
  }, [surfaceBuf, profile]);
  const waterMat = useMemo(
    () => createWaterMaterial(uniforms, { refraction: quality.refraction, color: config.materials.waterColor, opacity: config.materials.waterOpacity }),
    [uniforms, quality.refraction, config.materials.waterColor, config.materials.waterOpacity],
  );
  const surfaceMesh = useRef<THREE.Mesh>(null);
  const filledY = useRef(Number.NaN);

  // ---- render target separado da refração (sem MSAA, resolução adaptada ao DPR) -------
  const { gl, scene, camera } = useThree();
  const refractionRT = useMemo(() => {
    if (!quality.refraction) return null;
    const rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: 0, depthBuffer: true });
    rt.depthTexture = new THREE.DepthTexture(2, 2);
    rt.texture.minFilter = THREE.LinearFilter;
    rt.texture.generateMipmaps = false;
    return rt;
  }, [quality.refraction]);
  useEffect(() => {
    uniforms.uRefraction.value = refractionRT?.texture ?? null;
    uniforms.uRefractionDepth.value = refractionRT?.depthTexture ?? null;
    return () => {
      refractionRT?.depthTexture?.dispose();
      refractionRT?.dispose();
    };
  }, [refractionRT, uniforms]);
  const drawSize = useMemo(() => new THREE.Vector2(), []);

  // ---- filetes ------------------------------------------------------------------------
  const streamGeos = useMemo(
    () =>
      config.inlets.map(() => {
        const g = new THREE.BufferGeometry();
        const nv = (STREAM_SEG + 1) * (STREAM_RAD + 1);
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nv * 3), 3).setUsage(THREE.DynamicDrawUsage));
        g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nv * 3), 3).setUsage(THREE.DynamicDrawUsage));
        const idx: number[] = [];
        for (let s = 0; s < STREAM_SEG; s++)
          for (let r = 0; r < STREAM_RAD; r++) {
            const a = s * (STREAM_RAD + 1) + r;
            const b = a + STREAM_RAD + 1;
            idx.push(a, b, a + 1, b, b + 1, a + 1);
          }
        g.setIndex(idx);
        g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), 2);
        return g;
      }),
    [config.inlets],
  );
  const streamMat = useMemo(() => {
    // filete fino: transparente com reflexo forte (sem transmissão, ver BUG-005)
    return new THREE.MeshPhysicalMaterial({
      name: 'WaterStream',
      color: '#d9f4f7',
      roughness: 0.03,
      ior: 1.333,
      envMapIntensity: 2,
      specularIntensity: 1,
      clearcoat: 1,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
    });
  }, []);
  const streamMeshes = useRef<(THREE.Mesh | null)[]>([]);
  const hideList = useMemo<(THREE.Object3D | null)[]>(() => [], []);
  const hideVis = useMemo<boolean[]>(() => [], []);

  // ---- partículas instanciadas ---------------------------------------------------------
  const dropGeo = useMemo(() => new THREE.IcosahedronGeometry(1, 1), []);
  const dropMat = useMemo(
    () => new THREE.MeshStandardMaterial({ name: 'Splash', color: '#eefcff', roughness: 0.04, metalness: 0, transparent: true, opacity: 0.8, envMapIntensity: 2.2, depthWrite: false }),
    [],
  );
  const bubbleMat = useMemo(
    () => new THREE.MeshStandardMaterial({ name: 'Bubble', color: '#f7ffff', emissive: '#bfe9ee', emissiveIntensity: 0.25, roughness: 0.08, metalness: 0, envMapIntensity: 2.4 }),
    [],
  );
  const dropCap = capacity.drops + capacity.splashes;
  const dropMesh = useMemo(() => {
    const m = new THREE.InstancedMesh(dropGeo, dropMat, Math.max(1, dropCap));
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    m.count = 0;
    m.renderOrder = 3;
    m.name = 'Splashes';
    return m;
  }, [dropGeo, dropMat, dropCap]);
  const bubbleMesh = useMemo(() => {
    const m = new THREE.InstancedMesh(dropGeo, bubbleMat, Math.max(1, capacity.bubbles));
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.frustumCulled = false;
    m.count = 0;
    m.name = 'Bubbles';
    return m;
  }, [dropGeo, bubbleMat, capacity.bubbles]);

  // liberação de recursos ao desmontar / trocar de qualidade
  useEffect(() => () => surfaceGeo.dispose(), [surfaceGeo]);
  useEffect(() => () => waterMat.dispose(), [waterMat]);
  useEffect(() => () => streamGeos.forEach((g) => g.dispose()), [streamGeos]);
  useEffect(() => () => streamMat.dispose(), [streamMat]);
  useEffect(() => () => dropGeo.dispose(), [dropGeo]);
  useEffect(() => () => dropMat.dispose(), [dropMat]);
  useEffect(() => () => bubbleMat.dispose(), [bubbleMat]);
  useEffect(() => () => dropMesh.dispose(), [dropMesh]);
  useEffect(() => () => bubbleMesh.dispose(), [bubbleMesh]);

  // ocupantes: corpos para colisão das partículas + onda de deslocamento local
  const prevOcc = useRef(occupants);
  useEffect(() => {
    const ids = config.seatFillOrder.slice(0, occupants);
    sim.setBodies(ids.map((id) => buildBody(config.seats.find((s) => s.id === id)!)));
    const prev = prevOcc.current;
    prevOcc.current = occupants;
    if (prev === occupants || reducedMotion) return;
    const lo = Math.min(prev, occupants);
    const hi = Math.max(prev, occupants);
    for (const id of config.seatFillOrder.slice(lo, hi)) {
      const seat = config.seats.find((s) => s.id === id)!;
      if (display.current > seat.hip[1] - 0.25) sim.disturb(seat.hip[0] * 0.92, seat.hip[2] * 0.92, 0.011);
    }
  }, [occupants, config, sim, reducedMotion]);

  // aba oculta: pausa a simulação
  const hidden = useRef(typeof document !== 'undefined' && document.hidden);
  useEffect(() => {
    const on = () => {
      hidden.current = document.hidden;
      fxStats.paused = document.hidden;
    };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);

  const fillSpeed = ((waterModel.maxY - waterModel.minY) * WATER_RATE) / 100;
  const tmp = useMemo(() => ({ p: [0, 0, 0] as [number, number, number], tan: new THREE.Vector3(), side: new THREE.Vector3(), up: new THREE.Vector3(), c: new THREE.Vector3() }), []);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const paused = hidden.current;
    fxStats.paused = paused;
    // nível exibido: acompanha o estado; transições de deslocamento ficam suaves
    const target = pct > 0 ? waterModel.pctToY(pct) : look.floor;
    const diff = target - display.current;
    if (reducedMotion || Math.abs(diff) < 1e-5) display.current = target;
    else {
      const stepMax = Math.max(Math.abs(diff) * (1 - Math.exp(-dt * 2.5)), fillSpeed * 1.05 * dt);
      display.current += Math.sign(diff) * Math.min(Math.abs(diff), stepMax);
    }
    const y = display.current;
    const hasWater = pct > 0 || y > waterModel.minY + 1e-4;

    if (!paused && !reducedMotion) sim.advance(dt, { levelY: y, hasWater, inflow, massage });
    else if (reducedMotion) sim.advance(dt, { levelY: y, hasWater, inflow, massage: false });

    // superfície: só reescreve quando o nível mudou ≥ 0,25 mm
    const mesh = surfaceMesh.current;
    if (mesh) {
      mesh.visible = hasWater;
      if (hasWater && !(Math.abs(y - filledY.current) < 0.00025)) {
        const sec = fillSurface(surfaceBuf, profile, bottom, y);
        filledY.current = y;
        surfaceGeo.attributes.position.needsUpdate = true;
        (surfaceGeo.attributes.aEdge as THREE.BufferAttribute).needsUpdate = true;
        (surfaceGeo.attributes.aDepth as THREE.BufferAttribute).needsUpdate = true;
        if (sec) {
          const s = cavitySectionAt(profile, y)!;
          uniforms.uSection.value.set(s.a, s.b, s.r);
        }
      }
    }

    // uniforms compartilhados
    if (!reducedMotion) uniforms.uTime.value = sim.time;
    uniforms.uWaterY.value = hasWater ? y : -1;
    uniforms.uCaustic.value = quality.caustics && hasWater ? 0.55 : 0;
    const chopTarget = Math.min(1, sim.activeJetFraction * 2.2);
    uniforms.uChop.value += (chopTarget - uniforms.uChop.value) * (1 - Math.exp(-dt * 2));
    (uniforms.uRipples.value as Float32Array).set(sim.ripples.subarray(0, RIPPLE_SLOTS * 4));

    // filetes: tubo contínuo ao longo da trajetória balística, do trecho [tStart, tEnd]
    let visibleStreams = 0;
    config.inlets.forEach((inlet, k) => {
      const meshS = streamMeshes.current[k];
      if (!meshS) return;
      const st = sim.streams[k];
      const t0 = reducedMotion ? 0 : st.tStart;
      const t1 = reducedMotion ? (inflow ? st.tImpact : 0) : st.tEnd;
      if (t1 - t0 < 0.004) {
        meshS.visible = false;
        return;
      }
      meshS.visible = true;
      visibleStreams++;
      const geo = streamGeos[k];
      const pos = geo.attributes.position.array as Float32Array;
      const nor = geo.attributes.normal.array as Float32Array;
      const v0 = Math.hypot(...inlet.velocity);
      tmp.side.set(inlet.velocity[0], 0, inlet.velocity[2]).normalize().cross(UP).normalize();
      const freeHead = t1 < st.tImpact - 1e-4;
      const freeTail = t0 > 1e-4;
      for (let s = 0; s <= STREAM_SEG; s++) {
        const u = s / STREAM_SEG;
        const t = t0 + (t1 - t0) * u;
        positionAt(inlet, t, tmp.p);
        tmp.tan.set(inlet.velocity[0], inlet.velocity[1] - GRAVITY * t, inlet.velocity[2]);
        const speed = tmp.tan.length();
        tmp.tan.normalize();
        tmp.up.copy(tmp.tan).cross(tmp.side).normalize();
        // continuidade: o filete afina ao acelerar; leve ondulação ao longo do tempo
        let rad = STREAM_RADIUS * Math.sqrt(v0 / Math.max(v0, speed)) * (1 + 0.12 * Math.sin(t * 90 - sim.time * 38));
        if (freeHead) rad *= Math.min(1, (t1 - t) / 0.025 + 0.25);
        if (freeTail) rad *= Math.min(1, (t - t0) / 0.025 + 0.25);
        for (let r = 0; r <= STREAM_RAD; r++) {
          const ang = (r / STREAM_RAD) * Math.PI * 2;
          const cx = Math.cos(ang);
          const sy = Math.sin(ang);
          tmp.c.copy(tmp.side).multiplyScalar(cx).addScaledVector(tmp.up, sy);
          const o = (s * (STREAM_RAD + 1) + r) * 3;
          pos[o] = tmp.p[0] + tmp.c.x * rad;
          pos[o + 1] = tmp.p[1] + tmp.c.y * rad;
          pos[o + 2] = tmp.p[2] + tmp.c.z * rad;
          nor[o] = tmp.c.x;
          nor[o + 1] = tmp.c.y;
          nor[o + 2] = tmp.c.z;
        }
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.normal.needsUpdate = true;
    });

    // partículas → matrizes de instância (escala + translação, sem alocação)
    let n = 0;
    const dm = dropMesh.instanceMatrix.array as Float32Array;
    for (const pool of [sim.drops, sim.splashes]) {
      for (let i = 0; i < pool.capacity; i++) {
        if (pool.life[i] <= 0) continue;
        const s = pool.size[i];
        const o = n * 16;
        dm[o] = s; dm[o + 1] = 0; dm[o + 2] = 0; dm[o + 3] = 0;
        dm[o + 4] = 0; dm[o + 5] = s * 1.25; dm[o + 6] = 0; dm[o + 7] = 0;
        dm[o + 8] = 0; dm[o + 9] = 0; dm[o + 10] = s; dm[o + 11] = 0;
        dm[o + 12] = pool.px[i]; dm[o + 13] = pool.py[i]; dm[o + 14] = pool.pz[i]; dm[o + 15] = 1;
        n++;
      }
    }
    dropMesh.count = n;
    dropMesh.instanceMatrix.clearUpdateRanges();
    dropMesh.instanceMatrix.addUpdateRange(0, Math.max(16, n * 16));
    dropMesh.instanceMatrix.needsUpdate = true;
    let nb = 0;
    let outside = 0;
    const bm = bubbleMesh.instanceMatrix.array as Float32Array;
    const bp = sim.bubbles;
    for (let i = 0; i < bp.capacity; i++) {
      if (bp.life[i] <= 0) continue;
      const s = bp.size[i];
      const o = nb * 16;
      bm[o] = s; bm[o + 1] = 0; bm[o + 2] = 0; bm[o + 3] = 0;
      bm[o + 4] = 0; bm[o + 5] = s; bm[o + 6] = 0; bm[o + 7] = 0;
      bm[o + 8] = 0; bm[o + 9] = 0; bm[o + 10] = s; bm[o + 11] = 0;
      bm[o + 12] = bp.px[i]; bm[o + 13] = bp.py[i]; bm[o + 14] = bp.pz[i]; bm[o + 15] = 1;
      if (look.sdf(bp.px[i], bp.py[i], bp.pz[i]) > 0 || bp.py[i] > y + 0.001) outside++;
      nb++;
    }
    bubbleMesh.count = nb;
    bubbleMesh.instanceMatrix.clearUpdateRanges();
    bubbleMesh.instanceMatrix.addUpdateRange(0, Math.max(16, nb * 16));
    bubbleMesh.instanceMatrix.needsUpdate = true;

    // passada de refração: cena opaca sem água/filetes/respingos (sem feedback de textura)
    if (refractionRT && hasWater && mesh) {
      gl.getDrawingBufferSize(drawSize);
      uniforms.uScreen.value.copy(drawSize);
      // ~1 pixel CSS por texel: resolução cheia em DPR 1, reduzida em telas densas
      const scale = Math.min(1, 1.25 / gl.getPixelRatio());
      const w = Math.max(2, Math.floor(drawSize.x * scale));
      const h = Math.max(2, Math.floor(drawSize.y * scale));
      if (refractionRT.width !== w || refractionRT.height !== h) refractionRT.setSize(w, h);
      hideList.length = 0;
      hideList.push(mesh, dropMesh, ...streamMeshes.current);
      for (let i = 0; i < hideList.length; i++) {
        hideVis[i] = hideList[i]?.visible ?? false;
        if (hideList[i]) hideList[i]!.visible = false;
      }
      const autoShadow = gl.shadowMap.autoUpdate;
      gl.shadowMap.autoUpdate = false; // reaproveita o mapa de sombra do quadro
      const prevTarget = gl.getRenderTarget();
      gl.setRenderTarget(refractionRT);
      gl.render(scene, camera);
      gl.setRenderTarget(prevTarget);
      gl.shadowMap.autoUpdate = autoShadow;
      for (let i = 0; i < hideList.length; i++) if (hideList[i]) hideList[i]!.visible = hideVis[i];
    }

    fxStats.levelY = y;
    fxStats.drops = sim.drops.alive;
    fxStats.splashes = sim.splashes.alive;
    fxStats.bubbles = nb;
    fxStats.activeJets = sim.activeJets;
    let sub = 0;
    if (hasWater) for (const j of jets) if (j.position[1] < y - 0.03) sub++;
    fxStats.submergedJets = sub;
    fxStats.streamsVisible = visibleStreams;
    fxStats.simTime = sim.time;
    fxStats.outside = outside;
  });

  return (
    <group name="WaterSystem">
      <mesh ref={surfaceMesh} name="Water" geometry={surfaceGeo} material={waterMat} renderOrder={2} visible={false} />
      {config.inlets.map((inlet, k) => (
        <group key={inlet.id}>
          <Spout inlet={inlet} material={materials.chrome} />
          <mesh
            ref={(m) => {
              streamMeshes.current[k] = m;
            }}
            name={`Stream-${inlet.id}`}
            geometry={streamGeos[k]}
            material={streamMat}
            renderOrder={3}
            visible={false}
          />
        </group>
      ))}
      <primitive object={dropMesh} />
      <primitive object={bubbleMesh} />
    </group>
  );
}
