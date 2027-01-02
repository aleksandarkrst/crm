import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { SiteRoutes } from './App';

// Built with `vite build --ssr` and used only by scripts/prerender.mjs at build time.
export { LANGS, fillTemplate, headFor, localize, notFoundHead, pagePaths, robotsTxt, sitemapXml } from './routes';

/** The page at `url` as HTML, for the inside of <div id="root">. */
export function render(url: string): string {
  return renderToString(
    <StrictMode>
      <StaticRouter location={url}>
        <SiteRoutes />
      </StaticRouter>
    </StrictMode>,
  );
}
