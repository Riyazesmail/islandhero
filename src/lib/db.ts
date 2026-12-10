import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

import { AREA_DATA, type AreaOption } from "./areas-data";

/** Every selectable location: Malé City areas, all inhabited islands, all registered resorts (see areas-data.ts). */
export const AREAS = AREA_DATA.map((a) => a.name);

export type RequestRow = {
  id: number;
  code: string;
  text: string;
  category: string;
  category_by: "ai" | "keywords" | "person";
  area: string;
  phone: string;
  status: "open" | "accepted" | "done" | "cancelled";
  hero_id: number | null;
  created_at: number;
  accepted_at: number | null;
  done_at: number | null;
  /** "now" | "hours" | "today", or null when the person didn't say */
  urgency: string | null;
  /** who is with them, comma-separated (children,elderly,disabled,unwell); Telegram only */
  needs: string;
  /** house or landmark; sent only to the Hero who accepts */
  place: string;
  /** escalation steps already done (see lib/escalation.ts) */
  reminded_at: number | null;
  nudged_at: number | null;
  escalated_at: number | null;
  /** 0 normal · 1 posted during a red alert, in-person Heroes not alerted yet · 2 released after the storm eased */
  storm: number;
};

export type HeroRow = {
  id: number;
  nickname: string;
  area: string;
  phone: string;
  start_token: string;
  chat_id: string | null;
  linked_at: number | null;
  created_at: number;
  /** 1 = will go out and help on their island */
  in_person: number;
  /** 1 = helps by phone, from anywhere (still alerted during a red alert) */
  by_phone: number;
  /** self-declared: counsellor | doctor | nurse | psychologist | "" */
  role: string;
  /** languages they can help in by phone, comma-separated: dv,en */
  langs: string;
};

const SCHEMA = `
CREATE TABLE IF NOT EXISTS areas (
  name TEXT PRIMARY KEY,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS heroes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nickname TEXT NOT NULL,
  area TEXT NOT NULL REFERENCES areas(name),
  phone TEXT NOT NULL,
  start_token TEXT NOT NULL UNIQUE,
  chat_id TEXT UNIQUE,
  linked_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE,
  text TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Other',
  category_by TEXT NOT NULL DEFAULT 'keywords',
  area TEXT NOT NULL,
  phone TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  hero_id INTEGER REFERENCES heroes(id),
  created_at INTEGER NOT NULL,
  accepted_at INTEGER,
  done_at INTEGER
);
CREATE INDEX IF NOT EXISTS requests_status ON requests(status, created_at);
CREATE TABLE IF NOT EXISTS otps (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL,
  purpose TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  payload TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  consumed INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS otps_phone ON otps(phone, created_at);
CREATE INDEX IF NOT EXISTS otps_created ON otps(created_at);
-- wrong codes, per client address, to stop code guessing across many codes
CREATE TABLE IF NOT EXISTS otp_fails (ip TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS otp_fails_ip ON otp_fails(ip, at);
-- one row per Telegram alert we sent, so we can edit it later (taken / done)
CREATE TABLE IF NOT EXISTS notifications (
  request_id INTEGER NOT NULL REFERENCES requests(id),
  hero_id INTEGER NOT NULL REFERENCES heroes(id),
  chat_id TEXT NOT NULL,
  message_id INTEGER NOT NULL,
  PRIMARY KEY (request_id, hero_id)
);
CREATE TABLE IF NOT EXISTS declines (
  request_id INTEGER NOT NULL,
  hero_id INTEGER NOT NULL,
  PRIMARY KEY (request_id, hero_id)
);
-- the Telegram simulator's chat log (used only when TELEGRAM_BOT_TOKEN is empty)
CREATE TABLE IF NOT EXISTS dev_messages (
  message_id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id TEXT NOT NULL,
  text TEXT NOT NULL,
  buttons TEXT,
  created_at INTEGER NOT NULL,
  edited_at INTEGER
);
-- signed-in devices: one row per browser that verified a phone with an OTP (only a hash of the cookie is stored)
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  phone TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_phone ON sessions(phone);
CREATE INDEX IF NOT EXISTS requests_phone ON requests(phone, created_at);
-- weather alert shown across the site (set with npm run alert); only the newest uncleared row is shown
CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  level TEXT NOT NULL,
  message TEXT NOT NULL,
  shelters TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  cleared_at INTEGER
);
-- "I'm safe" check-ins: one per phone (the latest); found only by phone number, deleted after SAFE_KEEP_DAYS
CREATE TABLE IF NOT EXISTS safe_checkins (
  phone TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  area TEXT NOT NULL,
  status TEXT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS safe_area ON safe_checkins(area, status);
-- check-in lookups per client address, to stop people trying number after number
CREATE TABLE IF NOT EXISTS safe_lookups (ip TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS safe_lookups_ip ON safe_lookups(ip, at);
CREATE TABLE IF NOT EXISTS sms_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
`;

const g = globalThis as unknown as { __eheeDb?: Database.Database };

