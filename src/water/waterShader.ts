import * as THREE from 'three';
import { RIPPLE_SLOTS } from '../effects/sim.ts';

/**
 * Uniforms compartilhados entre a superfície da água, o filete e as cáusticas do casco.
 * Atualizados uma vez por quadro pelo WaterSystem (efeito ilustrativo, não óptica exata).
 */
export interface WaterUniforms {
  uTime: { value: number };
  /** Altura da superfície exibida (m). */
  uWaterY: { value: number };
  /** Seção interna da cavidade na altura da água: (meia-largura X, meia-largura Z, raio). */
  uSection: { value: THREE.Vector3 };
  /** Intensidade das cáusticas (0 desliga). */
  uCaustic: { value: number };
  /** Turbulência da hidromassagem (0..1). */
  uChop: { value: number };
  /** [x, z, t0, amplitude] por ondulação. */
  uRipples: { value: Float32Array };
  /** Cena opaca (sem a água) renderizada no render target de refração. */
  uRefraction: { value: THREE.Texture | null };
  uRefractionDepth: { value: THREE.Texture | null };
  /** Tamanho do buffer de desenho em pixels (para converter gl_FragCoord em UV). */
  uScreen: { value: THREE.Vector2 };
}

export function createWaterUniforms(): WaterUniforms {
  const ripples = new Float32Array(RIPPLE_SLOTS * 4);
  for (let i = 0; i < RIPPLE_SLOTS; i++) ripples[i * 4 + 2] = -1000;
  return {
    uTime: { value: 0 },
    uWaterY: { value: -1 },
    uSection: { value: new THREE.Vector3(1, 1, 0.1) },
    uCaustic: { value: 0 },
    uChop: { value: 0 },
    uRipples: { value: ripples },
    uRefraction: { value: null },
    uRefractionDepth: { value: null },
    uScreen: { value: new THREE.Vector2(1, 1) },
  };
}

/** Altura das ondas (m) — mesma função no vértice (deslocamento) e no fragmento (normais). */
const WAVES_GLSL = /* glsl */ `
uniform float uTime;
uniform float uChop;
uniform vec4 uRipples[${RIPPLE_SLOTS}];

float spaWaveHeight(vec2 p) {
  float h = 0.0;
  // ondulação ambiente suave (3 trens de onda com direções distintas)
  h += sin(dot(p, vec2(0.83, 0.55)) * 7.0 + uTime * 1.5) * 0.0011;
  h += sin(dot(p, vec2(-0.45, 0.89)) * 11.0 - uTime * 1.9) * 0.0007;
  h += sin(dot(p, vec2(0.98, -0.2)) * 17.0 + uTime * 2.6) * 0.00035;
  // turbulência da hidromassagem (ruído de senos defasados)
  h += uChop * (
    sin(p.x * 23.0 + uTime * 4.1 + sin(p.y * 17.0 + uTime * 2.3) * 1.4) * 0.00045 +
    sin(p.y * 29.0 - uTime * 4.7 + sin(p.x * 13.0 - uTime * 1.9) * 1.6) * 0.0004);
  // ondas concêntricas nascidas em impactos, bolhas e deslocamentos
  for (int i = 0; i < ${RIPPLE_SLOTS}; i++) {
    vec4 r = uRipples[i];
    float age = uTime - r.z;
    if (age < 0.0 || age > 3.2) continue;
    float d = distance(p, r.xy);
    float x = d - 0.34 * age;
    float w = 0.03 + 0.06 * age;
    float env = exp(-x * x / (w * w)) * exp(-age * 1.3) / (1.0 + d * 5.0);
    h += r.w * env * cos(x * 58.0);
  }
  return h;
}
`;

/**
 * Material da lâmina d'água.
 * - "refraction": amostra um render target SEPARADO com a cena opaca sem a água (sem
 *   feedback), deslocado pela normal animada; absorção de Beer-Lambert por canal conforme a
 *   profundidade da coluna; Fresnel mistura com o reflexo do ambiente. Não usa a transmissão
 *   interna do three.js (ver BUG-005).
 * - sem refração (Econômico): transparência com alfa por profundidade + Fresnel.
 */
export function createWaterMaterial(uniforms: WaterUniforms, opts: { refraction: boolean; color: string; opacity: number }): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({
    name: 'WaterSurface',
    // com refração, a cor vem da textura refratada; o material contribui só com o reflexo
    color: opts.refraction ? '#000000' : opts.color,
    roughness: 0.035,
    metalness: 0,
    ior: 1.333,
    specularIntensity: 1,
    envMapIntensity: 1.25,
    side: THREE.FrontSide,
  });
  if (!opts.refraction) {
    m.transparent = true;
    m.opacity = 1;
    m.depthWrite = false;
  }
  const baseAlpha = opts.opacity;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uChop = uniforms.uChop;
    shader.uniforms.uRipples = uniforms.uRipples;
    shader.uniforms.uRefraction = uniforms.uRefraction;
    shader.uniforms.uRefractionDepth = uniforms.uRefractionDepth;
    shader.uniforms.uScreen = uniforms.uScreen;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
