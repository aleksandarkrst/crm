import { localize } from '../routes';
import type { Copy, Lang } from './copy';
import { MONTHS, POSTS, type Category, type Tone } from './posts';
import type { ShotName } from './shots';

export interface PostView {
  id: string;
  cat: Category;
  catLabel: string;
  href: string;
  /** "24 Aug 2026, 5 min read" */
  meta: string;
  title: string;
  excerpt: string;
  body: string[];
  /** The cover: a gradient with part of an app screen on it. */
  coverBg: string;
  shot: ShotName;
  /** How far down the screen the cover's crop starts, in px of the 893 px wide image. */
  shotTop: number;
}

const COVER_BG: Record<Tone, string> = {
  lime: 'linear-gradient(150deg,#D9F7A0,#C6F16A)',
  forest: 'linear-gradient(150deg,#1D4B3A,#0D241C)',
  green: 'linear-gradient(150deg,#3E8E6E,#2F7A5E)',
  soft: 'linear-gradient(150deg,#F2F8F5,#D7E9E1)',
};

/** The screen each post's cover shows, and where its crop starts. */
const COVER_SHOT: Record<string, { shot: ShotName; top: number }> = {
  'overview-release': { shot: 'overview', top: 87 },
  'agency-funnel': { shot: 'pipeline', top: 109 },
  'next-step': { shot: 'today', top: 158 },
  'champ-fit-score': { shot: 'pipeline', top: 109 },
  'spreadsheet-to-pult': { shot: 'companies', top: 87 },
};

/** The posts in one language, newest first, ready to render. */
export function postsFor(lang: Lang, t: Copy): PostView[] {
  return POSTS.map((po) => {
    const date = lang === 'sr' ? `${po.d}. ${MONTHS.sr[po.m]} 2026.` : `${po.d} ${MONTHS.en[po.m]} 2026`;
    const cover = COVER_SHOT[po.id] ?? { shot: 'overview', top: 87 };
    return {
      ...po[lang],
      id: po.id,
      cat: po.cat,
      catLabel: t.cats[po.cat],
      href: localize(`/blog/${po.id}`, lang),
      meta: `${date}, ${po.min} ${t.minRead}`,
      coverBg: COVER_BG[po.tone],
      shot: cover.shot,
      shotTop: cover.top,
    };
  });
}