/** Bring databases made by earlier versions up to date (safe to run more than once). */
function migrate(conn: Database.Database) {
  conn.exec(SCHEMA); // every statement is IF NOT EXISTS, so this adds new tables and indexes only
  const otpCols = (conn.prepare("PRAGMA table_info(otps)").all() as { name: string }[]).map((c) => c.name);
  if (!otpCols.includes("provider")) conn.exec("ALTER TABLE otps ADD COLUMN provider TEXT NOT NULL DEFAULT 'local'");
  if (!otpCols.includes("provider_ref")) conn.exec("ALTER TABLE otps ADD COLUMN provider_ref TEXT");
  if (!otpCols.includes("ip")) conn.exec("ALTER TABLE otps ADD COLUMN ip TEXT NOT NULL DEFAULT ''");
  if (!otpCols.includes("net")) conn.exec("ALTER TABLE otps ADD COLUMN net TEXT NOT NULL DEFAULT ''");
  conn.exec("CREATE INDEX IF NOT EXISTS otps_ip ON otps(ip, created_at); CREATE INDEX IF NOT EXISTS otps_net ON otps(net, created_at);");
  const areaCols = (conn.prepare("PRAGMA table_info(areas)").all() as { name: string }[]).map((c) => c.name);
  const reqCols = (conn.prepare("PRAGMA table_info(requests)").all() as { name: string }[]).map((c) => c.name);
  if (!reqCols.includes("urgency")) conn.exec("ALTER TABLE requests ADD COLUMN urgency TEXT");
  if (!reqCols.includes("needs")) conn.exec("ALTER TABLE requests ADD COLUMN needs TEXT NOT NULL DEFAULT ''");
  if (!reqCols.includes("place")) conn.exec("ALTER TABLE requests ADD COLUMN place TEXT NOT NULL DEFAULT ''");
  for (const col of ["reminded_at", "nudged_at", "escalated_at"]) if (!reqCols.includes(col)) conn.exec(`ALTER TABLE requests ADD COLUMN ${col} INTEGER`);
  if (!reqCols.includes("storm")) conn.exec("ALTER TABLE requests ADD COLUMN storm INTEGER NOT NULL DEFAULT 0");
  const heroCols = (conn.prepare("PRAGMA table_info(heroes)").all() as { name: string }[]).map((c) => c.name);
  if (!heroCols.includes("in_person")) conn.exec("ALTER TABLE heroes ADD COLUMN in_person INTEGER NOT NULL DEFAULT 1");
  if (!heroCols.includes("by_phone")) conn.exec("ALTER TABLE heroes ADD COLUMN by_phone INTEGER NOT NULL DEFAULT 0");
  if (!heroCols.includes("role")) conn.exec("ALTER TABLE heroes ADD COLUMN role TEXT NOT NULL DEFAULT ''");
  if (!heroCols.includes("langs")) conn.exec("ALTER TABLE heroes ADD COLUMN langs TEXT NOT NULL DEFAULT ''");
  if (!areaCols.includes("kind")) conn.exec("ALTER TABLE areas ADD COLUMN kind TEXT NOT NULL DEFAULT 'island'");
  if (!areaCols.includes("atoll")) conn.exec("ALTER TABLE areas ADD COLUMN atoll TEXT NOT NULL DEFAULT ''");
  if (!areaCols.includes("keywords")) conn.exec("ALTER TABLE areas ADD COLUMN keywords TEXT NOT NULL DEFAULT ''");
  syncAreas(conn);
}

/** Names used by the first version, mapped to the official list. */
const RENAMED: Record<string, string> = {
  Villimalé: "Vilimalé",
  Vaikaradhoo: "HDh. Vaikaradhoo",
  Kulhudhuffushi: "HDh. Kulhudhuffushi",
  "Addu City": "S. Hithadhoo",
};

/** Make the areas table match areas-data.ts: add/refresh every entry, move old names over, drop unused leftovers. */
function syncAreas(conn: Database.Database) {
  const upsert = conn.prepare(
    `INSERT INTO areas (name, sort, kind, atoll, keywords) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(name) DO UPDATE SET sort = excluded.sort, kind = excluded.kind, atoll = excluded.atoll, keywords = excluded.keywords`,
  );
  conn.transaction(() => {
    AREA_DATA.forEach((a, i) => upsert.run(a.name, i, a.kind, a.atoll, a.keywords));
    for (const [from, to] of Object.entries(RENAMED)) {
      conn.prepare("UPDATE heroes SET area = ? WHERE area = ?").run(to, from);
      conn.prepare("UPDATE requests SET area = ? WHERE area = ?").run(to, from);
    }
    const keep = new Set(AREA_DATA.map((a) => a.name));
    const used = conn.prepare("SELECT 1 FROM heroes WHERE area = ? UNION SELECT 1 FROM requests WHERE area = ?");
    for (const { name } of conn.prepare("SELECT name FROM areas").all() as { name: string }[]) {
      if (!keep.has(name) && !used.get(name, name)) conn.prepare("DELETE FROM areas WHERE name = ?").run(name);
    }
  })();
}
let migrated = false;

export function db(): Database.Database {
  if (g.__eheeDb) {
    // a dev-server reload keeps the old connection: make sure it has the latest columns
    if (!migrated) { migrate(g.__eheeDb); migrated = true; }
    return g.__eheeDb;
  }
  const file = path.resolve(process.env.DATABASE_PATH || "./data/ehee.db");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const conn = new Database(file);
  conn.pragma("journal_mode = WAL");
  conn.pragma("foreign_keys = ON");
  conn.pragma("busy_timeout = 5000");
  conn.exec(SCHEMA);
  migrate(conn);
  migrated = true;
  g.__eheeDb = conn;
  return conn;
}

/** Locations with their kind, atoll and search words — for the island picker. */
export function listAreaOptions(): AreaOption[] {
  return db().prepare("SELECT name, kind, atoll, keywords FROM areas ORDER BY sort, name").all() as AreaOption[];
}

export function listAreas(): string[] {
  return (db().prepare("SELECT name FROM areas ORDER BY sort, name").all() as { name: string }[]).map((r) => r.name);
}

export function getRequest(id: number): RequestRow | undefined {
  return db().prepare("SELECT * FROM requests WHERE id = ?").get(id) as RequestRow | undefined;
}

export function getHero(id: number): HeroRow | undefined {
  return db().prepare("SELECT * FROM heroes WHERE id = ?").get(id) as HeroRow | undefined;
}

export const now = () => Date.now();
