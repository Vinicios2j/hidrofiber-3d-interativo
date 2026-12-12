import { buildPdf, type PdfImage, type PdfLine } from './pdf.ts';
import type { Receipt } from './types.ts';

export const RECEIPT_DISCLAIMER =
  'DEMONSTRAÇÃO — SEM VALOR DE COMPROVANTE REAL. Dados fictícios. A assinatura eletrônica desta demonstração não tem validade jurídica automática e não confirma titularidade nem autenticidade de documentos.';

export const fmtDateTime = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium' });
};

export function receiptLines(r: Receipt): PdfLine[] {
  const L: PdfLine[] = [
    { text: 'COMPROVANTE DE ENTREGA — DEMONSTRATIVO', size: 16, bold: true, gap: 4, color: [0.04, 0.29, 0.22] },
    { text: 'Hidro Fiber Gestão & Logística · demonstração independente CAVAX', size: 9.5, gap: 10, color: [0.3, 0.38, 0.35] },
    { text: `Identificador: ${r.id}`, bold: true },
    { text: `Pedido: ${r.orderCode}` },
    { text: `Produto: ${r.product} · quantidade ${r.quantity}` },
    { text: `Motorista: ${r.driver} · ${r.vehicle}` },
    { text: `Data e hora: ${fmtDateTime(r.at)}` },
    { text: `Status: entregue`, gap: 8 },
    { text: `Recebedor: ${r.receiverName}`, bold: true },
    { text: `CPF (mascarado): ${r.receiverCpfMasked}` },
    { text: `Relação com o pedido: ${r.relation === 'titular' ? 'titular do pedido' : 'terceiro autorizado'}` },
  ];
  if (r.authorization) L.push({ text: `Autorização: dada por ${r.authorization.authorizedBy} — ${r.authorization.means}` });
  for (const n of r.reviewNotes) L.push({ text: `Divergência revisada pelo motorista: ${n}` });
  if (r.location) L.push({ text: `Localização (com permissão): ${r.location.lat.toFixed(5)}, ${r.location.lng.toFixed(5)} (±${Math.round(r.location.accuracy)} m)` });
  else L.push({ text: 'Localização: não registrada' });
  if (r.notes.trim()) L.push({ text: `Observações: ${r.notes.trim()}` });
  L.push({ text: 'Assinatura do recebedor:', bold: true, gap: 2 });
  return L;
}

export function receiptPdf(r: Receipt, signature: PdfImage | null): Uint8Array {
  const lines = receiptLines(r);
  if (!signature) lines.push({ text: '(assinatura indisponível: mantida só em memória e descartada ao recarregar a página)', size: 9.5 });
  return buildPdf(lines, signature, RECEIPT_DISCLAIMER);
}
