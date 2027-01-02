import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useLang } from '../lang';
import { Glyph } from './glyphs';

/** "Book a demo", the site's one call to action. It leads to /demo, the booking calendar. */
export function DemoLink({ className = 'btn dark', icon = false, children }: { className?: string; icon?: boolean; children?: ReactNode }) {
  const { t, loc } = useLang();
  return (
    <Link className={className} to={loc('/demo')} data-cta="book-demo">
      {children ?? <>{icon && <Glyph name="calendar" />}{t.demoCta}</>}
    </Link>
  );
}
