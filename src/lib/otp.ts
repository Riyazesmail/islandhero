import crypto from "node:crypto";
import { db, now } from "./db";
import { MsgOwlError, owlSendOtp, owlVerifyOtp } from "./msgowl";
import { sendSms, smsIsSimulated } from "./sms";
import { type Client, HttpError } from "./util";

/*
 * One-time codes for both flows (asking for help, joining as a Hero).
 *
 * OTP_PROVIDER=local (default): we make the 6-digit code, store only its HMAC, and text it with sendSms()
 *                               (console in development, or SMS_PROVIDER=msgowl in production).
 * OTP_PROVIDER=msgowl:          MessageOwl's OTP service makes, texts and checks the code
 *                               (https://otp.msgowl.com/send and /verify). We still keep our own record so the
 *                               form data, expiry, attempt limit and "used once" rules stay here.
 */

const TTL_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 5;

/*
 * Flood protection. Someone with a script can change the phone number on every call, and change address too,
 * so no single limit is enough. Every code has to pass all of these, and each one costs us an SMS, so the
 * last two are a hard ceiling on what an attack can spend whatever tricks it uses.
 */
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const env = (k: string, d: number) => (Number(process.env[k]) > 0 ? Number(process.env[k]) : d);
const LIMITS = {
  phoneGap: MIN,                                    // one code a minute to a number
  phone: [[3, 10 * MIN], [6, DAY]] as const,        // per phone number
  ip: [[5, 10 * MIN], [12, DAY]] as const,          // per client address
  net: [[10, 10 * MIN], [30, DAY]] as const,        // per network around that address
  all: [[env("OTP_MAX_PER_HOUR", 60), HOUR], [env("OTP_MAX_PER_DAY", 300), DAY]] as const, // everyone together
  wrongPerIp: [20, HOUR] as const,                  // wrong codes from one address
};
const MOBILE = /^\+960[79]\d{6}$/; // Maldivian mobiles (Dhiraagu 7…, Ooredoo 9…); landlines can't get SMS

const since = (col: "phone" | "ip" | "net" | null, val: string, ms: number) =>
  (col
    ? db().prepare(`SELECT COUNT(*) AS n, MAX(created_at) AS last FROM otps WHERE ${col} = ? AND created_at > ?`).get(val, now() - ms)
    : db().prepare("SELECT COUNT(*) AS n, MAX(created_at) AS last FROM otps WHERE created_at > ?").get(now() - ms)) as { n: number; last: number | null };

const wait = (ms: number) => (ms >= HOUR ? "later today" : ms > 2 * MIN ? `in ${Math.ceil(ms / MIN)} minutes` : "in a minute");

/** Throws if this code may not be sent. Synchronous on purpose: see reserve(). */
function checkLimits(phone: string, client: Client) {
  const deny = (why: string, msg: string): never => {
    console.warn(`[otp blocked] ${why} phone=${phone} ip=${client.ip}`);
    throw new HttpError(429, msg);
  };
  const p0 = since("phone", phone, LIMITS.phoneGap);
  if (p0.n) deny("phone-gap", "A code was just sent to this number. Please wait a minute before asking again.");
  for (const [max, ms] of LIMITS.phone) if (since("phone", phone, ms).n >= max) deny("phone", `Too many codes sent to this number. Please try again ${wait(ms)}.`);
  for (const [max, ms] of LIMITS.ip) if (since("ip", client.ip, ms).n >= max) deny("ip", `Too many codes asked for from this connection. Please try again ${wait(ms)}.`);
  for (const [max, ms] of LIMITS.net) if (since("net", client.net, ms).n >= max) deny("net", `Too many codes asked for from this network. Please try again ${wait(ms)}.`);
  for (const [max, ms] of LIMITS.all)
    if (since(null, "", ms).n >= max) deny("global", "IslandHero is very busy right now and has paused sending codes. If your life is in danger, call 102 (ambulance) or 119 (police).");
}

/** Wrong-code guessing from one address, across any number of codes. */
function checkGuessing(client: Client) {
  const [max, ms] = LIMITS.wrongPerIp;
  const n = (db().prepare("SELECT COUNT(*) AS n FROM otp_fails WHERE ip = ? AND at > ?").get(client.ip, now() - ms) as { n: number }).n;
  if (n >= max) {
    console.warn(`[otp blocked] guessing ip=${client.ip}`);
    throw new HttpError(429, "Too many wrong codes from this connection. Please try again in an hour.");
  }
}
const noteWrong = (client: Client) => db().prepare("INSERT INTO otp_fails (ip, at) VALUES (?, ?)").run(client.ip, now());

