/**
 * Gerador mínimo de PDF (1.4), local e sem dependências: texto em Helvetica (WinAnsi) e,
 * opcionalmente, a assinatura como imagem JPEG. Usado só para o comprovante DEMONSTRATIVO.
 */

const WIN_ANSI_EXTRA: Record<string, number> = { '—': 0x97, '–': 0x96, '•': 0x95, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '…': 0x85, '€': 0x80 };

function encodeText(s: string): number[] {
  const out: number[] = [];
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    let b: number;
    if (WIN_ANSI_EXTRA[ch] !== undefined) b = WIN_ANSI_EXTRA[ch];
    else if (c === 0x2192) {
      out.push(0x2d, 0x3e); // → vira ->
      continue;
    } else if ((c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff)) b = c;
    else b = 0x3f; // ?
    if (b === 0x28 || b === 0x29 || b === 0x5c) out.push(0x5c);
    out.push(b);
  }
  return out;
}

export interface PdfLine {
  text: string;
  size?: number;
  bold?: boolean;
  gap?: number;
  color?: [number, number, number];
}

export interface PdfImage {
  jpeg: Uint8Array;
  width: number;
  height: number;
  /** tamanho de exibição em pontos */
  drawWidth: number;
}

const enc = new TextEncoder();

/** Quebra simples por largura aproximada (Helvetica ~0,5 em por caractere). */
export function wrap(text: string, size: number, maxWidth: number): string[] {
  const maxChars = Math.max(10, Math.floor(maxWidth / (size * 0.5)));
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > maxChars) {
      if (cur) lines.push(cur);
      cur = w;
    } else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [''];
}

export function buildPdf(lines: PdfLine[], image?: PdfImage | null, footer?: string): Uint8Array {
  const W = 595.28;
  const H = 841.89;
  const M = 50;
  const content: number[] = [];
  const push = (s: string) => content.push(...enc.encode(s));
  let y = H - M;
  for (const l of lines) {
    const size = l.size ?? 11;
    for (const part of wrap(l.text, size, W - 2 * M)) {
      y -= size * 1.35;
      const [r, g, b] = l.color ?? [0.05, 0.12, 0.1];
      push(`${r} ${g} ${b} rg BT /${l.bold ? 'F2' : 'F1'} ${size} Tf ${M} ${y.toFixed(2)} Td (`);
      content.push(...encodeText(part));
      push(') Tj ET\n');
    }
    y -= l.gap ?? 2;
  }
  if (image) {
    const dh = (image.drawWidth * image.height) / image.width;
    y -= dh + 8;
    push(`q 0.6 0.6 0.6 RG 0.8 w ${M - 4} ${(y - 4).toFixed(2)} ${image.drawWidth + 8} ${(dh + 8).toFixed(2)} re S Q\n`);
    push(`q ${image.drawWidth} 0 0 ${dh.toFixed(2)} ${M} ${y.toFixed(2)} cm /Im1 Do Q\n`);
  }
  if (footer) {
    let fy = M + 30;
    for (const part of wrap(footer, 8.5, W - 2 * M)) {
      push(`0.55 0.1 0.1 rg BT /F2 8.5 Tf ${M} ${fy.toFixed(2)} Td (`);
      content.push(...encodeText(part));
      push(') Tj ET\n');
      fy -= 11;
    }
  }

  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let size = 0;
  const add = (b: Uint8Array) => {
    chunks.push(b);
    size += b.length;
  };
  const addStr = (s: string) => add(enc.encode(s));
  addStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const obj = (n: number, body: (string | Uint8Array)[]) => {
    offsets[n] = size;
    addStr(`${n} 0 obj\n`);
    for (const b of body) {
      if (typeof b === 'string') addStr(b);
      else add(b);
    }
    addStr('\nendobj\n');
  };
  const contentBytes = new Uint8Array(content);
  const res = `/Font << /F1 4 0 R /F2 5 0 R >>${image ? ' /XObject << /Im1 7 0 R >>' : ''}`;
  obj(1, ['<< /Type /Catalog /Pages 2 0 R >>']);
  obj(2, ['<< /Type /Pages /Kids [3 0 R] /Count 1 >>']);
  obj(3, [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << ${res} >> /Contents 6 0 R >>`]);
  obj(4, ['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>']);
  obj(5, ['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>']);
  obj(6, [`<< /Length ${contentBytes.length} >>\nstream\n`, contentBytes, '\nendstream']);
  const count = image ? 8 : 7;
  if (image) obj(7, [`<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.jpeg.length} >>\nstream\n`, image.jpeg, '\nendstream']);
  const xref = size;
  let x = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let i = 1; i < count; i++) x += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  addStr(x);
  addStr(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(size);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const b64 = dataUrl.split(',')[1] ?? '';
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
