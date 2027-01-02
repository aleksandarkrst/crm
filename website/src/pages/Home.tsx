import { useEffect, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { DemoLink } from '../components/DemoLink';
import { Glyph, type GlyphName } from '../components/glyphs';
import { Newsletter } from '../components/Newsletter';
import { PostCard } from '../components/PostCard';
import { postsFor } from '../content/blog';
import { HOME_CROP, IMPORT_CROP, SHOT_SIZE, STEP_CROPS, shotSrc, type Crop, type ShotName } from '../content/shots';
import { useLang } from '../lang';
import { useReveal } from '../hooks';

/** Module colours and icons, as on the app's home screen. */
const MODULES: { glyph: GlyphName; bg: string; dot: string }[] = [
  { glyph: 'kanban', bg: 'linear-gradient(160deg,#2B6B52,#0D241C)', dot: '#14503C' },
  { glyph: 'folder', bg: 'linear-gradient(160deg,#4C8DF0,#1550B8)', dot: '#1550B8' },
  { glyph: 'people', bg: 'linear-gradient(160deg,#EC7AA8,#B8336A)', dot: '#C2457A' },
  { glyph: 'clock', bg: 'linear-gradient(160deg,#F6A63A,#D9700C)', dot: '#E08A12' },
  { glyph: 'calendarCheck', bg: 'linear-gradient(160deg,#3CC4AE,#0E8C7A)', dot: '#14A08E' },
];
const COMING: GlyphName[] = ['shield', 'target'];
/** The four "From signed deal to logged hours" steps: CRM, Projects, Timesheet, Employees + Time off. */
const CHAIN_MODULE = [0, 1, 3, 2];
/** Which module each "Who it's for" swap lands in, for its colour dot. */
const SWAP_MODULE = [0, 0, 0, 3, 4, 2];
const PAIN_GLYPHS: GlyphName[] = ['kanban', 'layers', 'clock'];
/**
 * The sample CSV in "Import from Excel": made-up firms, and tax IDs that fail the PIB check digit,
 * so none of them can be a real company's.
 */
const IMPORT_ROWS: [string, string, string][] = [
  ['Vetrenjača', '107123450', 'Ivana M.'],
  ['Plavi Tramvaj', '110364823', 'Petar S.'],
  ['Kestrel Logistics', '109582178', 'Milan K.'],
  ['Sova Servis', '112409630', 'Ana R.'],
  ['Mesečev Most', '104837503', 'Jovan P.'],
];

/**
 * Part of a screenshot: the image drawn `w` px wide and shifted, inside a box that crops it.
 * The crop goes to CSS as variables, so a smaller screen can scale it (--k in site.css).
 */
function Shot({ name, crop, alt, className = 'shot' }: { name: ShotName; crop: Crop; alt: string; className?: string }) {
  const { width, height } = SHOT_SIZE[name];
  return (
    <div className={className}>
      <img src={shotSrc(name)} alt={alt} width={width} height={height} loading="lazy" decoding="async"
        style={{ '--w': `${crop.w}px`, '--x': `${crop.x}px`, '--y': `${crop.y}px` } as CSSProperties} />
    </div>
  );
}

/**
 * The hero heading: "One pult for" and a word that changes every 2.4 s, fading up as on the earlier
 * pultly.com. Screen readers get the heading once, with the first word, not every change. Visitors
 * who ask for less motion see only the first word.
 */
function HeroHeading() {
  const { t } = useLang();
  // How many times the word has changed; the word shown is this modulo the number of words.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = setInterval(() => setTick((n) => n + 1), 2400);
    return () => clearInterval(timer);
  }, []);
  return (
    <h1 className="h1">
      <span className="sr-only">{t.h1} {t.h1Words[0]}</span>
      <span aria-hidden="true">
        {t.h1}<br />
        {/* A new key per word restarts the fade-up; the first word (the prerendered one) does not fade. */}
        <span key={tick} className={tick ? 'hl rot enter' : 'hl rot'}>{t.h1Words[tick % t.h1Words.length]}</span>
      </span>
    </h1>
  );
}

