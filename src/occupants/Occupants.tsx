import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SpaModelConfig } from '../model/types.ts';
import { buildBody, type Capsule } from './body.ts';

/** Cores neutras de roupa de banho estilizada (sem identidade de pessoas reais). */
const SWIM_COLORS = ['#0f5a44', '#24405e', '#7a3b3f', '#3e4c5e', '#5b4a7a', '#1d6b74'];
const SKIN = '#d9cdbf';

const UP = new THREE.Vector3(0, 1, 0);

function capsuleTransform(c: Capsule) {
  const a = new THREE.Vector3(...c.a);
  const b = new THREE.Vector3(...c.b);
  const dir = b.clone().sub(a);
  const len = dir.length();
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const q = len > 1e-6 ? new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize()) : new THREE.Quaternion();
  return { mid, q, len };
}

/** Tronco visual único (elíptico) que envolve as duas cápsulas de colisão do tronco. */
function torsoTransform(l: Capsule, r: Capsule) {
  const a = new THREE.Vector3(...l.a).add(new THREE.Vector3(...r.a)).multiplyScalar(0.5);
  const b = new THREE.Vector3(...l.b).add(new THREE.Vector3(...r.b)).multiplyScalar(0.5);
  const yAxis = b.clone().sub(a);
  const len = yAxis.length();
  yAxis.normalize();
  const xAxis = new THREE.Vector3(...r.a).sub(new THREE.Vector3(...l.a));
  const halfSpread = xAxis.length() / 2;
  xAxis.normalize();
  const zAxis = new THREE.Vector3().crossVectors(xAxis, yAxis).normalize();
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis));
  const mid = a.add(b).multiplyScalar(0.5);
  return { mid, q, len, sx: (halfSpread + l.radius) / l.radius };
}

/**
 * Manequim: as peças são posicionadas e fundidas em duas malhas (pele e roupa de banho),
 * reduzindo de ~19 para 2 draw calls por ocupante.
 */
function Mannequin({
  seatIndex,
  caps,
  skin,
  swim,
  castShadow,
}: {
  seatIndex: number;
  caps: Capsule[];
  skin: THREE.Material;
  swim: THREE.Material;
  castShadow: boolean;
}) {
  // ocupantes ímpares usam maiô (tronco coberto); pares, apenas bermuda
  const torsoCovered = seatIndex % 2 === 1;
  const geos = useMemo(() => {
    const skinParts: THREE.BufferGeometry[] = [];
    const swimParts: THREE.BufferGeometry[] = [];
    const place = (geo: THREE.BufferGeometry, mid: THREE.Vector3, q: THREE.Quaternion, scale = new THREE.Vector3(1, 1, 1)) => {
      geo.applyMatrix4(new THREE.Matrix4().compose(mid, q, scale));
      return geo;
    };
    for (const c of caps) {
      if (c.part === 'torsoL' || c.part === 'torsoR') continue;
      const { mid, q, len } = capsuleTransform(c);
      const isHead = c.part === 'head';
      const geo = isHead ? new THREE.SphereGeometry(c.radius, 20, 16) : new THREE.CapsuleGeometry(c.radius, Math.max(len, 0.001), 6, 14);
      (c.part === 'pelvis' ? swimParts : skinParts).push(place(geo, mid, q, isHead ? new THREE.Vector3(0.86, 1, 0.94) : undefined));
    }
    const l = caps.find((c) => c.part === 'torsoL');
    const r = caps.find((c) => c.part === 'torsoR');
    if (l && r) {
      const t = torsoTransform(l, r);
      const geo = place(new THREE.CapsuleGeometry(l.radius, t.len, 8, 20), t.mid, t.q, new THREE.Vector3(t.sx, 1, 0.98));
      (torsoCovered ? swimParts : skinParts).push(geo);
    }
    // bermuda cobrindo o terço superior das coxas
    for (const c of caps.filter((k) => k.part === 'thighL' || k.part === 'thighR')) {
      const b: [number, number, number] = [c.a[0] + (c.b[0] - c.a[0]) * 0.38, c.a[1] + (c.b[1] - c.a[1]) * 0.38, c.a[2] + (c.b[2] - c.a[2]) * 0.38];
      const { mid, q, len } = capsuleTransform({ ...c, b });
      swimParts.push(place(new THREE.CapsuleGeometry(c.radius + 0.006, len, 4, 14), mid, q));
    }
    const merge = (list: THREE.BufferGeometry[]) => {
      const m = mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)));
      list.forEach((g) => g.dispose());
      return m;
    };
    return { skin: merge(skinParts), swim: merge(swimParts) };
  }, [caps, torsoCovered]);
  useEffect(
    () => () => {
      geos.skin.dispose();
      geos.swim.dispose();
    },
    [geos],
  );
  return (
    <group name={`Occupant_${seatIndex}`}>
      <mesh geometry={geos.skin} material={skin} castShadow={castShadow} />
      <mesh geometry={geos.swim} material={swim} castShadow={castShadow} />
    </group>
  );
}

export function Occupants({ config, count, castShadow = true }: { config: SpaModelConfig; count: number; castShadow?: boolean }) {
  const skin = useMemo(() => new THREE.MeshStandardMaterial({ name: 'MannequinSkin', color: SKIN, roughness: 0.62, metalness: 0 }), []);
  const swims = useMemo(
    () => SWIM_COLORS.map((c, i) => new THREE.MeshStandardMaterial({ name: `Swimwear_${i}`, color: c, roughness: 0.55 })),
    [],
  );
  useEffect(
    () => () => {
      skin.dispose();
      swims.forEach((m) => m.dispose());
    },
    [skin, swims],
  );
  const seats = useMemo(
    () =>
      config.seatFillOrder.map((id) => {
        const seat = config.seats.find((s) => s.id === id);
        if (!seat) throw new Error(`Assento ${id} ausente na configuração`);
        return { seat, caps: buildBody(seat) };
      }),
    [config],
  );
  return (
    <group name="Occupants">
      {seats.slice(0, count).map(({ seat, caps }, i) => (
        <Mannequin key={seat.id} seatIndex={i} caps={caps} skin={skin} swim={swims[i % swims.length]} castShadow={castShadow} />
      ))}
    </group>
  );
}
