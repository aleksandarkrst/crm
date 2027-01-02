import { COPY, type Lang } from './content/copy';
// The blog is hidden for now (CD-601): its pages are not prerendered, in the sitemap or given a head.
// import { POSTS } from './content/posts';

// Every public page exists in English at its plain path and in Serbian under /sr, with the same
// slug: /blog/<id> and /sr/blog/<id>. This module is pure (no DOM) so the build-time prerender
// (scripts/prerender.mjs, through entry-server.tsx) and the browser use the same answers.

export const LANGS: Lang[] = ['en', 'sr'];

/** The live site's address, for canonical and hreflang links and the sitemap. */
export const SITE_URL = (import.meta.env.VITE_SITE_URL || 'https://pultly.com').replace(/\/$/, '');

const SR = '/sr';

/** /sr and /sr/... are Serbian; every other path is English. */
export function langOf(pathname: string): Lang {
  return pathname === SR || pathname.startsWith(`${SR}/`) ? 'sr' : 'en';
}

/** The path without its language prefix: /sr/blog → /blog, /sr → /. */
export function basePath(pathname: string): string {
  if (langOf(pathname) === 'en') return pathname || '/';
  return pathname.slice(SR.length) || '/';
}

/** The same page in `lang`, keeping any ?query or #hash: localize('/#modules', 'sr') → '/sr#modules'. */
export function localize(path: string, lang: Lang): string {
  const cut = path.search(/[?#]/);
  const pathname = cut < 0 ? path : path.slice(0, cut);
  const rest = cut < 0 ? '' : path.slice(cut);
  const base = basePath(pathname);
  if (lang === 'en') return base + rest;
  return (base === '/' ? SR : SR + base) + rest;
}

/** English paths of every public page: what the prerender writes and the sitemap lists. */
export function pagePaths(): string[] {
  return ['/', '/demo'];
  // With the blog (hidden for now, CD-601):
  // return ['/', '/demo', '/blog', ...POSTS.map((p) => `/blog/${p.id}`)];
}

export interface Alternate { hreflang: string; href: string }

export interface PageHead {
  lang: Lang;
  title: string;
  description: string;
  /** Absent on the 404 page, which is not indexed. */
  canonical?: string;
  alternates: Alternate[];
  noindex?: boolean;
}

export const HTML_LANG: Record<Lang, string> = { en: 'en', sr: 'sr-Latn' };

function alternates(base: string): Alternate[] {
  return [
    { hreflang: 'en', href: SITE_URL + localize(base, 'en') },
    { hreflang: 'sr-Latn', href: SITE_URL + localize(base, 'sr') },
    { hreflang: 'x-default', href: SITE_URL + localize(base, 'en') },
  ];
}

/** The 404 page's head in `lang`. */
export function notFoundHead(lang: Lang): PageHead {
  const t = COPY[lang];
  return { lang, title: t.notFoundTitle, description: t.notFoundBody, alternates: [], noindex: true };
}

/** Title, description, canonical and hreflang links of a page, or the 404 head when no page lives at the path. */
export function headFor(pathname: string): PageHead {
  const lang = langOf(pathname);
  const base = basePath(pathname);
  const t = COPY[lang];
  const page = (title: string, description: string): PageHead =>
    ({ lang, title, description, canonical: SITE_URL + localize(base, lang), alternates: alternates(base) });
  if (base === '/') return page(t.metaTitle, t.metaDescription);
  if (base === '/demo') return page(t.callMetaTitle, t.callMetaDescription);
  // The blog is hidden for now (CD-601):
  // if (base === '/blog') return page(`${t.blogTitle} · Pultly`, t.blogSub);
  // const post = POSTS.find((p) => `/blog/${p.id}` === base);
  // if (post) return page(`${post[lang].title} · Pultly`, post[lang].excerpt);
  return notFoundHead(lang);
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** The canonical, hreflang and robots tags of a page as HTML, for the prerendered <head>. */
export function headTags(head: PageHead): string {
  const tags: string[] = [];
  if (head.noindex) tags.push('<meta name="robots" content="noindex" />');
  if (head.canonical) tags.push(`<link rel="canonical" href="${esc(head.canonical)}" />`);
  for (const a of head.alternates) tags.push(`<link rel="alternate" hreflang="${a.hreflang}" href="${esc(a.href)}" />`);
  return tags.join('\n    ');
}

/** sitemap.xml: every page in both languages, each with its hreflang alternates. */
export function sitemapXml(): string {
  const urls = pagePaths().flatMap((base) => LANGS.map((lang) => {
    const links = alternates(base).map((a) => `    <xhtml:link rel="alternate" hreflang="${a.hreflang}" href="${esc(a.href)}" />`);
    return `  <url>\n    <loc>${esc(SITE_URL + localize(base, lang))}</loc>\n${links.join('\n')}\n  </url>`;
  }));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join('\n')}\n</urlset>\n`;
}

export function robotsTxt(): string {
  return `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`;
}

/** Puts a page's language, title, description and head links into a prerendered HTML file. */
export function fillTemplate(template: string, head: PageHead, appHtml: string): string {
  const swaps: [string | RegExp, string][] = [
    ['<html lang="en">', `<html lang="${HTML_LANG[head.lang]}">`],
    [/<title>[^<]*<\/title>/, `<title>${esc(head.title)}</title>`],
    [/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${esc(head.description)}" />`],
    ['<!--app-head-->', headTags(head)],
    ['<!--app-html-->', appHtml],
  ];
  return swaps.reduce((html, [from, to]) => {
    if (!(typeof from === 'string' ? html.includes(from) : from.test(html))) throw new Error(`index.html has no ${String(from)}`);
    return html.replace(from, () => to);
  }, template);
}
