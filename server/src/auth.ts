/**
 * Autenticação por sessão: cookie HttpOnly + SameSite=Strict (id aleatório; no banco só o hash),
 * token CSRF por sessão exigido em métodos que alteram estado, papéis admin / expedicao / motorista.
 *
 * Avaliação local:
 * - usuários de demonstração com senhas TEMPORÁRIAS aleatórias geradas no 1º início, gravadas em
 *   <dataDir>/credenciais-demo.txt (0600) — nunca no frontend nem no log;
 * - "entrar neste computador": só para requisições que vêm do próprio computador (loopback), sem senha;
 * - código de acesso de uso único (10 min) para o celular do motorista, gerado pelo administrador.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tx, type Db } from './db.ts';
import type { Actor, Role } from './domain.ts';
import { hashPassword, sha256, tempPassword, verifyPassword } from './secure.ts';

export const SESSION_COOKIE = 'hf_sid';
const SESSION_TTL_MS = 12 * 3600_000;
const PAIRING_TTL_MS = 10 * 60_000;

export interface SessionInfo {
  user: Actor & { username: string };
  csrf: string;
}

type Row = Record<string, unknown>;

export class Auth {
  private readonly db: Db;
  private readonly now: () => number;
  constructor(db: Db, now: () => number = Date.now) {
    this.db = db;
    this.now = now;
  }

  /** Cria os usuários de demonstração (uma vez) e devolve as senhas temporárias geradas. */
  ensureDemoUsers(dataDir: string, fixed?: Record<string, string>): Record<string, string> | null {
    const n = (this.db.prepare('SELECT COUNT(*) n FROM users').get() as { n: number }).n;
    if (n) return null;
    const users: { username: string; name: string; role: Role; driverId: string | null }[] = [
      { username: 'admin', name: 'Administrador (demo)', role: 'admin', driverId: null },
      { username: 'expedicao', name: 'Expedição (demo)', role: 'expedicao', driverId: null },
      { username: 'carlos', name: 'Carlos Demo', role: 'motorista', driverId: 'drv-1' },
      { username: 'diego', name: 'Diego Demo', role: 'motorista', driverId: 'drv-2' },
    ];
    const pw: Record<string, string> = {};
    tx(this.db, () => {
      for (const u of users) {
        pw[u.username] = fixed?.[u.username] ?? tempPassword();
        this.db
          .prepare('INSERT INTO users (id, username, display_name, role, password_hash, driver_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .run(randomUUID(), u.username, u.name, u.role, hashPassword(pw[u.username]), u.driverId, new Date(this.now()).toISOString());
      }
    });
    if (!fixed) {
      const lines = [
        'Credenciais TEMPORÁRIAS da demonstração local (geradas no primeiro início).',
        'Não reutilize em outro lugar. Para gerar novas: pare o backend e apague hidrofiber.db (apaga também os dados).',
        '',
        ...users.map((u) => `${u.username.padEnd(10)} ${pw[u.username]}   (${u.role}${u.driverId ? ` · ${u.name}` : ''})`),
        '',
      ];
      writeFileSync(join(dataDir, 'credenciais-demo.txt'), lines.join('\n'), { mode: 0o600 });
    }
    return pw;
  }

  private actor(r: Row): SessionInfo['user'] {
    return { id: r.id as string, username: r.username as string, name: r.display_name as string, role: r.role as Role, driverId: (r.driver_id as string) ?? null };
  }

  login(username: string, password: string): { sid: string; info: SessionInfo } | null {
    const r = this.db.prepare('SELECT * FROM users WHERE username = ?').get(username.trim().toLowerCase()) as Row | undefined;
    // mesma quantidade de trabalho com usuário inexistente (não revela quem existe)
    const ok = verifyPassword(password, (r?.password_hash as string) ?? 'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=');
    if (!r || !ok) return null;
    return this.createSession(r);
  }

  /** "Entrar neste computador": o chamador garante que a requisição veio do loopback. */
  loginLocalAdmin(): { sid: string; info: SessionInfo } {
    const r = this.db.prepare("SELECT * FROM users WHERE role = 'admin' ORDER BY created_at LIMIT 1").get() as Row;
    return this.createSession(r);
  }

  private createSession(r: Row): { sid: string; info: SessionInfo } {
    const sid = randomBytes(32).toString('base64url');
    const csrf = randomBytes(24).toString('base64url');
    const now = this.now();
    this.db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date(now).toISOString());
    this.db
      .prepare('INSERT INTO sessions (id_hash, user_id, csrf, created_at, expires_at) VALUES (?, ?, ?, ?, ?)')
      .run(sha256(sid), r.id as string, csrf, new Date(now).toISOString(), new Date(now + SESSION_TTL_MS).toISOString());
    return { sid, info: { user: this.actor(r), csrf } };
  }

  session(sid: string | undefined): SessionInfo | null {
    if (!sid || sid.length > 100) return null;
    const r = this.db
      .prepare('SELECT u.*, s.csrf, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id_hash = ?')
      .get(sha256(sid)) as Row | undefined;
    if (!r || Date.parse(r.expires_at as string) < this.now()) return null;
    return { user: this.actor(r), csrf: r.csrf as string };
  }

  logout(sid: string | undefined): void {
    if (sid) this.db.prepare('DELETE FROM sessions WHERE id_hash = ?').run(sha256(sid));
  }

  /** Código de uso único para o celular do motorista entrar sem digitar senha. */
  createPairing(driverUsername: string): { code: string; expiresAt: string; user: string } {
    const u = this.db.prepare("SELECT * FROM users WHERE username = ? AND role = 'motorista'").get(driverUsername) as Row | undefined;
    if (!u) throw new Error('motorista não encontrado');
    const code = randomBytes(18).toString('base64url');
    const exp = new Date(this.now() + PAIRING_TTL_MS).toISOString();
    this.db.prepare('INSERT INTO pairing_codes (code_hash, user_id, expires_at) VALUES (?, ?, ?)').run(sha256(code), u.id as string, exp);
    return { code, expiresAt: exp, user: u.display_name as string };
  }

  redeemPairing(code: string): { sid: string; info: SessionInfo } | null {
    if (!code || code.length > 64) return null;
    return tx(this.db, () => {
      const p = this.db.prepare('SELECT * FROM pairing_codes WHERE code_hash = ?').get(sha256(code)) as Row | undefined;
      if (!p || p.used_at || Date.parse(p.expires_at as string) < this.now()) return null;
      this.db.prepare('UPDATE pairing_codes SET used_at = ? WHERE code_hash = ?').run(new Date(this.now()).toISOString(), sha256(code));
      const u = this.db.prepare('SELECT * FROM users WHERE id = ?').get(p.user_id as string) as Row;
      return this.createSession(u);
    });
  }

  drivers(): { username: string; name: string }[] {
    return (this.db.prepare("SELECT username, display_name FROM users WHERE role = 'motorista' ORDER BY username").all() as Row[]).map((r) => ({ username: r.username as string, name: r.display_name as string }));
  }

  getPreference(userId: string): { gpsProvider: string } {
    const r = this.db.prepare('SELECT gps_provider FROM preferences WHERE user_id = ?').get(userId) as Row | undefined;
    return { gpsProvider: (r?.gps_provider as string) ?? 'waze' };
  }
  setPreference(userId: string, gpsProvider: string): void {
    this.db.prepare('INSERT INTO preferences (user_id, gps_provider) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET gps_provider = excluded.gps_provider').run(userId, gpsProvider);
  }
}

export function parseCookies(h: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (h ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function sessionCookie(sid: string, maxAgeS = SESSION_TTL_MS / 1000): string {
  return `${SESSION_COOKIE}=${sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.floor(maxAgeS)}`;
}
