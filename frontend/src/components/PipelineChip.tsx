import { useRef, useState } from 'react';
import { Popover } from './Popover';

/**
 * The Pipeline chip (CD-531, CD-535): one funnel, so radio rows. Overview offers "All pipelines"
 * (`allLabel`, value null) besides each funnel; the Pipeline page needs one, so it has none.
 */
export function PipelineChip<V extends string>({ value, options, onPick, allLabel }: { value: V | null; options: { id: V; name: string }[]; onPick: (id: V | null) => void; allLabel?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const rows: { id: V | null; name: string }[] = [...(allLabel ? [{ id: null, name: allLabel }] : []), ...options];
  const current = options.find((o) => o.id === value)?.name ?? allLabel ?? '';
  return (
    <>
      <button ref={ref} type="button" className={'fr-chip' + (value && allLabel ? ' on' : '')} data-testid="filter-chip-pipeline" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="fr-chip-label">Pipeline</span>
        <span className="fr-chip-val">{current}</span>
        <svg width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M2.5 4.5 6 8l3.5-3.5" />
        </svg>
      </button>
      {open && (
        <Popover anchor={ref} onClose={() => setOpen(false)} label="Pipeline" className="fr-pop" testId="filter-pop-pipeline" keepOnScroll>
          <div className="fr-list">
            {rows.map((o) => {
              const on = o.id === value;
              return (
                <button
                  key={o.id ?? 'all'}
                  type="button"
                  className="fr-opt"
                  data-testid="filter-option"
                  data-value={o.id ?? ''}
                  aria-pressed={on}
                  onClick={() => {
                    onPick(o.id);
                    setOpen(false);
                  }}
                >
                  <span className={'fr-box radio' + (on ? ' on' : '')}>
                    {on && (
                      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                        <path d="m5 12.5 4.5 4.5L19 7.5" />
                      </svg>
                    )}
                  </span>
                  <span className="fr-opt-text">{o.name}</span>
                </button>
              );
            })}
          </div>
        </Popover>
      )}
    </>
  );
}
