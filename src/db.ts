import { DatabaseSync } from 'node:sqlite';

export type DB = DatabaseSync;

export function openDb(file: string): DB {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS events(
      id INTEGER PRIMARY KEY, ts TEXT NOT NULL DEFAULT (datetime('now')),
      kind TEXT NOT NULL, ref TEXT, data TEXT);
    CREATE TABLE IF NOT EXISTS jobs(
      id INTEGER PRIMARY KEY, created TEXT NOT NULL DEFAULT (datetime('now')),
      goal TEXT, name TEXT NOT NULL, station TEXT NOT NULL, file TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',  -- queued | running | done | failed | cancelled
      started TEXT, finished TEXT, result TEXT);
    CREATE TABLE IF NOT EXISTS orders(
      id INTEGER PRIMARY KEY, created TEXT NOT NULL DEFAULT (datetime('now')),
      goal TEXT, vendor TEXT NOT NULL, category TEXT NOT NULL, items TEXT NOT NULL,
      total_cents INTEGER NOT NULL, tier TEXT NOT NULL,
      status TEXT NOT NULL,  -- pending_approval | pending_veto | approved | placed | denied | rejected
      reason TEXT, decided TEXT);
    CREATE TABLE IF NOT EXISTS ledger(
      id INTEGER PRIMARY KEY, ts TEXT NOT NULL DEFAULT (datetime('now')),
      kind TEXT NOT NULL CHECK (kind IN ('income','expense','topup')),
      amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
      source TEXT, memo TEXT, ref TEXT);
    CREATE TABLE IF NOT EXISTS capability_state(
      id TEXT PRIMARY KEY, status TEXT NOT NULL, metrics TEXT,
      updated TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT);
  `);
  return db;
}

export function logEvent(db: DB, kind: string, ref: string | null = null, data: unknown = null): void {
  db.prepare('INSERT INTO events(kind, ref, data) VALUES (?, ?, ?)').run(
    kind, ref, data == null ? null : JSON.stringify(data));
}

export function kvGet(db: DB, k: string): string | undefined {
  const row = db.prepare('SELECT v FROM kv WHERE k = ?').get(k) as { v: string } | undefined;
  return row?.v;
}

export function kvSet(db: DB, k: string, v: string): void {
  db.prepare('INSERT INTO kv(k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, v);
}
