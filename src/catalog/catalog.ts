import type { SpaModelConfig } from '../model/types.ts';
import { NEW_VANCOUVER } from './newVancouver.ts';

/**
 * Catálogo de modelos do configurador. Para adicionar um modelo, crie um arquivo de
 * configuração (como newVancouver.ts) com GLB, dimensões, perfil da cavidade, assentos,
 * nível máximo, câmera e materiais, e inclua-o aqui. Não cadastrar modelos sem dados reais.
 */
export const CATALOG: SpaModelConfig[] = [NEW_VANCOUVER];

export const DEFAULT_MODEL_ID = NEW_VANCOUVER.id;

export function getModel(id: string): SpaModelConfig {
  const m = CATALOG.find((c) => c.id === id && c.available);
  if (!m) throw new Error(`Modelo indisponível: ${id}`);
  return m;
}
