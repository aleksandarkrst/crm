/**
 * Cloudflare Pages Function: Serbian by default for Serbian visitors (CD-339). It runs before
 * Pages serves a page, so the redirect happens before any HTML. public/_routes.json limits it to
 * the English pages; /sr, assets and images never reach it. The rules are in src/langDetect.ts.
 *
 * The Docker image (nginx.conf) has no detection: pultly.com is served by Pages.
 */
import { chooseLang, isSerbianPath, serbianPath } from '../src/langDetect.ts';

interface Context {
  request: Request & { cf?: { country?: string } };
  next: () => Promise<Response>;
}

/** The answer depends on these, so no cache may give one visitor's page or redirect to another. */
const VARY = 'Accept-Language, Cookie';

/**
 * Pages does not add public/_headers to a response that passes through a Function, so the English
 * pages get the same headers from here (only those not already set). The build
 * (scripts/prerender.mjs) fails when these differ from the /* block in public/_headers.
 */
const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self' https://static.cloudflareinsights.com https://app.cal.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self' https://assets.mailerlite.com https://cloudflareinsights.com https://app.cal.com; frame-src https://app.cal.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
  'Strict-Transport-Security': "max-age=15552000",
  'X-Content-Type-Options': "nosniff",
  'Referrer-Policy': "strict-origin-when-cross-origin",
  'X-Frame-Options': "DENY",
};

export async function onRequest({ request, next }: Context): Promise<Response> {
  const url = new URL(request.url);
  if ((request.method !== 'GET' && request.method !== 'HEAD') || isSerbianPath(url.pathname)) return next();

  const lang = chooseLang({
    cookie: request.headers.get('Cookie'),
    acceptLanguage: request.headers.get('Accept-Language'),
    userAgent: request.headers.get('User-Agent'),
    country: request.cf?.country ?? null,
  });
  if (lang === 'sr') {
    // Temporary (302), keeps the query string (?utm_*), and is never cached.
    return new Response(null, {
      status: 302,
      headers: { Location: serbianPath(url.pathname) + url.search, 'Cache-Control': 'no-store', Vary: VARY },
    });
  }

  const page = await next();
  const response = new Response(page.body, page);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    if (!response.headers.has(name)) response.headers.set(name, value);
  }
  response.headers.append('Vary', VARY);
  return response;
}
