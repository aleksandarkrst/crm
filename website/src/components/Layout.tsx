import { useEffect, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { CONTACT_EMAIL, PRIVACY_URL } from '../appLinks';
import type { Lang } from '../content/copy';
import { useDocumentHead } from '../head';
import { useLang } from '../lang';
import { LANG_COOKIE, LANG_COOKIE_MAX_AGE } from '../langDetect';
import { HTML_LANG, localize } from '../routes';
import { DemoLink } from './DemoLink';
import { Glyph, Wordmark } from './glyphs';

/**
 * EN | SR: links to this same page in the other language (the URL carries the language). The
 * query string and the #section go along, so ?utm_* survives a switch on /demo before booking.
 * A click also remembers the choice in a cookie, which the Pages Function (functions/_middleware.ts)
 * puts before detecting the language, so a Serbian visitor who picks English stays in English.
 */
function rememberLang(lang: Lang) {
  document.cookie = `${LANG_COOKIE}=${lang}; Max-Age=${LANG_COOKIE_MAX_AGE}; Path=/; SameSite=Lax; Secure`;
}

function LangSwitch() {
  const { lang, t } = useLang();
  const { pathname, search, hash } = useLocation();
  const pill = (to: Lang, label: string) => (
    <Link to={localize(pathname, to) + search + hash} hrefLang={HTML_LANG[to]} className={lang === to ? 'on' : undefined}
      aria-current={lang === to ? 'true' : undefined} onClick={() => rememberLang(to)}>{label}</Link>
  );
  return <span className="lang" role="group" aria-label={t.langLabel}>{pill('en', 'EN')}{pill('sr', 'SR')}</span>;
}

/** Product, How it works and Modules are sections of the home page (see ScrollManager). */
function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const { t, loc } = useLang();
  return (
    <>
      <Link to={loc('/#product')} onClick={onNavigate}>{t.navProduct}</Link>
      <Link to={loc('/#how')} onClick={onNavigate}>{t.navHow}</Link>
      <Link to={loc('/#modules')} onClick={onNavigate}>{t.navModules}</Link>
      <Link to={loc('/blog')} onClick={onNavigate}>{t.navBlog}</Link>
    </>
  );
}

function Header() {
  const { t, loc } = useLang();
  const { pathname } = useLocation();
  const [menu, setMenu] = useState(false);
  useEffect(() => setMenu(false), [pathname]);
  const close = () => setMenu(false);
  return (
    <div className="nav-wrap">
      <header className="glass nav">
        <Link to={loc('/')} className="nav-logo" aria-label="Pultly"><Wordmark /></Link>
        <nav className="links wide-only" aria-label={t.mainNav}><NavLinks /></nav>
        <div className="right">
          <span className="wide-only"><LangSwitch /></span>
          <DemoLink className="btn dark sm" />
          <button type="button" className="btn ghost sm menu-btn" aria-label={t.menu} aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
            <Glyph name={menu ? 'close' : 'menu'} size={22} />
          </button>
        </div>
      </header>
      {menu && (
        <div className="glass mobile-menu">
          <nav aria-label={t.mainNav}><NavLinks onNavigate={close} /></nav>
          <div className="mobile-menu-row">
            <LangSwitch />
          </div>
        </div>
      )}
    </div>
  );
}

function Footer() {
  const { t, loc } = useLang();
  return (
    <footer className="in footer">
      <div className="foot">
        <div className="foot-brand">
          <Link to={loc('/')} aria-label="Pultly"><Wordmark height={28} /></Link>
          <p className="p">{t.footTag}</p>
        </div>
        <div>
          <h4>{t.footProduct}</h4>
          <Link to={loc('/#how')}>{t.navHow}</Link>
          <Link to={loc('/#modules')}>{t.navModules}</Link>
          <Link to={loc('/blog')}>{t.navBlog}</Link>
        </div>
        <div>
          <h4>{t.footCompany}</h4>
          <DemoLink className="" />
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
        </div>
        <div>
          <h4>{t.footLegal}</h4>
          <a href={PRIVACY_URL}>{t.privacy}</a>
        </div>
      </div>
      <div className="legal">
        <span>© {__BUILD_YEAR__} Simplicity Labs</span>
        <span className="grow"><LangSwitch /></span>
      </div>
    </footer>
  );
}

/** Every page: the soft colour blobs, the glass nav and the footer around it. */
export function SiteLayout() {
  useDocumentHead();
  return (
    <div className="page">
      <div className="blob" style={{ width: 700, height: 520, left: -160, top: -120, background: 'rgba(198,241,106,.45)' }} />
      <div className="blob" style={{ width: 640, height: 560, right: -200, top: 160, background: 'rgba(47,122,94,.25)' }} />
      <Header />
      <Outlet />
      <Footer />
    </div>
  );
}

/**
 * On every navigation: scroll to the #section the link names (below the sticky nav),
 * otherwise to the top.
 */
export function ScrollManager() {
  const { hash, key } = useLocation();
  useEffect(() => {
    if (!hash) { window.scrollTo(0, 0); return; }
    const timer = setTimeout(() => {
      const el = document.getElementById(hash.slice(1));
      if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 96, behavior: 'smooth' });
    }, 60);
    return () => clearTimeout(timer);
  }, [hash, key]);
  return null;
}
