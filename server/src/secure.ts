/**
 * Segredos locais e proteção de dados pessoais:
 * - chave mestra em <dataDir>/secret.key (0600), nunca enviada ao frontend;
 * - CPF: só HMAC (para comparar) + versão mascarada; o número completo não é guardado;
 * - assinatura: cifrada com AES-256-GCM;
 * - senhas: scrypt com sal.
 */
import { createCipheriv, createDecipheriv, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export class Secrets {
  private readonly key: Buffer;
  constructor(dataDir: string, key?: Buffer) {
    if (key) {
      this.key = key;
      return;
    }
    const p = join(dataDir, 'secret.key');
    if (existsSync(p)) this.key = Buffer.from(readFileSync(p, 'utf8').trim(), 'base64');
    else {
      mkdirSync(dataDir, { recursive: true, mode: 0o700 });
      this.key = randomBytes(32);
      writeFileSync(p, this.key.toString('base64'), { mode: 0o600 });
    }
    if (this.key.length !== 32) throw new Error('secret.key inválida');
  }
  private sub(label: string): Buffer {
    return createHmac('sha256', this.key).update(label).digest();
  }
  hmac(value: string, label = 'cpf'): string {
    return createHmac('sha256', this.sub(label)).update(value).digest('base64url');
  }
  encrypt(data: Buffer): Buffer {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.sub('enc'), iv);
    const body = Buffer.concat([c.update(data), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), body]);
  }
  decrypt(blob: Buffer): Buffer {
    const d = createDecipheriv('aes-256-gcm', this.sub('enc'), blob.subarray(0, 12));
    d.setAuthTag(blob.subarray(12, 28));
    return Buffer.concat([d.update(blob.subarray(28)), d.final()]);
  }
}

export function hashPassword(pw: string): string {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 32).toString('base64')}`;
}
export function verifyPassword(pw: string, stored: string): boolean {
  const [alg, s, h] = stored.split('$');
  if (alg !== 'scrypt' || !s || !h) return false;
  const want = Buffer.from(h, 'base64');
  const got = scryptSync(pw, Buffer.from(s, 'base64'), want.length);
  return timingSafeEqual(want, got);
}
export const sha256 = (v: string) => createHmac('sha256', 'hf-token').update(v).digest('base64url');

/** senha temporária legível (sem caracteres ambíguos) */
export function tempPassword(n = 10): string {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  const b = randomBytes(n);
  let s = '';
  for (let i = 0; i < n; i++) s += abc[b[i] % abc.length];
  return `${s.slice(0, 5)}-${s.slice(5)}`;
}
