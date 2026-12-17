import type { ReactNode } from 'react';
import { DEMO_URL } from '../appLinks';
import { useLang } from '../lang';
import { Glyph } from './glyphs';

/** "Book a demo", the site's one call to action. It opens the booking page in a new tab. */
export function DemoLink({ className = 'btn dark', icon = false, children }: { className?: string; icon?: boolean; children?: ReactNode }) {
  const { t } = useLang();
  return (
    <a className={className} title={t.demoHint} data-cta="book-demo"
      {...(DEMO_URL ? { href: DEMO_URL, target: '_blank', rel: 'noopener' } : {})}>
      {children ?? <>{icon && <Glyph name="calendar" />}{t.demoCta}</>}
    </a>
  );
}
