import { ButtonLink } from '../components/ds';
import { useLang } from '../lang';

/** Any path that is not a page. nginx serves the prerendered copy of it with HTTP 404. */
export function NotFound() {
  const { t, loc } = useLang();
  return (
    <main className="blog-page">
      <div className="intro">
        <h1>{t.notFoundHeading}</h1>
        <p>{t.notFoundBody}</p>
        <div style={{ marginTop: 24 }}>
          <ButtonLink className="btn-lg" href={loc('/')}>{t.notFoundCta}</ButtonLink>
        </div>
      </div>
    </main>
  );
}
