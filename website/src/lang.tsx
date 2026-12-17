import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { COPY, type Copy, type Lang } from './content/copy';
import { langOf, localize } from './routes';

interface LangValue {
  lang: Lang;
  t: Copy;
  /** An English path made into this language's path: loc('/blog') → '/sr/blog' on the Serbian site. */
  loc: (path: string) => string;
}

const LangContext = createContext<LangValue | null>(null);

/** The language comes from the URL: /sr/... is Serbian, everything else English. Inside the router. */
export function LangProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const lang = langOf(pathname);
  const value = useMemo(() => ({ lang, t: COPY[lang], loc: (path: string) => localize(path, lang) }), [lang]);
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export function useLang(): LangValue {
  const value = useContext(LangContext);
  if (!value) throw new Error('useLang outside LangProvider');
  return value;
}
