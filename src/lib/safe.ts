import { db, listAreas, now } from "./db";
import { HttpError, type Client } from "./util";

/**
 * "I'm safe" check-ins. A person confirms their own phone by SMS code and says they are safe (or need help),
 * with their name, island and an optional short message. Family find it by phone number only — never by
 * name — so you must already know someone to look them up. Lookups are limited per connection so nobody
 * can try number after number. Check-ins are deleted SAFE_KEEP_DAYS after their last update (0 keeps them).
 */
export const SAFE_STATUSES = ["safe", "help"] as const;
export type SafeStatus = (typeof SAFE_STATUSES)[number];
export const MESSAGE_MAX = 140;
export const LOOKUPS = { perHour: 20, perDay: 60 };

export type SafeInput = { name: string; area: string; status: SafeStatus; message: string };
export type CheckIn = SafeInput & { at: number };

export function parseSafe(body: Record<string, unknown>): SafeInput {
  const name = String(body.name ?? "").trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 40) throw new HttpError(400, "Please enter your name (2 to 40 characters).");
  const area = String(body.area ?? "");
  if (!listAreas().includes(area)) throw new HttpError(400, "Please choose your island or area from the list.");
  const status = String(body.status ?? "safe");
  if (!(SAFE_STATUSES as readonly string[]).includes(status)) throw new HttpError(400, "Please choose safe or need help.");
  const message = String(body.message ?? "").trim().replace(/\s+/g, " ");
  if (message.length > MESSAGE_MAX) throw new HttpError(400, "Please keep your message under 140 characters.");
  return { name, area, status: status as SafeStatus, message };
}

/** Save (or replace) this phone's check-in. */
export function saveCheckIn(phone: string, c: SafeInput) {
  db()
    .prepare(
      `INSERT INTO safe_checkins (phone, name, area, status, message, updated_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(phone) DO UPDATE SET name = excluded.name, area = excluded.area, status = excluded.status,
         message = excluded.message, updated_at = excluded.updated_at`,
    )
    .run(phone, c.name, c.area, c.status, c.message, now());
}

/** Look up a check-in by phone number, counting the lookup against this connection's limit. */
export function lookUp(phone: string, client: Client): CheckIn | null {
  const conn = db();
  const count = (ms: number) => (conn.prepare("SELECT COUNT(*) AS n FROM safe_lookups WHERE ip = ? AND at > ?").get(client.ip, now() - ms) as { n: number }).n;
  if (count(3600_000) >= LOOKUPS.perHour || count(86400_000) >= LOOKUPS.perDay)
    throw new HttpError(429, "Too many searches from this connection. Please try again later.");
  conn.prepare("INSERT INTO safe_lookups (ip, at) VALUES (?, ?)").run(client.ip, now());
  const row = conn.prepare("SELECT name, area, status, message, updated_at AS at FROM safe_checkins WHERE phone = ?").get(phone) as CheckIn | undefined;
  return row ?? null;
}

export function myCheckIn(phone: string): CheckIn | null {
  return (db().prepare("SELECT name, area, status, message, updated_at AS at FROM safe_checkins WHERE phone = ?").get(phone) as CheckIn | undefined) ?? null;
}

/** People marked safe per island (numbers only, never names), most first. */
export function safeTotals(limit = 12): { area: string; n: number }[] {
  return db().prepare("SELECT area, COUNT(*) AS n FROM safe_checkins WHERE status = 'safe' GROUP BY area ORDER BY n DESC, area LIMIT ?").all(limit) as { area: string; n: number }[];
}

/** Delete old check-ins and old lookup records. Called once a minute by the escalation timer. */
export function cleanUpSafe(t = now()) {
  const days = Number(process.env.SAFE_KEEP_DAYS ?? 30);
  const removed = Number.isFinite(days) && days > 0 ? db().prepare("DELETE FROM safe_checkins WHERE updated_at < ?").run(t - days * 86400_000).changes : 0;
  db().prepare("DELETE FROM safe_lookups WHERE at < ?").run(t - 86400_000);
  return removed;
}
