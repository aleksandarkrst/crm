/**
 * Which language a visitor to an English page gets (CD-339). The Cloudflare Pages Function
 * (functions/_middleware.ts) asks this before any HTML is sent, so a Serbian visitor never sees
 * English first. Free of browser and React code, so scripts/langDetect.test.mjs can check it.
 *
 * In order: the visitor's own choice (the switch's cookie) wins; bots and requests without a
 * language get English, so search engines index the English pages; a Serbian, Croatian, Bosnian or
 * Montenegrin browser gets Serbian; so does a visitor from Serbia, Bosnia and Herzegovina,
 * Montenegro or Croatia; everyone else English.
 */
export type SiteLang = 'en' | 'sr';

/** Set by the EN/SR switch, read by the Pages Function. Functional, so it needs no consent. */
export const LANG_COOKIE = 'pultly_lang';
export const LANG_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** Primary language subtags that count as Serbian: sr, hr, bs, and me / cnr for Montenegrin. */
const SERBIAN_LANGS = new Set(['sr', 'hr', 'bs', 'me', 'cnr']);
/** Countries (Cloudflare's request.cf.country) that count as Serbian. */
const SERBIAN_COUNTRIES = new Set(['RS', 'BA', 'ME', 'HR']);
/** Crawlers and link previews. `bot\b` so a phone brand like "CUBOT_X30" is not one. */
const BOT = /bot\b|crawler|spider|slurp|facebookexternalhit|embedly|lighthouse|headlesschrome/i;

export interface Visit {
  cookie: string | null;
  acceptLanguage: string | null;
  userAgent: string | null;
  country: string | null;
}

/** The switch's choice from a Cookie header, if there is one. */
export function cookieLang(cookie: string | null): SiteLang | null {
  for (const part of (cookie ?? '').split(';')) {
    const [name, value] = part.split('=').map((s) => s.trim());
    if (name === LANG_COOKIE && (value === 'en' || value === 'sr')) return value;
  }
  return null;
}

/** The primary subtag of the browser's most preferred language ("sr" for "sr-Latn-RS"), by q-value. */
export function topLanguage(acceptLanguage: string | null): string | null {
  let best: string | null = null;
  let bestQ = 0;
  for (const entry of (acceptLanguage ?? '').split(',')) {
    const [tag, ...params] = entry.trim().split(';');
    const qParam = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
    const q = qParam ? Number(qParam.slice(2)) : 1;
    const primary = tag.trim().toLowerCase().split('-')[0];
    // The first of equally preferred languages wins, as browsers list them in order.
    if (primary && primary !== '*' && Number.isFinite(q) && q > bestQ) {
      best = primary;
      bestQ = q;
    }
  }
  return best;
}

export function chooseLang(visit: Visit): SiteLang {
  const chosen = cookieLang(visit.cookie);
  if (chosen) return chosen;
  if (!visit.userAgent || BOT.test(visit.userAgent)) return 'en';
  const top = topLanguage(visit.acceptLanguage);
  if (top === null) return 'en';
  if (SERBIAN_LANGS.has(top)) return 'sr';
  if (visit.country && SERBIAN_COUNTRIES.has(visit.country.toUpperCase())) return 'sr';
  return 'en';
}

/** Paths the detection never touches: /sr and everything under it, and the /SR, /sr-RS aliases. */
export function isSerbianPath(pathname: string): boolean {
  return /^\/sr(?:$|[/-])/i.test(pathname);
}

/** The Serbian page for an English path: / → /sr, /blog → /sr/blog. */
export function serbianPath(pathname: string): string {
  return pathname === '/' ? '/sr' : `/sr${pathname}`;
}
