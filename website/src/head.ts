import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { HTML_LANG, headFor } from './routes';

function setMeta(name: string, content: string | null) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
  if (content === null) { el?.remove(); return; }
  if (!el) { el = document.createElement('meta'); el.name = name; document.head.appendChild(el); }
  el.content = content;
}

/**
 * Keeps <html lang>, the title, the description, the canonical and the hreflang links in step with
 * the page after client-side navigation. The first page arrives with them already prerendered.
 */
export function useDocumentHead() {
  const { pathname } = useLocation();
  useEffect(() => {
    const head = headFor(pathname);
    document.documentElement.lang = HTML_LANG[head.lang];
    document.title = head.title;
    setMeta('description', head.description);
    setMeta('robots', head.noindex ? 'noindex' : null);
    document.head.querySelectorAll('link[rel="canonical"], link[rel="alternate"][hreflang]').forEach((el) => el.remove());
    const links = [
      ...(head.canonical ? [{ rel: 'canonical', href: head.canonical }] : []),
      ...head.alternates.map((a) => ({ rel: 'alternate', href: a.href, hreflang: a.hreflang })),
    ];
    for (const l of links) {
      const el = document.createElement('link');
      el.rel = l.rel;
      el.href = l.href;
      if ('hreflang' in l) el.hreflang = l.hreflang;
      document.head.appendChild(el);
    }
  }, [pathname]);
}
