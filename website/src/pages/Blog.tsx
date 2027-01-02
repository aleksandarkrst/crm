import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Glyph } from '../components/glyphs';
import { Newsletter } from '../components/Newsletter';
import { PostCard, PostCover } from '../components/PostCard';
import { postsFor } from '../content/blog';
import type { Category } from '../content/posts';
import { useLang } from '../lang';
import { useReveal } from '../hooks';
import { NotFound } from './NotFound';

const CATS: ('all' | Category)[] = ['all', 'guides', 'sales', 'product'];

export function Blog() {
  const { lang, t } = useLang();
  const [cat, setCat] = useState<'all' | Category>('all');
  useReveal(lang, cat);
  const posts = postsFor(lang, t).filter((p) => cat === 'all' || p.cat === cat);
  const [featured, ...rest] = posts;
  return (
    <main>
      <section className="in page-top">
        <div className="head">
          <span className="caps">{t.blogCaps}</span>
          <h1 className="h1 h1-page">{t.blogTitle}</h1>
          <p className="sub">{t.blogSub}</p>
        </div>
        <div className="chips" role="group" aria-label={t.blogTitle}>
          {CATS.map((c) => (
            <button key={c} type="button" className={cat === c ? 'chip on' : 'chip'} aria-pressed={cat === c} onClick={() => setCat(c)}>{t.cats[c]}</button>
          ))}
        </div>
        {featured && (
          <Link key={featured.id} to={featured.href} className="glass featured" data-reveal>
            <PostCover post={featured} big />
            <div className="featured-text">
              <span className="meta">{featured.meta}</span>
              <h2 className="h2 h2-sm">{featured.title}</h2>
              <p className="p">{featured.excerpt}</p>
              <span className="more">{t.read} <Glyph name="arrow" /></span>
            </div>
          </Link>
        )}
        <div className="blog blog-list">
          {rest.map((post) => <PostCard key={post.id} post={post} excerpt />)}
        </div>
      </section>
      <Newsletter />
    </main>
  );
}

export function Article() {
  const { id } = useParams();
  const { lang, t, loc } = useLang();
  const posts = postsFor(lang, t);
  const post = posts.find((p) => p.id === id);
  // Without this the newsletter panel (data-reveal) never fades in and stays invisible.
  useReveal(lang, id);
  if (!post) return <NotFound />;
  const related = posts.filter((p) => p.id !== post.id).slice(0, 3);
  return (
    <main>
      <section className="in page-top">
        <article className="glass article">
          <Link to={loc('/blog')} className="article-back">← {t.navBlog}</Link>
          <span className="caps">{post.catLabel}</span>
          <h1 className="h1 h1-article">{post.title}</h1>
          <p className="sub">{post.excerpt}</p>
          <span className="meta">{t.by}, {post.meta}</span>
          <div className="article-body">
            {post.body.map((b) => (b.startsWith('## ') ? <h2 key={b}>{b.slice(3)}</h2> : <p key={b}>{b}</p>))}
          </div>
        </article>
      </section>
      <section className="in section related">
        <div className="head"><h2 className="h2 h2-sm">{t.moreArticles}</h2></div>
        <div className="blog">{related.map((p) => <PostCard key={p.id} post={p} />)}</div>
      </section>
      <Newsletter />
    </main>
  );
}
