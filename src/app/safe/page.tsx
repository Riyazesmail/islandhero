import type { Metadata } from "next";
import { FindSafe, MarkSafe } from "@/components/SafeCheckIn";
import { listAreaOptions } from "@/lib/db";
import { getDict } from "@/lib/i18n/server";
import { safeTotals } from "@/lib/safe";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = (await getDict()).safe;
  return { title: t.metaTitle, description: t.metaDesc };
}

export default async function SafePage() {
  const T = await getDict();
  const t = T.safe;
  const totals = safeTotals();
  const days = Number(process.env.SAFE_KEEP_DAYS ?? 30);
  return (
    <main className="band askb">
      <div className="wrap safe">
        <header className="safe-h">
          <h1>{t.h1}</h1>
          <p className="muted">{t.lead}</p>
        </header>
        <div className="safe-grid">
          <MarkSafe areas={listAreaOptions()} />
          <div className="safe-side">
            <FindSafe />
            <section className="card pane">
              <h2 className="h3">{t.totalsH}</h2>
              {totals.length ? (
                <ul className="totals">{totals.map((x) => <li key={x.area}><bdi>{x.area}</bdi><b>{x.n}</b></li>)}</ul>
              ) : <p className="muted small">{t.totalsNone}</p>}
            </section>
          </div>
        </div>
        <p className="sos">{T.sos.first} <b>{T.sos.ambulance}</b> · <b>{T.sos.fire}</b> · <b>{T.sos.police}</b> · <b>{T.sos.coast}</b></p>
        {Number.isFinite(days) && days > 0 && <p className="small muted" style={{ textAlign: "center" }}>{t.deleted(days)} <a href="/privacy">{T.footer.privacy}</a></p>}
      </div>
    </main>
  );
}
