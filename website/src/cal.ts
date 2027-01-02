// The cal.com booking calendar on /demo, from cal.com's inline embed code (Aleksandar's, event
// "pultly/demo"). cal.com's snippet defines window.Cal as a queue, adds embed.js once and lets the
// script replay the queue when it arrives; this is the same stub, typed, with load and error
// callbacks so the page can show its fallback link when the script is blocked.

export const CAL_ORIGIN = 'https://app.cal.com';
const EMBED_SCRIPT = `${CAL_ORIGIN}/embed/embed.js`;
const NAMESPACE = 'demo';
export const CAL_LINK = 'pultly/demo';

type Queue = { q: unknown[][] };
type CalApi = ((...args: unknown[]) => void) & Queue;
type CalGlobal = CalApi & { loaded?: boolean; ns: Record<string, CalApi>; config?: { forwardQueryParams?: boolean } };

declare global {
  interface Window { Cal?: CalGlobal }
}

let script: Promise<void> | null = null;

/** window.Cal as cal.com's snippet defines it: calls are queued until embed.js replays them. */
function calStub(): CalGlobal {
  if (window.Cal) return window.Cal;
  const queue = (api: Queue, args: unknown[]) => { api.q.push(args); };
  const cal = function (...args: unknown[]) {
    if (args[0] === 'init' && typeof args[1] === 'string') {
      const name = args[1];
      if (!cal.ns[name]) {
        const api = function (...a: unknown[]) { queue(api, a); } as CalApi;
        api.q = [];
        cal.ns[name] = api;
      }
      queue(cal.ns[name], args);
      queue(cal, ['initNamespace', name]);
      return;
    }
    queue(cal, args);
  } as CalGlobal;
  cal.q = [];
  cal.ns = {};
  window.Cal = cal;
  return cal;
}

/** Adds embed.js once per visit and sets up the "demo" namespace; resolves when the script has run. */
export function loadCal(): Promise<void> {
  if (script) return script;
  const cal = calStub();
  cal('init', NAMESPACE, { origin: CAL_ORIGIN });
  // Passes ?utm_… and other query parameters of the page on to the booking.
  cal.config = { ...cal.config, forwardQueryParams: true };
  script = new Promise<void>((resolve, reject) => {
    const el = document.createElement('script');
    el.src = EMBED_SCRIPT;
    el.async = true;
    el.onload = () => resolve();
    el.onerror = () => {
      // Let a later visit to the page try again.
      el.remove();
      delete window.Cal;
      script = null;
      reject(new Error('cal.com embed script did not load'));
    };
    document.head.appendChild(el);
  });
  return script;
}

/**
 * Draws the month view inside `element`. `onReady` runs once the calendar has loaded in its frame,
 * `onFail` if cal.com reports the booking page could not load. Returns a function that stops listening.
 */
export function showCalendar(element: HTMLElement, onReady: () => void, onFail: () => void): () => void {
  const api = window.Cal?.ns[NAMESPACE];
  if (!api) return () => {};
  api('inline', {
    elementOrSelector: element,
    config: { layout: 'month_view', useSlotsViewOnSmallScreen: 'true' },
    calLink: CAL_LINK,
  });
  // Light, like the site, whatever the visitor's system or the cal.com profile prefers.
  api('ui', { hideEventTypeDetails: false, layout: 'month_view', theme: 'light' });
  api('on', { action: 'linkReady', callback: onReady });
  api('on', { action: 'linkFailed', callback: onFail });
  return () => {
    api('off', { action: 'linkReady', callback: onReady });
    api('off', { action: 'linkFailed', callback: onFail });
  };
}
