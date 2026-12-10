import { isRed, releaseHeld, remindHeroes } from "./bot";
import { db, now, type RequestRow } from "./db";
import { cleanUpSafe } from "./safe";
import { sendSmsSafe } from "./sms";
import { sendMessage } from "./telegram";
import { escapeHtml as e, prettyPhone } from "./util";

/**
 * Makes sure no request is left waiting. Every minute, for requests nobody has accepted yet:
 *   after ESCALATE_REMIND_MIN (10)  → a "still waiting" reminder to the Heroes who got it
 *   after ESCALATE_SMS_MIN (15)     → an SMS to the person: no Hero yet, call 102 or 119 if it's serious
 *   after ESCALATE_COORD_MIN (20)   → the request, with phone and place, to the coordinator chat (ESCALATION_CHAT_ID)
 * It also sends held requests to in-person Heroes once a red warning drops (see releaseHeld).
 * Each step happens once per request; the timestamps are kept on the request.
 */
const minutes = (name: string, fallback: number) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
};
export const settings = () => ({
  remind: minutes("ESCALATE_REMIND_MIN", 10),
  sms: minutes("ESCALATE_SMS_MIN", 15),
  coord: minutes("ESCALATE_COORD_MIN", 20),
  chat: process.env.ESCALATION_CHAT_ID || "",
});

const MAX_AGE = 24 * 3600_000; // older requests are left alone

/** Send the request to the coordinator chat, if one is set. Returns true if it was sent. */
export async function toCoordinator(r: RequestRow, why: string): Promise<boolean> {
  const { chat } = settings();
  if (!chat) return false;
  const waited = Math.round((now() - r.created_at) / 60000);
  await sendMessage(
    chat,
    `🆘 <b>${e(r.code)} needs a coordinator</b> — ${e(why)}\n` +
      `${e(r.category)} · ${e(r.area)} · waiting ${waited} min${r.urgency ? ` · urgency: ${e(r.urgency)}` : ""}\n` +
      `Contact: <b>${e(prettyPhone(r.phone))}</b>\n` +
      (r.place ? `House or landmark: ${e(r.place)}\n` : "") +
      (r.needs ? `With them: ${e(r.needs.replaceAll(",", ", "))}\n` : "") +
      `\n${e(r.text)}`,
  );
  return true;
}

/** One pass over open requests. Exported so tests can run it with a chosen clock. */
export async function escalateOnce(t = now()) {
  const s = settings();
  const done = { reminded: 0, nudged: 0, escalated: 0, released: await releaseHeld(), safeDeleted: cleanUpSafe(t) };
  const open = db().prepare("SELECT * FROM requests WHERE status = 'open' AND code IS NOT NULL AND created_at > ?").all(t - MAX_AGE) as RequestRow[];
  for (const r of open) {
    const age = t - r.created_at;
    try {
      if (!r.reminded_at && age >= s.remind * 60000) {
        db().prepare("UPDATE requests SET reminded_at = ? WHERE id = ?").run(t, r.id);
        done.reminded += await remindHeroes(r, Math.round(age / 60000));
      }
      if (!r.nudged_at && age >= s.sms * 60000) {
        db().prepare("UPDATE requests SET nudged_at = ? WHERE id = ?").run(t, r.id);
        await sendSmsSafe(r.phone, `IslandHero: no Hero has accepted your request ${r.code} yet. We are still trying. If it is serious, call 102 (ambulance) or 119 (police) now.`);
        done.nudged++;
      }
      if (!r.escalated_at && age >= s.coord * 60000) {
        db().prepare("UPDATE requests SET escalated_at = ? WHERE id = ?").run(t, r.id);
        if (await toCoordinator(r, `no Hero accepted in ${Math.round(age / 60000)} minutes${isRed() ? " (red warning)" : ""}`)) done.escalated++;
      }
    } catch (err) {
      console.warn(`[escalation] ${r.code} failed`, err);
    }
  }
  return done;
}

const g = globalThis as unknown as { __eheeEscalation?: ReturnType<typeof setInterval> };

/** Start the once-a-minute check (once per server process). */
export function startEscalation() {
  if (g.__eheeEscalation) return;
  g.__eheeEscalation = setInterval(() => {
    escalateOnce().catch((err) => console.warn("[escalation] pass failed", err));
  }, 60_000);
  console.log("[escalation] checking open requests every minute");
}