function Hero() {
  const { lang, t } = useLang();
  const { width, height } = SHOT_SIZE.overview;
  return (
    <section className="in hero" id="product">
      <span className="caps">{t.eyebrow}</span>
      {/* Keyed by language, so switching starts again from the first word. */}
      <HeroHeading key={lang} />
      <p className="sub">{t.heroSub}</p>
      <div className="cta"><DemoLink icon /></div>
      <div className="hero-art">
        <div className="frame">
          <div className="bar" aria-hidden="true"><i /><i /><i /><span>app.pultly.com/overview</span></div>
          <div className="heroimg">
            <img src={shotSrc('overview')} alt={t.heroAlt} width={width} height={height} fetchPriority="high" />
          </div>
        </div>
        <div className="glass float float-late" aria-hidden="true">
          <small>{t.lateLabel}</small>
          <div className="task"><span className="ck" /><div><span className="tt">{t.lateTask}</span><em>{t.lateMeta}</em></div></div>
        </div>
        <div className="float float-won" aria-hidden="true"><small>{t.wonLabel}</small><b>{t.wonValue}</b></div>
        <div className="glass float float-open" aria-hidden="true"><small>{t.openLabel}</small><b>{t.openValue}</b><span>{t.openNote}</span></div>
      </div>
    </section>
  );
}

function SalesSteps() {
  const { t } = useLang();
  return (
    <section className="in section">
      <div className="head" data-reveal><span className="caps">{t.howCaps}</span><h2 className="h2">{t.salesTitle}</h2></div>
      <div className="steps">
        {t.salesSteps.map((s, i) => (
          <div key={s.t} className="glass step" data-reveal>
            <span className="n">0{i + 1}</span>
            <h3 className="h3">{s.t}</h3>
            <p className="p">{s.d}</p>
            <Shot name={STEP_CROPS[i].shot} crop={STEP_CROPS[i].crop} alt={s.alt} />
          </div>
        ))}
      </div>
    </section>
  );
}

