import { dataUrlToBytes, type PdfImage } from '../pdf.ts';
import { receiptPdf } from '../receiptPdf.ts';
import type { Receipt } from '../types.ts';

/** Converte a assinatura (PNG transparente) em JPEG com fundo branco para o PDF. */
export async function signatureToJpeg(png: string | undefined): Promise<PdfImage | null> {
  if (!png) return null;
  const img = new Image();
  img.src = png;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0);
  return { jpeg: dataUrlToBytes(c.toDataURL('image/jpeg', 0.92)), width: c.width, height: c.height, drawWidth: 260 };
}

export async function receiptBlob(r: Receipt, signaturePng: string | undefined): Promise<Blob> {
  const bytes = receiptPdf(r, await signatureToJpeg(signaturePng));
  return new Blob([bytes as BlobPart], { type: 'application/pdf' });
}

export const receiptFileName = (r: Receipt) => `comprovante-DEMONSTRATIVO-${r.orderCode}-${r.id.slice(0, 8)}.pdf`;

export async function downloadReceipt(r: Receipt, signaturePng: string | undefined): Promise<void> {
  const url = URL.createObjectURL(await receiptBlob(r, signaturePng));
  const a = document.createElement('a');
  a.href = url;
  a.download = receiptFileName(r);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
