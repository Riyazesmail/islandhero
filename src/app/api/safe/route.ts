import { verifyOtp } from "@/lib/otp";
import { lookUp, myCheckIn, parseSafe, saveCheckIn, safeTotals } from "@/lib/safe";
import { sessionPhone, startSession } from "@/lib/session";
import { clientOf, HttpError, jsonError, normalizePhone } from "@/lib/util";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET ?phone=7771234  → that number's check-in, or {found:false}   (limited per connection)
 * GET ?mine=1         → the signed-in phone's own check-in
 * GET                 → people marked safe per island (numbers only)
 * The phone number itself is never returned.
 */
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    if (url.searchParams.has("phone")) {
      const phone = normalizePhone(url.searchParams.get("phone") || "");
      if (!phone) throw new HttpError(400, "Enter a 7-digit Maldivian phone number.");
      const c = lookUp(phone, clientOf(req));
      return Response.json(c ? { found: true, checkIn: c } : { found: false });
    }
    if (url.searchParams.has("mine")) {
      const phone = await sessionPhone();
      return Response.json({ checkIn: phone ? myCheckIn(phone) : null, signedIn: !!phone });
    }
    return Response.json({ totals: safeTotals() });
  } catch (e) {
    return jsonError(e);
  }
}

/**
 * Save a check-in, either
 *  - {otpId, code}: first time on this device — the code was sent by /api/otp with purpose "safe"; or
 *  - {name, area, status, message}: already signed in on this device.
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as Record<string, unknown>;
    let phone: string;
    let input;
    if (body.otpId) {
      const v = await verifyOtp<Record<string, unknown>>(String(body.otpId), String(body.code || ""), "safe", clientOf(req));
      phone = v.phone;
      input = parseSafe(v.payload);
      await startSession(phone);
    } else {
      const signedIn = await sessionPhone();
      if (!signedIn) throw new HttpError(401, "Please verify your phone first.");
      phone = signedIn;
      input = parseSafe(body);
    }
    saveCheckIn(phone, input);
    return Response.json({ ok: true, checkIn: myCheckIn(phone) });
  } catch (e) {
    return jsonError(e);
  }
}