function Chain() {
  const { t } = useLang();
  return (
    <section className="in section" id="how">
      <div className="head" data-reveal>
        <span className="caps">{t.howCaps}</span><h2 className="h2">{t.chainTitle}</h2><p className="sub">{t.chainSub}</p>
      </div>
      <div className="chain">
        {t.chain.map((c, i) => {
          const m = MODULES[CHAIN_MODULE[i]];
          return (
            <div key={c.t} className="glass card" data-reveal>
              <span className="ic" style={{ background: m.bg }}><Glyph name={m.glyph} size={22} /></span>
              <span className="n">{t.stepWord} {i + 1}</span>
              <h3 className="h3">{c.t}</h3>
              <p className="p p-sm">{c.d}</p>
              <div className="mods2">{c.mods.map((name) => <span key={name}>{name}</span>)}</div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Modules() {
  const { t } = useLang();
  return (
    <section className="in section" id="modules">
      <div className="mod-intro">
        <div className="head" data-reveal><span className="caps">{t.modCaps}</span><h2 className="h2">{t.modTitle}</h2><p className="sub">{t.modSub}</p></div>
        <div className="frame frame-sm" data-reveal><Shot name="home" crop={HOME_CROP} alt={t.homeAlt} className="heroimg home-shot" /></div>
      </div>
      <div className="mods">
        {t.mods.map((m, i) => {
          const live = i < MODULES.length;
          return (
            <div key={m.name} className={live ? 'glass mod' : 'mod dev'} data-reveal>
              <div className="top">
                <span className="ic" style={live ? { background: MODULES[i].bg } : undefined}>
                  <Glyph name={live ? MODULES[i].glyph : COMING[i - MODULES.length]} size={22} />
                </span>
                <span className={live ? 'mbadge live' : 'mbadge dev'}>{live ? t.available : t.comingNext}</span>
              </div>
              <h3 className="h3">{m.name}</h3>
              <p className="p p-sm">{m.d}</p>
            </div>
          );
        })}
        <DemoLink className="mod ask">
          <span className="ask-text"><span className="h3">{t.askTitle}</span><span className="p p-sm">{t.askBody}</span></span>
          <b>{t.demoCta} <Glyph name="arrow" /></b>
        </DemoLink>
      </div>
    </section>
  );
}

/**
 * Import from Excel (CD-346): save the sheet as CSV, import companies, contacts and opportunities.
 * A sample CSV, an arrow and the Companies list it lands in; the sheet is decoration, the words
 * above say the same.
 */
function ImportExcel() {
  const { t } = useLang();
  return (
    <section className="in section">
      <div className="glass xl" data-reveal>
        <div className="head"><span className="caps">{t.importCaps}</span><h2 className="h2">{t.importTitle}</h2></div>
        <div className="head">
          <p className="sub sub-sm">{t.importSub}</p>
          <ul className="checks">
            {t.importChecks.map((c) => <li key={c}><span><Glyph name="check" size={14} /></span>{c}</li>)}
          </ul>
          <p className="import-help">
            {t.importHelp} <DemoLink className="more">{t.demoCta} <Glyph name="arrow" /></DemoLink>
          </p>
        </div>
        <div className="flowx">
          <div className="sheet" aria-hidden="true">
            <div className="cap"><Glyph name="sheet" size={16} /> {t.importFile}</div>
            <div className="r h"><span />{t.importCols.map((c) => <span key={c}>{c}</span>)}</div>
            {IMPORT_ROWS.map((row, i) => (
              <div key={row[1]} className="r"><span>{i + 2}</span>{row.map((cell) => <span key={cell}>{cell}</span>)}</div>
            ))}
          </div>
          <span className="arrow" aria-hidden="true"><Glyph name="arrow" /></span>
          <Shot name="companies" crop={IMPORT_CROP} alt={t.importAlt} className="ishot" />
        </div>
      </div>
    </section>
  );
}

function WhoFor() {
  const { t } = useLang();
  return (
    <>
      <section className="in section">
        <div className="blob" style={{ width: 700, height: 600, left: 260, top: -80, background: 'rgba(120,170,230,.16)' }} />
        <div className="tabs">
          <div className="head" data-reveal><span className="caps">{t.forCaps}</span><h2 className="h2">{t.forTitle}</h2><p className="sub">{t.forSub}</p></div>
          <div className="swap">
            {t.swaps.map((s, i) => (
              <div key={s.from} className="glass" data-reveal>
                <s>{s.from}</s>
                <span className="swap-arrow"><Glyph name="arrow" /></span>
                <span className="to"><i style={{ background: MODULES[SWAP_MODULE[i]].dot }} />{s.to}</span>
              </div>
            ))}
          </div>
        </div>
      </section>
      <section className="in pains">
        <div className="who">
          {t.pains.map((p, i) => (
            <div key={p.t} className="glass card" data-reveal>
              <span className="ico"><Glyph name={PAIN_GLYPHS[i]} size={22} /></span>
              <h3 className="h3">{p.t}</h3>
              <p className="p">{p.d}</p>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

function DemoBand() {
  const { t } = useLang();
  return (
    <section className="in section">
      <div className="band" data-reveal>
        <div className="blob" style={{ width: 520, height: 460, right: -160, top: -200, background: 'rgba(198,241,106,.3)', zIndex: 0 }} />
        <div className="band-grid">
          <div className="head">
            <span className="caps">{t.bandCaps}</span><h2 className="h2">{t.bandTitle}</h2><p className="sub">{t.bandSub}</p>
            <div className="cta"><DemoLink className="btn lime" icon /></div>
          </div>
          <ul className="checks">
            {t.bandChecks.map((c) => <li key={c}><span><Glyph name="check" size={14} /></span>{c}</li>)}
          </ul>
        </div>
      </div>
    </section>
  );
}

function BlogTeaser() {
  const { lang, t, loc } = useLang();
  const posts = postsFor(lang, t).slice(0, 3);
  return (
    <section className="in section" id="blog">
      <div className="blob" style={{ width: 600, height: 500, right: -100, top: 0, background: 'rgba(198,241,106,.22)' }} />
      <div className="blog-head" data-reveal>
        <div className="head"><span className="caps">{t.blogCaps}</span><h2 className="h2">{t.blogTeaser}</h2></div>
        <Link to={loc('/blog')} className="more">{t.allArticles} <Glyph name="arrow" /></Link>
      </div>
      <div className="blog">{posts.map((post) => <PostCard key={post.id} post={post} />)}</div>
    </section>
  );
}

export function Home() {
  const { lang } = useLang();
  useReveal(lang);
  return (
    <main>
      <Hero />
      <SalesSteps />
      <Chain />
      <Modules />
      <ImportExcel />
      <WhoFor />
      <DemoBand />
      <BlogTeaser />
      <Newsletter />
    </main>
  );
}
