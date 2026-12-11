/** 2.92 → "2,92 m" (padrão brasileiro). */
export function formatMeters(v: number): string {
  return `${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m`;
}
