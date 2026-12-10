import AskForm from "@/components/AskForm";
import Feed from "@/components/Feed";
import HeroNetwork from "@/components/HeroNetwork";
import JoinHero from "@/components/JoinHero";
import { activeAlert } from "@/lib/alert";
import { listAreaOptions } from "@/lib/db";
import { getDict } from "@/lib/i18n/server";
import { listPublicRequests, networkData } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function Home() {
  const areas = listAreaOptions();
  const t = await getDict();
  const h = t.home;
  return (
    <main>
      {/* 1. Ask for help — always the first thing on the screen */}
      <section className="band askb" id="ask">
        <div className="askw">
          <h1>{h.h1}</h1>
          <p className="muted">{h.lead}</p>
          <AskForm areas={areas} red={activeAlert()?.level === "red"} />
          <p className="safe-link"><a href="/safe">✅ {t.safe.homeLink} →</a></p>
          <p className="sos">
            {t.sos.first} <b>{t.sos.ambulance}</b> · <b>{t.sos.fire}</b> · <b>{t.sos.police}</b> · <b>{t.sos.coast}</b>
          </p>
        </div>
      </section>

      {/* 2. The Hero network */}
      <section className="band" id="network">
        <div className="wrap netb">
          <div>
            <h2>{h.netH}</h2>
            <p className="muted" style={{ fontSize: 18 }}>{h.netP}</p>
          </div>
          <HeroNetwork initial={networkData()} />
        </div>
      </section>

      {/* 3. Live requests */}
      <section className="band alt" id="requests">
        <div className="wrap">
          <div className="sec-h">
            <div>
              <h2>{h.liveH}</h2>
              <p className="muted" style={{ margin: "6px 0 0" }}>{h.liveP}</p>
            </div>
          </div>
          <Feed initial={listPublicRequests(30)} />
        </div>
      </section>

      {/* 4. Join as a Hero */}
      <section className="band" id="join">
        <div className="wrap join">
          <div>
            <h2>{h.joinH}</h2>
            <p className="muted" style={{ fontSize: 18 }}>{h.joinP}</p>
            <p><a className="btn ghost" href="/hero">{h.why}</a></p>
            <ul className="why">
              {[h.why1, h.why2, h.why3].map(([title, body], i) => (
                <li key={title}><span className="ic">{i + 1}</span><span><b>{title}</b><span className="muted">{body}</span></span></li>
              ))}
            </ul>
          </div>
          <JoinHero areas={areas} />
        </div>
      </section>

      <section className="band alt" id="how">
        <div className="wrap">
          <h2 style={{ marginBottom: 24 }}>{h.howH}</h2>
          <div className="how">
            {h.how.map(([title, body]) => (
              <div key={title}><b>{title}</b><span className="muted">{body}</span></div>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
