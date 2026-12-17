// Build step after `vite build` and `vite build --ssr`: writes every page in both languages as
// static HTML (dist/<path>/index.html), the 404 pages, sitemap.xml and robots.txt. nginx serves
// these files; the browser then hydrates them (src/main.tsx). No server renders at request time.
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

const fileFor = (url) => (url === '/' ? 'index.html' : `${url.slice(1)}/index.html`);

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
// Rendered at a path no page uses, so the router shows NotFound; nginx serves it with HTTP 404.
write('404.html', ssr.fillTemplate(template, ssr.notFoundHead('en'), ssr.render('/404')));
write('sr/404.html', ssr.fillTemplate(template, ssr.notFoundHead('sr'), ssr.render('/sr/404')));
write('sitemap.xml', ssr.sitemapXml());
write('robots.txt', ssr.robotsTxt());
rmSync(ssrDir, { recursive: true, force: true });
console.log(`prerendered ${pages} pages, 2 not-found pages, sitemap.xml and robots.txt`);
