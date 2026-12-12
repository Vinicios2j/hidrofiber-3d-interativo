/**
 * Banco SQLite (node:sqlite, sem dependência nativa extra) com migrations numeradas e transações.
 * Arquivo em <dataDir>/hidrofiber.db com permissão 0600; WAL para leituras concorrentes.
 */
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type Db = DatabaseSync;

const MIGRATIONS: { id: number; name: string; sql: string }[] = [
  {
    id: 1,
    name: 'esquema inicial',
    sql: `
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','expedicao','motorista')),
  password_hash TEXT NOT NULL,
  driver_id TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE sessions (
  id_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE TABLE pairing_codes (
  code_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  used_at TEXT
);
CREATE TABLE drivers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  demo INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE vehicles (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  demo INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE customers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  cpf_hmac TEXT NOT NULL,
  cpf_masked TEXT NOT NULL,
  demo INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  product TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 20),
  seller TEXT,
  status TEXT NOT NULL CHECK (status IN ('aguardando','confirmado','expedicao','em_rota','entregue','ocorrencia')),
  cep TEXT NOT NULL, street TEXT NOT NULL, number TEXT NOT NULL, complement TEXT NOT NULL,
  district TEXT NOT NULL, city TEXT NOT NULL, uf TEXT NOT NULL,
  address_demo INTEGER NOT NULL,
  address_reviewed INTEGER NOT NULL DEFAULT 0,
  delivery_window TEXT NOT NULL DEFAULT '',
  demo INTEGER NOT NULL,
  external_ok INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at TEXT NOT NULL,
  confirmed_at TEXT,
  updated_at TEXT NOT NULL
);
CREATE TABLE routes (
  id TEXT PRIMARY KEY,
  route_date TEXT NOT NULL,
  driver_id TEXT NOT NULL REFERENCES drivers(id),
  vehicle_id TEXT NOT NULL REFERENCES vehicles(id),
  status TEXT NOT NULL CHECK (status IN ('confirmada','em_andamento','concluida','arquivada')),
  current_index INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT,
  version INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE route_stops (
  route_id TEXT NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  order_id TEXT NOT NULL REFERENCES orders(id),
  position INTEGER NOT NULL,
  navigated_at TEXT, arrived_at TEXT, delayed_at TEXT,
  lat REAL, lng REAL, accuracy REAL,
  outcome TEXT CHECK (outcome IN ('entregue','ocorrencia')),
  PRIMARY KEY (route_id, order_id)
);
CREATE TABLE occurrences (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  kind TEXT NOT NULL,
  note TEXT NOT NULL,
  created_by TEXT,
  at TEXT NOT NULL
);
CREATE TABLE receipts (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL UNIQUE REFERENCES orders(id),
  route_id TEXT NOT NULL,
  receiver_name TEXT NOT NULL,
  receiver_cpf_masked TEXT NOT NULL,
  relation TEXT NOT NULL CHECK (relation IN ('titular','terceiro')),
  authorized_by TEXT, authorization_means TEXT,
  review_notes TEXT NOT NULL,
  notes TEXT NOT NULL,
  driver_name TEXT NOT NULL, vehicle_label TEXT NOT NULL,
  lat REAL, lng REAL, accuracy REAL,
  signature_enc BLOB,
  signature_purged_at TEXT,
  created_by TEXT,
  at TEXT NOT NULL
);
CREATE TABLE events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  order_id TEXT,
  actor TEXT,
  kind TEXT NOT NULL,
  text TEXT NOT NULL
);
CREATE TABLE outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  topic TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL,
  processed_at TEXT,
  error TEXT
);
CREATE TABLE messages (
  id TEXT PRIMARY KEY,
  dedupe_key TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL,
  order_id TEXT,
  order_code TEXT,
  to_number TEXT NOT NULL,
  text TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('demo','real')),
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  remote_id TEXT,
  ack INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  sent_at TEXT, delivered_at TEXT, read_at TEXT,
  next_attempt_at TEXT,
  version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX messages_status ON messages(status);
CREATE INDEX messages_remote ON messages(remote_id);
CREATE TABLE kv (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE preferences (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  gps_provider TEXT NOT NULL DEFAULT 'waze'
);
CREATE TABLE counters (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);
`,
  },
];

export function openDb(dataDir: string, file = 'hidrofiber.db'): Db {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const path = join(dataDir, file);
  const fresh = !existsSync(path);
  const db = new DatabaseSync(path);
  if (fresh) {
    try {
      chmodSync(path, 0o600);
    } catch {
      /* sem chmod */
    }
  }
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  migrate(db);
  return db;
}

export function migrate(db: Db): number[] {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)');
  const done = new Set((db.prepare('SELECT id FROM schema_migrations').all() as { id: number }[]).map((r) => r.id));
  const applied: number[] = [];
  for (const m of MIGRATIONS) {
    if (done.has(m.id)) continue;
    tx(db, () => {
      db.exec(m.sql);
      db.prepare('INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)').run(m.id, m.name, new Date().toISOString());
    });
    applied.push(m.id);
  }
  return applied;
}

let depth = 0;
/** Transação (aninhada vira savepoint). Qualquer erro desfaz tudo. */
export function tx<T>(db: Db, fn: () => T): T {
  const sp = `sp${depth}`;
  db.exec(depth === 0 ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${sp}`);
  depth++;
  try {
    const r = fn();
    depth--;
    db.exec(depth === 0 ? 'COMMIT' : `RELEASE ${sp}`);
    return r;
  } catch (e) {
    depth--;
    db.exec(depth === 0 ? 'ROLLBACK' : `ROLLBACK TO ${sp}; RELEASE ${sp}`);
    throw e;
  }
}

export function kvGet<T>(db: Db, key: string): T | undefined {
  const r = db.prepare('SELECT value FROM kv WHERE key = ?').get(key) as { value: string } | undefined;
  return r ? (JSON.parse(r.value) as T) : undefined;
}
export function kvSet(db: Db, key: string, value: unknown): void {
  db.prepare('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
}
export function nextCounter(db: Db, name: string, start: number): number {
  db.prepare('INSERT INTO counters (name, value) VALUES (?, ?) ON CONFLICT(name) DO NOTHING').run(name, start);
  const r = db.prepare('UPDATE counters SET value = value + 1 WHERE name = ? RETURNING value - 1 AS v').get(name) as { v: number };
  return r.v;
}
