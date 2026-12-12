/**
 * Tipos de notificação e modelos de texto — compartilhados entre o frontend e o backend WhatsApp.
 * Nunca incluir CPF nas variáveis de mensagem.
 */
export const NOTIFICATION_TYPES = [
  'pedido_confirmado',
  'saiu_para_entrega',
  'previsao_chegada',
  'motorista_a_caminho',
  'motorista_chegou',
  'atraso_entrega',
  'entrega_concluida',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const NOTIFICATION_LABELS: Record<NotificationType, string> = {
  pedido_confirmado: 'Pedido confirmado',
  saiu_para_entrega: 'Pedido saiu para entrega',
  previsao_chegada: 'Previsão de chegada',
  motorista_a_caminho: 'Motorista a caminho',
  motorista_chegou: 'Motorista chegou ao endereço',
  atraso_entrega: 'Atraso na entrega',
  entrega_concluida: 'Entrega concluída',
};

/** Variáveis aceitas nos modelos: {cliente} {pedido} {produto} {previsao} {motorista} {empresa} */
export interface MessageVars {
  cliente: string;
  pedido: string;
  produto: string;
  previsao: string;
  motorista: string;
  empresa: string;
}
export const TEMPLATE_VARS: (keyof MessageVars)[] = ['cliente', 'pedido', 'produto', 'previsao', 'motorista', 'empresa'];

export const DEFAULT_TEMPLATES: Record<NotificationType, string> = {
  pedido_confirmado: 'Olá, {cliente}! Seu pedido {pedido} ({produto}) foi confirmado pela {empresa}. Avisaremos quando sair para entrega.',
  saiu_para_entrega: 'Olá, {cliente}! O pedido {pedido} ({produto}) saiu para entrega hoje. Janela prevista: {previsao}.',
  previsao_chegada: '{cliente}, a sua entrega do pedido {pedido} é a próxima da rota. Janela prevista: {previsao}.',
  motorista_a_caminho: '{cliente}, o motorista {motorista} está a caminho com o pedido {pedido}.',
  motorista_chegou: '{cliente}, o motorista {motorista} chegou ao endereço de entrega do pedido {pedido}.',
  atraso_entrega: '{cliente}, a entrega do pedido {pedido} vai atrasar. Pedimos desculpas; avisaremos a nova previsão.',
  entrega_concluida: '{cliente}, a entrega do pedido {pedido} ({produto}) foi concluída. Obrigado pela confiança!',
};

export function renderTemplate(template: string, vars: Partial<MessageVars>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => {
    const v = (vars as Record<string, string | undefined>)[k];
    return v === undefined || v === '' ? (k === 'previsao' ? 'a confirmar' : m) : v;
  });
}

export function isNotificationType(v: unknown): v is NotificationType {
  return typeof v === 'string' && (NOTIFICATION_TYPES as readonly string[]).includes(v);
}