${WAVES_GLSL}
attribute float aEdge;
attribute float aDepth;
varying float vEdge;
varying float vDepth;
varying vec2 vWaterXZ;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vEdge = aEdge;
vDepth = aDepth;
vWaterXZ = position.xz;
transformed.y += spaWaveHeight(position.xz) * aEdge;`,
      );
    let frag = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${WAVES_GLSL}
varying float vEdge;
varying float vDepth;
varying vec2 vWaterXZ;
uniform sampler2D uRefraction;
uniform sampler2D uRefractionDepth;
uniform vec2 uScreen;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  // normal animada: gradiente numérico da altura (exagerado para leitura visual)
  float e = 0.004;
  float h0 = spaWaveHeight(vWaterXZ);
  float hx = spaWaveHeight(vWaterXZ + vec2(e, 0.0));
  float hz = spaWaveHeight(vWaterXZ + vec2(0.0, e));
  float s = 9.0 * mix(0.35, 1.0, vEdge);
  vec3 nW = normalize(vec3(-(hx - h0) / e * s, 1.0, -(hz - h0) / e * s));
  normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
}`,
      );
    if (opts.refraction) {
      frag = frag.replace(
        '#include <opaque_fragment>',
        `{
  vec2 suv = gl_FragCoord.xy / uScreen;
  vec3 nWr = inverseTransformDirection(normal, viewMatrix);
  // deslocamento pela normal: mais forte onde a coluna é funda, limitado para não "puxar"
  // pixels distantes da tela
  vec2 off = nWr.xz * 0.045 * clamp(vDepth * 6.0, 0.15, 1.0);
  vec2 uv = clamp(suv + off, vec2(0.001), vec2(0.999));
  // não refrata objetos que estão À FRENTE da água (ex.: encosto na borda): usa o UV sem desvio
  if (texture2D(uRefractionDepth, uv).r < gl_FragCoord.z) uv = suv;
  vec3 refr = texture2D(uRefraction, uv).rgb;
  // absorção de Beer-Lambert por canal (vermelho absorvido primeiro → tom verde-azulado)
  vec3 tr = exp(-vec3(3.0, 0.85, 0.68) * vDepth);
  vec3 scatter = vec3(0.012, 0.16, 0.19);
  vec3 body = refr * tr + scatter * (1.0 - tr);
  float fres = 0.02 + 0.98 * pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 5.0);
  outgoingLight = body * (1.0 - fres) + outgoingLight;
}
#include <opaque_fragment>`,
      );
    } else {
      frag = frag.replace(
        '#include <opaque_fragment>',
        `{
  // absorção por profundidade: raso = mais transparente, fundo = mais tingido
  float absorb = 1.0 - exp(-vDepth * 2.4);
  float fres = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 5.0);
  diffuseColor.a = clamp(mix(${(baseAlpha * 0.45).toFixed(3)}, ${(baseAlpha * 1.55).toFixed(3)}, absorb) + fres * 0.6, 0.0, 0.92);
}
#include <opaque_fragment>`,
      );
    }
    shader.fragmentShader = frag;
  };
  m.customProgramCacheKey = () => `spa-water-${opts.refraction ? 'r' : 't'}`;
  return m;
}

/**
 * Cáusticas aproximadas no acrílico submerso (fundo, banco e paredes abaixo da lâmina).
 * Padrão procedural próprio (cristas de senos deformados), atenuado com a profundidade.
 */
export function addCaustics(material: THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial, uniforms: WaterUniforms) {
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    prev?.call(material, shader, renderer);
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uWaterY = uniforms.uWaterY;
    shader.uniforms.uSection = uniforms.uSection;
    shader.uniforms.uCaustic = uniforms.uCaustic;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCausticPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvCausticPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vCausticPos;
uniform float uTime;
uniform float uWaterY;
uniform vec3 uSection;
uniform float uCaustic;
float spaSdRoundRect(vec2 p, vec3 s) {
  vec2 q = abs(p) - s.xy + s.z;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - s.z;
}
float spaCausticLayer(vec2 p, float t) {
  vec2 q = p;
  q += 0.45 * vec2(sin(q.y * 1.7 + t * 0.9), sin(q.x * 1.3 - t * 0.7));
  q += 0.25 * vec2(sin(q.y * 3.1 - t * 1.3), sin(q.x * 2.7 + t * 1.1));
  float a = 1.0 - abs(sin(q.x * 2.2) * sin(q.y * 2.2));
  return pow(a, 9.0);
}
float spaCaustic(vec3 wp) {
  if (uCaustic <= 0.0 || wp.y > uWaterY - 0.002) return 0.0;
  if (spaSdRoundRect(wp.xz, uSection) > 0.0) return 0.0;
  float depth = uWaterY - wp.y;
  // projeção inclinada (luz refratada) para que paredes verticais também variem com a altura
  vec2 p = (wp.xz + vec2(0.55, 0.35) * depth) * 7.0;
  float c = spaCausticLayer(p, uTime) * 0.65 + spaCausticLayer(p * 1.37 + 3.1, uTime * 1.2) * 0.5;
  float fade = smoothstep(0.0, 0.04, depth) * exp(-depth * 1.1);
  return c * fade * uCaustic;
}`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
{
  vec3 nWorld = inverseTransformDirection(normal, viewMatrix);
  float facing = mix(0.3, 1.0, clamp(nWorld.y, 0.0, 1.0));
  reflectedLight.directDiffuse += diffuseColor.rgb * vec3(0.8, 1.0, 0.97) * spaCaustic(vCausticPos) * facing;
}`,
      );
  };
  const prevKey = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => `${prevKey()}-caustics`;
  material.needsUpdate = true;
}
