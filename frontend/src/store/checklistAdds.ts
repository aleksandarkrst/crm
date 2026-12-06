// The checklist's Add field (CD-569, QA on staging and the reviewer on #279). Pure (no React), so it is unit tested
// with node: imports carry their .ts extension.

/** What the Add field holds: the text being typed, and the items that were not added yet (listed under it). */
export interface AddBox {
  draft: string;
  pending: string[];
}

/** What Enter sends: the typed text, then the items not added yet; blanks are left out. */
export const textsToAdd = (box: AddBox): string[] => [box.draft, ...box.pending].map((t) => t.trim()).filter(Boolean);

/**
 * Puts back what was not added, in order: the first one in the field when it is empty, the rest pending after it.
 * Something typed meanwhile stays in the field, and everything not added waits under it.
 */
export function putBack(box: AddBox, lost: string[]): AddBox {
  if (!lost.length) return box;
  return box.draft ? { draft: box.draft, pending: [...lost, ...box.pending] } : { draft: lost[0]!, pending: [...lost.slice(1), ...box.pending] };
}

/**
 * Adds, one after another: the last answer (the whole list) then has every item in it. Adds queued while others are
 * still saving form one run; once one of them is refused, the rest of the run is not sent (it would be refused for
 * the same reason), and when the run ends `onLost` gets the refused and the unsent texts, in the order they were typed.
 * Each push brings its own `send`, the api of the record it was typed on.
 */
export function addQueue(onLost: (lost: string[]) => void) {
  let chain: Promise<void> = Promise.resolve();
  let open = 0;
  let run: { failed: boolean; lost: string[] } | null = null;
  return {
    push(texts: string[], send: (text: string) => Promise<boolean>): Promise<void> {
      const current = (run ??= { failed: false, lost: [] });
      for (const text of texts) {
        open++;
        chain = chain.then(async () => {
          if (current.failed || !(await send(text))) {
            current.failed = true;
            current.lost.push(text);
          }
          if (--open === 0) {
            run = null;
            if (current.lost.length) onLost(current.lost);
          }
        });
      }
      return chain;
    },
  };
}
