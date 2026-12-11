import { useGLTF } from '@react-three/drei';
import { Component, useEffect, useMemo, type ReactNode } from 'react';
import * as THREE from 'three';
import { buildProfile } from '../model/profile.ts';
import { buildSweptMesh } from '../model/shell.ts';
import type { SpaModelConfig } from '../model/types.ts';
import type { SpaMaterials } from './materials.ts';

export function assetUrl(path: string): string {
  return `${import.meta.env.BASE_URL}${path}`;
}

/** Casco gerado em tempo de execução (fallback quando o GLB não carrega). */
export function ProceduralShell({ config, materials }: { config: SpaModelConfig; materials: SpaMaterials }) {
  const geometry = useMemo(() => {
    const mesh = buildSweptMesh(buildProfile(config.dimensions, config.shell));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
    g.setAttribute('color', new THREE.BufferAttribute(mesh.colors, 3));
    g.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
    g.computeVertexNormals();
    return g;
  }, [config]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <mesh name="Shell" geometry={geometry} material={materials.acrylic} castShadow receiveShadow />;
}

/** Casco exportado pelo Blender (GLB local), com materiais substituídos pelos PBR da cena. */
function GlbShell({ url, materials, onLoaded }: { url: string; materials: SpaMaterials; onLoaded?: () => void }) {
  const gltf = useGLTF(url, false, false);
  const scene = useMemo(() => {
    const root = gltf.scene.clone(true);
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const mapped = list.map((mat) => {
        switch (mat.name) {
          case 'Acrylic':
            return materials.acrylic;
          case 'Headrest':
            return materials.headrest;
          case 'Chrome':
            return materials.chrome;
          case 'JetNozzle':
            return materials.nozzle;
          default:
            return mat;
        }
      });
      mesh.material = Array.isArray(mesh.material) ? mapped : mapped[0];
      if (mesh.material === materials.acrylic && !mesh.geometry.getAttribute('color')) {
        const count = mesh.geometry.getAttribute('position').count;
        mesh.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3).fill(1), 3));
      }
      mesh.castShadow = mesh.name.startsWith('Shell') || mesh.name.startsWith('Headrest');
      mesh.receiveShadow = true;
    });
    return root;
  }, [gltf, materials]);
  useEffect(() => {
    onLoaded?.();
  }, [scene, onLoaded]);
  return <primitive object={scene} />;
}

interface BoundaryProps {
  fallback: ReactNode;
  onError?: (e: Error) => void;
  children: ReactNode;
}

export class SceneErrorBoundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error) {
    this.props.onError?.(error);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function SpaModel({
  config,
  materials,
  onSource,
}: {
  config: SpaModelConfig;
  materials: SpaMaterials;
  onSource?: (source: 'glb' | 'procedural') => void;
}) {
  const fallback = <ProceduralShell config={config} materials={materials} />;
  if (!config.glbPath) return fallback;
  return (
    <SceneErrorBoundary
      fallback={fallback}
      onError={(e) => {
        console.warn('[spa] GLB indisponível, usando malha procedural:', e.message);
        onSource?.('procedural');
      }}
    >
      <GlbShell url={assetUrl(config.glbPath)} materials={materials} onLoaded={() => onSource?.('glb')} />
    </SceneErrorBoundary>
  );
}
