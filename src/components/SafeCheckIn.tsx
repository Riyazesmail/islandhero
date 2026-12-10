"use client";
import { useEffect, useState } from "react";
import type { AreaOption } from "@/lib/areas-data";
import { api } from "@/lib/client";
import IslandPicker from "./IslandPicker";
import { useT } from "./Lang";
import OtpInput from "./OtpInput";

type CheckIn = { name: string; area: string; status: string; message: string; at: number };
const MV = new Intl.DateTimeFormat("en-GB", { timeZone: "Indian/Maldives", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** One check-in, as family see it. */
export function CheckInCard({ c }: { c: CheckIn }) {
  const t = useT().safe;
  return (
    <div className={`checkin s-${c.status}`}>
      <p className="ci-status">{c.status === "safe" ? "✅" : "🆘"} <b>{t.marked[c.status]}</b> · <span className="muted">{t.updated} <bdi>{MV.format(c.at)}</bdi></span></p>
      <p className="ci-name"><bdi>{c.name}</bdi> · <bdi>{c.area}</bdi></p>
      {c.message && <p className="ci-msg" dir="auto">“{c.message}”</p>}
    </div>
  );
}

/** "Mark yourself safe": name, island, safe / need help, optional message, confirmed by SMS code. */
export function MarkSafe({ areas }: { areas: AreaOption[] }) {
  const T = useT();
  const t = T.safe;
  const [name, setName] = useState("");
  const [area, setArea] = useState("");
  const [status, setStatus] = useState("safe");
  const [message, setMessage] = useState("");
  const [phone, setPhone] = useState("");
  const [signedIn, setSignedIn] = useState(false);
  const [mine, setMine] = useState<CheckIn | null>(null);
  const [step, setStep] = useState<"form" | "otp" | "saved">("form");
  const [otpId, setOtpId] = useState("");
  const [devCode, setDevCode] = useState<string | undefined>();
  const [otpReset, setOtpReset] = useState(0);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  // signed in already? show and prefill their current check-in
  useEffect(() => {
    api<{ checkIn: CheckIn | null; signedIn: boolean }>("/api/safe?mine=1").then((d) => {
      setSignedIn(d.signedIn);
      if (d.checkIn) { setMine(d.checkIn); setName(d.checkIn.name); setArea(d.checkIn.area); setStatus(d.checkIn.status); setMessage(d.checkIn.message); }
    }).catch(() => {});
  }, []);

  const body = { name, area, status, message };
  const done = (c: CheckIn) => { setMine(c); setStep("saved"); };
  const send = async () => {
    setErr("");
    // the name is checked by the server, whose message is shown in the page language
    if (!area) return setErr(T.ask.errArea);
    setBusy(true);
    try {
      if (signedIn) {
        done((await api<{ checkIn: CheckIn }>("/api/safe", body)).checkIn);
      } else {
        const r = await api<{ otpId: string; devCode?: string }>("/api/otp", { purpose: "safe", phone, ...body });
        setOtpId(r.otpId); setDevCode(r.devCode); setStep("otp");
      }
    } catch (e) {
      const msg = (e as Error).message;
      if (/verify your phone/i.test(msg)) setSignedIn(false);
      setErr(msg);
    } finally { setBusy(false); }
  };
  const verify = async (code: string) => {
    setErr(""); setBusy(true);
    try { done((await api<{ checkIn: CheckIn }>("/api/safe", { otpId, code })).checkIn); setSignedIn(true); }
    catch (e) { setErr((e as Error).message); setOtpReset((n) => n + 1); }
    finally { setBusy(false); }
  };

  if (step === "otp")
    return (
      <div className="card strong pane">
        <h2 className="h3">{T.ask.codeH}</h2>
        <p className="muted small">{t.codeP(phone)}</p>
        {devCode && <p className="devcode">{T.common.devCode} <b>{devCode}</b></p>}
        <OtpInput onComplete={verify} disabled={busy} resetKey={otpReset} />
        <div className="err">{err}</div>
        <div className="row">
          <button className="btn ghost" onClick={() => setStep("form")}>{T.join.change}</button>
          <button className="btn ghost" disabled={busy} onClick={send}>{T.common.resend}</button>
        </div>
      </div>
    );

  return (
    <div className="card strong pane">
      <h2 className="h3">{t.markH}</h2>
      {mine && (
        <div className="mine">
          <p className="lbl">{t.yours}</p>
          <CheckInCard c={mine} />
          {step === "saved" && <p className="small ok-note" role="status">{t.saved}</p>}
          {mine.status === "help" && <p><a className="btn" href="/#ask">{t.needHelpNow}</a></p>}
        </div>
      )}
      <fieldset className="field helpways">
        <legend className="lbl">{t.statusH}</legend>
        <div className="chips">
          {(["safe", "help"] as const).map((s) => (
            <label key={s} className={`chip st-${s}`}>
              <input type="radio" name="safe-status" checked={status === s} onChange={() => setStatus(s)} />
              {s === "safe" ? "✅" : "🆘"} {s === "safe" ? t.safe : t.help}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="field"><span className="lbl">{t.name}</span>
        <input maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder={t.namePh} dir="auto" autoComplete="name" />
      </label>
      <div className="field"><label className="lbl" htmlFor="safe-area">{T.ask.where}</label>
        <IslandPicker id="safe-area" variant="boxed" options={areas} value={area} onChange={setArea} />
      </div>
      <label className="field"><span className="lbl">{t.msg} <span className="opt">{T.ask.optional}</span></span>
        <input maxLength={140} value={message} onChange={(e) => setMessage(e.target.value)} placeholder={t.msgPh} dir="auto" />
        <span className="small muted">{t.msgHint}</span>
      </label>
      {!signedIn && (
        <label className="field"><span className="lbl">{T.ask.yourPhone}</span>
          <input inputMode="tel" autoComplete="tel" placeholder={T.common.phonePh} dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>
      )}
      <div className="err">{err}</div>
      <button className="btn block teal" disabled={busy} onClick={send}>
        {busy ? T.common.sending : mine ? t.update : t.send}
      </button>
    </div>
  );
}

/** "Check on someone": look up by phone number only. */
export function FindSafe() {
  const T = useT();
  const t = T.safe;
  const [phone, setPhone] = useState("");
  const [res, setRes] = useState<{ found: boolean; checkIn?: CheckIn } | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const find = async () => {
    setErr(""); setRes(null); setBusy(true);
    try { setRes(await api(`/api/safe?phone=${encodeURIComponent(phone)}`)); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <div className="card pane">
      <h2 className="h3">{t.findH}</h2>
      <p className="muted small">{t.findP}</p>
      <div className="findrow">
        <input inputMode="tel" placeholder={T.common.phonePh} dir="ltr" value={phone} aria-label={T.common.phone}
          onChange={(e) => setPhone(e.target.value)} onKeyDown={(e) => e.key === "Enter" && find()} />
        <button className="btn" disabled={busy} onClick={find}>{busy ? T.common.loading : t.find}</button>
      </div>
      <div className="err">{err}</div>
      <div aria-live="polite">
        {res && (res.found && res.checkIn ? <CheckInCard c={res.checkIn} /> : <p className="notfound">{t.notFound}</p>)}
      </div>
    </div>
  );
}
