import type { Metadata } from "next";
import { getDict } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDict();
  return { title: t.privacy.metaTitle, description: t.privacy.lead };
}

/** Pairs of [bold label, rest of the sentence] as a list. */
const Items = ({ rows }: { rows: string[][] }) => (
  <ul>{rows.map(([label, text]) => <li key={label}><b>{label}</b> {text}</li>)}</ul>
);

export default async function PrivacyPage() {
  const t = (await getDict()).privacy;
  const email = process.env.CONTACT_EMAIL;
  return (
    <main className="band">
      <article className="wrap prose">
        <h1>{t.h}</h1>
        <p className="lead">{t.lead}</p>

        <h2>{t.askH}</h2>
        <Items rows={t.ask} />
        <p>{t.askNote}</p>

        <h2>{t.heroH}</h2>
        <Items rows={t.hero} />

        <h2>{t.otherH}</h2>
        <Items rows={t.other} />

        <h2>{t.safeH}</h2>
        <Items rows={t.safe} />

        <h2>{t.servicesH}</h2>
        <Items rows={t.services} />

        <h2>{t.removeH}</h2>
        <p>
          {t.removeP}{" "}
          {email ? <>{t.removeEmail}: <a href={`mailto:${email}`} dir="ltr">{email}</a></> : <a href="https://github.com/Adamwaheed/islandhero">{t.removeProject}</a>}
        </p>

        <h2>{t.notH}</h2>
        <p>{t.notP}</p>
      </article>
    </main>
  );
}
