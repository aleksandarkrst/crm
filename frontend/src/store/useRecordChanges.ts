import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiHistoryEntry } from '../lib/api';
import { useStore } from './store';

/** The records whose glass page lists its field changes (CD-534 company, CD-538 contact, CD-536 opportunity). */
export type RecordEntity = 'company' | 'contact' | 'deal';

export interface RecordChanges {
  /** null until the first read is back. */
  entries: ApiHistoryEntry[] | null;
  more: boolean;
  failed: boolean;
  loadMore: () => void;
  /** Reads the same rows again (after a failed read). */
  retry: () => void;
}

/**
 * A record's field changes (CD-69), read a page at a time, again shortly after the page's own edits
 * (`rev` moves) and after a live update. A read that a newer one overtook, or that finishes after the
 * page moved on, is dropped. Shared by the glass record pages (CD-538, from the Company page's own).
 */
export function useRecordChanges(entity: RecordEntity, id: string, rev: string): RecordChanges {
  const { s, loadChanges } = useStore();
  const [entries, setEntries] = useState<ApiHistoryEntry[] | null>(null);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const shown = useRef(30);
  const touched = s.changedAt[id] ?? 0;
  const latest = useRef(0);
  useEffect(() => {
    setEntries(null);
    shown.current = 30;
    return () => {
      latest.current = -1;
    };
  }, [entity, id]);
  const load = useCallback(
    (count: number) => {
      const run = ++latest.current;
      return loadChanges(entity, id, 0)
        .then(async (first) => {
          let all = first.entries;
          let hasMore = first.more;
          while (hasMore && all.length < count) {
            const next = await loadChanges(entity, id, all.length);
            all = [...all, ...next.entries];
            hasMore = next.more;
          }
          if (latest.current !== run) return;
          setEntries(all);
          setMore(hasMore);
          setFailed(false);
        })
        .catch(() => latest.current === run && setFailed(true));
    },
    [entity, id, loadChanges],
  );
  // On open at once; after an edit or a live update once the store has sent it (typed fields and
  // pickers go out after a 600 ms pause; the owner at once).
  useEffect(() => {
    if (!id) return;
    const t = setTimeout(() => void load(shown.current), entries === null ? 0 : 1100);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `entries` only picks the delay
  }, [load, touched, rev]);
  const loadMore = useCallback(() => {
    shown.current += 30;
    void load(shown.current);
  }, [load]);
  const retry = useCallback(() => void load(shown.current), [load]);
  return { entries, more, failed, loadMore, retry };
}
