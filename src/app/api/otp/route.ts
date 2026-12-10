import { listAreas } from "@/lib/db";
import { parseDetails } from "@/lib/details";
import { parseHeroOptions } from "@/lib/heroes";
import { issueOtp } from "@/lib/otp";
import { parseSafe } from "@/lib/safe";
import { clientOf, HttpError, jsonError, normalizePhone } from "@/lib/util";

export const runtime = "nodejs";

/**
 * Step 1 of both flows: validate the form and text a code.
 * purpose "request": {text, area, phone} plus the optional category, urgency, needs, place (see lib/details.ts)
 * purpose "hero":    {nickname, area, phone} plus inPerson, byPhone, role, langs (see lib/heroes.ts)
 * purpose "login":   {phone} — sign in to see your requests
 * purpose "safe":    {name, area, status, message, phone} — an "I'm safe" check-in (see lib/safe.ts)
 */
export async function POST(req: Request) {
  try {
    const client = clientOf(req);
    const body = (await req.json()) as Record<string, unknown>;
    const purpose = String(body.purpose || "");
    const phone = normalizePhone(String(body.phone || ""));
    const area = String(body.area || "");
    if (!phone) throw new HttpError(400, "Enter a 7-digit Maldivian phone number.");
    if (purpose === "login") return Response.json(await issueOtp(phone, "login", {}, client));
    if (purpose === "safe") return Response.json(await issueOtp(phone, "safe", parseSafe(body), client));
    if (!listAreas().includes(area)) throw new HttpError(400, "Please choose your location.");

    if (purpose === "request") {
      const text = String(body.text || "").trim();
      if (text.length < 8) throw new HttpError(400, "Please describe what you need in a few more words.");
      if (text.length > 600) throw new HttpError(400, "Please keep it under 600 characters.");
      const details = parseDetails(body);
      return Response.json(await issueOtp(phone, "request", { text, area, ...details }, client));
    }
    if (purpose === "hero") {
      const nickname = String(body.nickname || "").trim().replace(/\s+/g, " ");
      if (nickname.length < 2 || nickname.length > 24) throw new HttpError(400, "Your nickname should be 2 to 24 characters.");
      const options = parseHeroOptions(body);
      return Response.json(await issueOtp(phone, "hero", { nickname, area, ...options }, client));
    }
    throw new HttpError(400, "Unknown purpose.");
  } catch (e) {
    return jsonError(e);
  }
}
