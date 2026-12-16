import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

const MIN = 0.2;
const MAX = 1.5;
const clamp = (z: number) => Math.min(MAX, Math.max(MIN, Math.round(z * 100) / 100));

/**
 * The chart's glass card (board HRM-Org, CD-588): the legend at the top left (Admins), the zoom at the
 * top right (−, the current zoom, which resets to 100% on a click, +, Fit), then the chart. It scrolls
 * inside itself, never the page; dragging the background pans. The content keeps its natural size and
 * is scaled with a transform; the box around it takes the scaled size, so scrolling covers the chart.
 */
export function ChartFrame({ children, legend }: { children: ReactNode; legend?: ReactNode }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    const measure = () => setSize((s) => (s.w === el.offsetWidth && s.h === el.offsetHeight ? s : { w: el.offsetWidth, h: el.offsetHeight }));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The company node is centred over the units: start with it in the middle of the card.
  const ready = size.w > 0;
  useEffect(() => {
    const el = outer.current;
    if (!el || !ready) return;
    el.scrollLeft = Math.max(0, (el.scrollWidth - el.clientWidth) / 2);
  }, [ready]);

  const fit = useCallback(() => {
    const el = outer.current;
    if (!el || !size.w) return;
    setZoom(clamp(Math.min(1, (el.clientWidth - 2) / size.w)));
  }, [size.w]);

  // Dragging the background pans; a press on a person or a button still clicks it.
  const drag = useRef<{ x: number; y: number; left: number; top: number; id: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    const el = outer.current;
    if (!el || e.button !== 0 || (e.target as HTMLElement).closest('button, a, input, select, [role="button"], [draggable="true"]')) return;
    drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop, id: e.pointerId };
    el.setPointerCapture?.(e.pointerId);
    el.classList.add('is-panning');
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const el = outer.current;
    if (!d || !el || d.id !== e.pointerId) return;
    el.scrollLeft = d.left - (e.clientX - d.x);
    el.scrollTop = d.top - (e.clientY - d.y);
  };
  const endPan = (e: React.PointerEvent) => {
    if (!drag.current || drag.current.id !== e.pointerId) return;
    drag.current = null;
    outer.current?.releasePointerCapture?.(e.pointerId);
    outer.current?.classList.remove('is-panning');
  };
  useEffect(() => () => void (drag.current = null), []);

  return (
    <section className="gs-glass emo-card" data-testid="org-chart-frame">
      <div className="emo-card-head">
        <div className="emo-legend">{legend}</div>
        <span className="emo-zoom" role="group" aria-label="Zoom">
          <button type="button" aria-label="Zoom out" data-testid="org-zoom-out" onClick={() => setZoom((z) => clamp(z - 0.1))}>
            −
          </button>
          <button type="button" data-testid="org-zoom-100" title="Back to 100%" onClick={() => setZoom(1)}>
            <span data-testid="org-zoom-value">{Math.round(zoom * 100)}%</span>
          </button>
          <button type="button" aria-label="Zoom in" data-testid="org-zoom-in" onClick={() => setZoom((z) => clamp(z + 0.1))}>
            +
          </button>
          <button type="button" data-testid="org-zoom-fit" title="Fit the whole chart in the card" onClick={fit}>
            Fit
          </button>
        </span>
      </div>
      <div className="emo-frame" ref={outer} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endPan} onPointerCancel={endPan}>
        <div className="emo-size" style={{ width: size.w * zoom || undefined, height: size.h * zoom || undefined }}>
          <div className="emo-content" ref={inner} style={zoom === 1 ? undefined : { transform: `scale(${zoom})` }}>
            {children}
          </div>
        </div>
      </div>
    </section>
  );
}
