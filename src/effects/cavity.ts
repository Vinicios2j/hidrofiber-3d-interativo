import { cavitySectionAt, floorY, type ShellProfile } from '../model/profile.ts';
import { sdfRoundedRect } from '../model/contour.ts';

/**
 * Consulta rápida (tabela de 1 mm) da seção interna da cavidade por altura, para uso
 * por partícula a cada passo sem varrer o perfil.
 */
export interface CavityLookup {
  floor: number;
  top: number;
  /** Distância com sinal em planta à parede na altura y (negativa = dentro). */
  sdf: (x: number, y: number, z: number) => number;
  /** Altura do fundo/banco sob o ponto (x, z), abaixo de yTop. */
  bottomAt: (x: number, z: number, yTop: number) => number;
}

export function makeCavityLookup(profile: ShellProfile): CavityLookup {
  const floor = floorY(profile);
  const top = profile.H;
  const step = 0.001;
  const n = Math.ceil((top - floor) / step) + 1;
  const A = new Float64Array(n);
  const B = new Float64Array(n);
  const R = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const s = cavitySectionAt(profile, Math.min(top, floor + i * step))!;
    A[i] = s.a;
    B[i] = s.b;
    R[i] = s.r;
  }
  const idx = (y: number) => Math.max(0, Math.min(n - 1, Math.round((y - floor) / step)));
  const sdf = (x: number, y: number, z: number) => {
    if (y < floor) return Math.max(0.001, floor - y);
    const i = idx(y);
    return sdfRoundedRect(x, z, A[i], B[i], R[i]);
  };
  const bottomAt = (x: number, z: number, yTop: number) => {
    // seções aninhadas: "dentro" é verdadeiro de bottom até yTop
    if (sdf(x, floor + 1e-4, z) < 0) return floor;
    let lo = floor;
    let hi = yTop;
    for (let k = 0; k < 18; k++) {
      const mid = (lo + hi) / 2;
      if (sdf(x, mid, z) < 0) hi = mid;
      else lo = mid;
    }
    return hi;
  };
  return { floor, top, sdf, bottomAt };
}