export type OtpPurpose = "request" | "hero" | "login" | "safe";
const provider = () => (process.env.OTP_PROVIDER === "msgowl" ? "msgowl" : "local");

const hash = (id: string, code: string) =>
  crypto.createHmac("sha256", process.env.OTP_SECRET || "dev-secret").update(`${id}:${code}`).digest("hex");

function gatewayError(e: unknown): never {
  console.error("[otp gateway]", e);
  if (e instanceof MsgOwlError && e.status === 429) throw new HttpError(429, "Too many codes are being sent right now. Please try again in a minute.");
  throw new HttpError(502, "We could not send the code just now. Please try again.");
}

/** Create a code, text it, and return its id. In development with simulated SMS, the code is returned too. */
export async function issueOtp(phone: string, purpose: OtpPurpose, payload: unknown, client: Client) {
  if (!MOBILE.test(phone)) throw new HttpError(400, "Enter a Maldivian mobile number (it starts with 7 or 9).");

  // Check every limit and write the row in one synchronous step, before any await. Node runs this without
  // interruption, so a burst of parallel calls can't all slip past the counts before the first one is recorded.
  const id = crypto.randomUUID();
  const code = provider() === "local" ? String(crypto.randomInt(100000, 1000000)) : "";
  db().transaction(() => {
    checkLimits(phone, client);
    db()
      .prepare(
        "INSERT INTO otps (id, phone, purpose, code_hash, payload, expires_at, created_at, provider, provider_ref, ip, net) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)",
      )
      .run(id, phone, purpose, code ? hash(id, code) : "", JSON.stringify(payload), now() + TTL_MS, now(), provider(), client.ip, client.net);
  })();
  const undo = () => db().prepare("DELETE FROM otps WHERE id = ?").run(id);

  if (provider() === "msgowl") {
    try {
      const ref = String((await owlSendOtp(phone)).id);
      db().prepare("UPDATE otps SET provider_ref = ? WHERE id = ?").run(ref, id);
    } catch (e) {
      undo();
      gatewayError(e);
    }
    return { otpId: id, devCode: undefined };
  }

  try {
    await sendSms(phone, `Your IslandHero code is ${code}. It expires in 5 minutes.`);
  } catch (e) {
    undo();
    gatewayError(e);
  }
  const showCode = smsIsSimulated() && process.env.NODE_ENV !== "production";
  return { otpId: id, devCode: showCode ? code : undefined };
}

type OtpRow = {
  id: string; phone: string; purpose: string; code_hash: string; payload: string;
  attempts: number; consumed: number; expires_at: number; provider: string; provider_ref: string | null;
};

/** Check a code. On success the OTP is consumed and its phone and payload are returned. */
export async function verifyOtp<T>(otpId: string, code: string, purpose: OtpPurpose, client: Client): Promise<{ phone: string; payload: T }> {
  checkGuessing(client);
  const row = db().prepare("SELECT * FROM otps WHERE id = ?").get(otpId) as OtpRow | undefined;
  if (!row || row.purpose !== purpose) throw new HttpError(400, "This code is not valid. Please ask for a new one.");
  if (row.consumed) throw new HttpError(400, "This code was already used.");
  if (row.expires_at < now()) throw new HttpError(400, "This code has expired. Please ask for a new one.");
  if (row.attempts >= MAX_ATTEMPTS) throw new HttpError(429, "Too many wrong tries. Please ask for a new code.");

  const clean = String(code).replace(/\D/g, "");
  if (clean.length !== 6) throw new HttpError(400, "Enter all 6 digits.");

  let ok: boolean;
  if (row.provider === "msgowl") {
    // count the try before asking the gateway, so the limit holds even if the call fails
    db().prepare("UPDATE otps SET attempts = attempts + 1 WHERE id = ?").run(row.id);
    try {
      ok = await owlVerifyOtp(row.phone, clean);
    } catch (e) {
      gatewayError(e);
    }
  } else {
    ok = crypto.timingSafeEqual(Buffer.from(hash(row.id, clean)), Buffer.from(row.code_hash));
    if (!ok) db().prepare("UPDATE otps SET attempts = attempts + 1 WHERE id = ?").run(row.id);
  }
  if (!ok) {
    noteWrong(client);
    throw new HttpError(400, "That code does not match. Try again.");
  }

  const claimed = db().prepare("UPDATE otps SET consumed = 1 WHERE id = ? AND consumed = 0").run(row.id);
  if (claimed.changes !== 1) throw new HttpError(400, "This code was already used.");
  return { phone: row.phone, payload: JSON.parse(row.payload) as T };
}
