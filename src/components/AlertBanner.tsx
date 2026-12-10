import { activeAlert } from "@/lib/alert";
import { getDict } from "@/lib/i18n/server";

const MV_TIME = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Indian/Maldives", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
});

/**
 * Weather alert strip at the top of every page. Hidden when no alert is set (see scripts/alert.ts).
 * The message itself is shown exactly as the admin typed it, so it can be written in English, Dhivehi or both.
 */
export default async function AlertBanner() {
  const a = activeAlert();
  if (!a) return null;
  const t = await getDict();
  return (
    <div className={`alertbar a-${a.level}`} role="alert">
      <div className="in">
        <p className="ab-lvl"><b>{t.alert.levels[a.level]}</b> <span>· {t.alert.updated} <bdi>{MV_TIME.format(a.createdAt)}</bdi></span></p>
        <p className="ab-msg" dir="auto">{a.message}</p>
        {a.shelters && <p className="ab-shel"><b>{t.alert.shelters}</b> <bdi>{a.shelters}</bdi></p>}
        <p className="ab-safe"><a href="/safe">✅ {t.alert.safeLink}</a></p>
        <p className="ab-src">
          {t.alert.official} <a href="https://www.meteorology.gov.mv" target="_blank" rel="noopener noreferrer">{t.alert.met}</a>
          {" · "}<a href="https://ndma.gov.mv" target="_blank" rel="noopener noreferrer">{t.alert.ndma}</a>
          {" · "}{t.alert.danger} <a href="tel:119">119</a> {t.alert.or} <a href="tel:191">191</a>
        </p>
      </div>
    </div>
  );
}
