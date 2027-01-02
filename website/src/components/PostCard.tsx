import { Link } from 'react-router-dom';
import type { PostView } from '../content/blog';
import { SHOT_SIZE, shotSrc } from '../content/shots';

/** The cover: the category on a gradient, with part of an app screen floating on it. */
export function PostCover({ post, big = false }: { post: PostView; big?: boolean }) {
  const { width, height } = SHOT_SIZE[post.shot];
  return (
    <div className={big ? 'cover big' : 'cover'} style={{ background: post.coverBg }}>
      <span className="tag">{post.catLabel}</span>
      <img src={shotSrc(post.shot)} alt="" width={width} height={height} loading="lazy" decoding="async"
        style={{ top: 58 - post.shotTop, clipPath: `inset(${post.shotTop}px 0 0 186px round 12px)` }} />
    </div>
  );
}

export function PostCard({ post, excerpt = false }: { post: PostView; excerpt?: boolean }) {
  return (
    <Link to={post.href} className="post" data-reveal>
      <PostCover post={post} />
      <span className="meta">{post.meta}</span>
      <h3 className="h3">{post.title}</h3>
      {excerpt && <p className="p p-sm">{post.excerpt}</p>}
    </Link>
  );
}
