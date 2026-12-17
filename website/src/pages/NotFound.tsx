import { Link } from 'react-router-dom';
import { useLang } from '../lang';

/** Any path that is not a page. nginx serves the prerendered copy of it with HTTP 404. */
export function NotFound() {
  const { t, loc } = useLang();
  return (
    <main className="in page-top not-found">
      <div className="glass closing">
        <span className="caps">404</span>
        <h1 className="h2">{t.notFoundHeading}</h1>
        <p className="sub">{t.notFoundBody}</p>
        <Link className="btn dark" to={loc('/')}>{t.notFoundCta}</Link>
      </div>
    </main>
  );
}
