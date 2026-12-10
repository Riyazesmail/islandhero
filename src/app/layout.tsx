import type { Metadata, Viewport } from "next";
import Link from "next/link";
import AlertBanner from "@/components/AlertBanner";
import { LangProvider, LangSwitch } from "@/components/Lang";
import { dirOf } from "@/lib/i18n";
import { getDict, getLang } from "@/lib/i18n/server";
import "./globals.css";

// every page reads the live weather alert and the language cookie, so nothing is pre-rendered at build time
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getDict();
  return { title: t.meta.title, description: t.meta.description };
}

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#d7263d" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = await getLang();
  const t = await getDict();
  return (
    <html lang={lang} dir={dirOf(lang)}>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* Latin text. Dhivehi uses Faruma from the device, or Noto Sans Thaana served from /fonts (see globals.css) */}
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
      </head>
      <body>
        <LangProvider lang={lang}>
          <AlertBanner />
          <header className="top">
            <div className="in">
              <Link className="logo" href="/" dir="ltr">
                <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">
                  <circle cx="15" cy="15" r="15" fill="currentColor" />
                  <path d="M8 16l5 5 9-11" stroke="#fff" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                IslandHero
              </Link>
              <nav>
                <a className="cta" href="/#ask">{t.nav.ask}</a>
                <a href="/me">{t.nav.mine}</a>
                <a className="hide-sm" href="/#requests">{t.nav.live}</a>
                <a className="hide-sm" href="/safe">{t.nav.safe}</a>
                <a href="/hero">{t.nav.hero}</a>
              </nav>
              <LangSwitch />
            </div>
          </header>
          {children}
          <footer className="band foot-band">
            <div className="wrap">
              <b>IslandHero</b> · {t.footer.line}
              <nav className="foot-links" aria-label={t.footer.navLabel}>
                <a href="/safe">{t.footer.safe}</a>
                <a href="/about">{t.footer.about}</a>
                <a href="/privacy">{t.footer.privacy}</a>
                <a href="https://github.com/Adamwaheed/islandhero">{t.footer.source}</a>
              </nav>
            </div>
          </footer>
        </LangProvider>
      </body>
    </html>
  );
}
