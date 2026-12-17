import { useEffect } from 'react';

/**
 * Fades up every [data-reveal] element once it scrolls into view. Pass whatever changes the
 * rendered list (route, language, filter) so newly rendered elements are picked up too.
 */
export function useReveal(...deps: unknown[]) {
  useEffect(() => {
    const els = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal]:not(.shown)'));
    if (!('IntersectionObserver' in window)) {
      els.forEach((el) => el.classList.add('shown'));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => {
        if (e.isIntersecting) { e.target.classList.add('shown'); io.unobserve(e.target); }
      }),
      { rootMargin: '0px 0px -8% 0px' },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
