// Build step after `vite build` and `vite build --ssr`: writes every page in both languages as
// static HTML, the 404 pages, sitemap.xml and robots.txt. The browser then hydrates them
// (src/main.tsx). No server renders at request time.
//
// A page is one flat file, /sr/blog → dist/sr/blog.html, not dist/sr/blog/index.html. Cloudflare
// Pages serves x.html at /x with no redirect (for x/index.html it redirects /x to /x/), so the
// address stays the canonical, hreflang and sitemap URL. nginx.conf serves the same files.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const ssrDir = join(root, 'dist-ssr');
const ssr = await import(pathToFileURL(join(ssrDir, 'entry-server.js')).href);
const template = readFileSync(join(dist, 'index.html'), 'utf8');

function write(file, html) {
  const out = join(dist, file);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
}

const fileFor = (url) => (url === '/' ? 'index.html' : `${url.slice(1)}.html`);

let pages = 0;
for (const base of ssr.pagePaths()) {
  for (const lang of ssr.LANGS) {
    const url = ssr.localize(base, lang);
    const head = ssr.headFor(url);
    if (head.noindex) throw new Error(`${url} is listed as a page but renders the 404 page`);
    write(fileFor(url), ssr.fillTemplate(template, head, ssr.render(url)));
    pages += 1;
  }
}
// Rendered at a path no page uses, so the router shows NotFound. nginx and Pages serve it with
// HTTP 404 (Pages takes the nearest 404.html, so paths under /sr get the Serbian one).
write('404.html', ssr.fillTemplate(template, ssr.notFoundHead('en'), ssr.render('/404')));
write('sr/404.html', ssr.fillTemplate(template, ssr.notFoundHead('sr'), ssr.render('/sr/404')));
write('sitemap.xml', ssr.sitemapXml());
write('robots.txt', ssr.robotsTxt());
rmSync(ssrDir, { recursive: true, force: true });

// Pages sends the headers in public/_headers, nginx those in nginx.conf: keep one policy.
function cspIn(file, pattern) {
  const found = readFileSync(file, 'utf8').match(pattern);
  if (!found) throw new Error(`no Content-Security-Policy in ${file}`);
  return found[1].trim();
}
if (cspIn(join(dist, '_headers'), /^\s*Content-Security-Policy:(.+)$/m)
    !== cspIn(join(root, 'nginx.conf'), /default "([^"]+)";/)) {
  throw new Error('public/_headers and nginx.conf have different Content-Security-Policy values');
}

// The Pages Function adds the same headers to the English pages it passes through (Pages does not
// add _headers to those): the /* block of _headers and its SECURITY_HEADERS must match exactly.
const headersBlock = readFileSync(join(dist, '_headers'), 'utf8').split(/^\/\*\s*$/m)[1].split(/^\s*$/m)[0];
const fromHeaders = Object.fromEntries([...headersBlock.matchAll(/^\s+([\w-]+):\s*(.+?)\s*$/gm)].map((m) => [m[1], m[2]]));
const middleware = readFileSync(join(root, 'functions/_middleware.ts'), 'utf8');
const fromFunction = Object.fromEntries([...middleware.matchAll(/^\s+'([\w-]+)': "([^"]+)",$/gm)].map((m) => [m[1], m[2]]));
if (JSON.stringify(fromHeaders) !== JSON.stringify(fromFunction)) {
  throw new Error('public/_headers (/*) and SECURITY_HEADERS in functions/_middleware.ts differ');
}
console.log(`prerendered ${pages} pages, 2 not-found pages, sitemap.xml and robots.txt`);
