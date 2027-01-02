# pultly.com

The public website at pultly.com: home page and blog, in English and Serbian (Latin script).
There is no sign-in or sign-up on the site: people get an account after a demo call. Every call to
action is "Book a demo", which leads to /demo (/sr/demo): "Book a call" with the cal.com booking
calendar (event pultly/demo) inline, from cal.com's embed script (`src/cal.ts`, `src/pages/Demo.tsx`).
If the script is blocked the page shows a link to https://cal.com/pultly/demo. The
Content-Security-Policy (`public/_headers` and `nginx.conf`) allows app.cal.com for the script, the
frame and its requests.
The privacy link goes to the app (`VITE_APP_URL` points it at another app, e.g. staging). A React + Vite port of the approved canvas design "pultly.com, redesigned"
(section 19b: desktop, phone below 760 px), with its own tokens in `src/styles/tokens.css`.

```bash
npm install
npm run dev      # http://localhost:5174
npm run lint && npm run build   # lint also runs `npm test` (the language rules)
npx wrangler pages dev dist --port 5339   # the built site with the Pages Function, as on pultly.com
```

- Copy lives in `src/content/copy.ts` (English and Serbian, same keys; TypeScript checks it).
- The language is in the URL: every page is English at its plain path and Serbian under `/sr` with
  the same slug (`/blog/<id>`, `/sr/blog/<id>`). The EN/SR switch links to the same page in the
  other language. Page paths, titles, descriptions, canonical and hreflang links live in
  `src/routes.ts`; a new page goes in `pagePaths()` and `headFor()` there.
- Serbian visitors get Serbian by default (CD-339). On Cloudflare Pages, `functions/_middleware.ts`
  runs before an English page is served (`public/_routes.json` keeps it off `/sr`, assets and images)
  and answers with a 302 to the same page under `/sr` (query string kept, `no-store`,
  `Vary: Accept-Language, Cookie`). The rules are in `src/langDetect.ts`, tested by
  `scripts/langDetect.test.mjs`: the switch's `pultly_lang` cookie wins; bots and requests without a
  language get English; a browser whose first language is sr, hr, bs, me or cnr gets Serbian, and so
  does a visitor from RS, BA, ME or HR (Cloudflare's country). `/sr` is never redirected. Pages does
  not add `_headers` to pages the Function passes through, so it sends them itself; the build fails
  when its `SECURITY_HEADERS` and `_headers` differ. The Docker image (nginx) has no detection.
  Locally, wrangler takes the country from your own connection.
- `npm run build` prerenders every page in both languages to static HTML
  (one flat file per page, `/sr/blog` → `dist/sr/blog.html`; `scripts/prerender.mjs` through
  `src/entry-server.tsx`), plus
  `404.html`, `sr/404.html`, `sitemap.xml` and `robots.txt`; the browser then hydrates the page.
  Search engines and visitors without JavaScript get the full text. The prerender has no `window`:
  code that needs the browser (reduced motion, timers, observers) runs in an effect, and the first
  render must match the prerendered HTML. `VITE_SITE_URL` overrides the
  `https://pultly.com` used in canonical links and the sitemap.
- Blog posts live in `src/content/posts.ts`. The five posts there are sample content from the design:
  replace them before launch.
- Routes are clean paths with no `.html` and no trailing slash: `/`, `/blog`, `/blog/<post-id>`,
  plus `/#product` and `/#modules`, and the same under `/sr`. The host serves `<path>.html` at
  `<path>` with no redirect (flat files, because Cloudflare Pages redirects `/x` to `/x/` when the
  file is `x/index.html`) and the language's `404.html` with HTTP 404 for anything else. Both hosts
  redirect `/sr/`, `/SR`, `/sr-RS` and `/sr-Latn` to the canonical address (nginx also
  `/?lang=sr`). `npm run dev` is a plain single-page app (no prerendering, no 404 status).
- App screenshots are in `public/img/` (1440 px wide). Each place that shows one draws it at a set
  width and offset inside a box that crops it; those crops live in `src/content/shots.ts`, so a new
  screenshot only needs its crop adjusted there.
- The scroll reveal is off for visitors with "reduce motion" turned on.

Deployment: pultly.com is served by Cloudflare Pages (Git integration). It builds this folder (the
"Cloudflare Pages" check on a pull request links a preview), sends the headers in `public/_headers`
and makes the redirects in `public/_redirects`. CI also builds the `website` image on every merge to
main, and `scripts/deploy.sh` rolls it out with the app (service `website` in `docker-compose.yml`,
reached through the Cloudflare Tunnel at `website:80`); there `nginx.conf` sends the same headers and
redirects, and the build fails when the two Content-Security-Policy values differ. See
docs/DEPLOYMENT.md, section 3.

- The newsletter signup is **hidden for now** (`NEWSLETTER_ON` in `src/components/Newsletter.tsx`).
  Turned on, the home page, the blog and every article end with it (email only,
  `src/components/Newsletter.tsx`). It posts to a MailerLite **embedded form**, which adds people to
  its group and sends the confirmation email. The form is chosen at build time with
  `VITE_MAILERLITE_ACCOUNT_ID` and `VITE_MAILERLITE_FORM_ID` (both in the form's embed code:
  `.../jsonp/<account id>/forms/<form id>/subscribe`); CI takes them from the GitHub Actions
  variables `MAILERLITE_ACCOUNT_ID` and `MAILERLITE_FORM_ID`. **Without them nothing is stored**:
  the form only shows its thank-you message (that's how staging and local development run).

Not done yet: there are no Terms or Privacy pages to link to.
