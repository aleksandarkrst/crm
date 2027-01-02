import { useEffect, useRef, useState } from 'react';
import { CAL_LINK, loadCal, showCalendar } from '../cal';
import { useLang } from '../lang';

type Status = 'loading' | 'ready' | 'failed';

/** After this long without a calendar, the direct link shows too, in case something blocks the frame. */
const SLOW_MS = 12000;

/** /demo: "Book a call" with cal.com's booking calendar inline. Every "Book a demo" button leads here. */
export function Demo() {
  const { t } = useLang();
  const box = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    let live = true;
    let stop = () => {};
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    loadCal().then(
      () => {
        if (!live || !box.current) return;
        stop = showCalendar(box.current, () => live && setStatus('ready'), () => live && setStatus('failed'));
      },
      () => live && setStatus('failed'),
    );
    return () => { live = false; clearTimeout(timer); stop(); };
  }, []);

  const direct = `https://cal.com/${CAL_LINK}`;
  return (
    <main className="in page-top demo-page">
      <div className="demo-head">
        <h1 className="h1 h1-page">{t.callTitle}</h1>
        <p className="sub">{t.askBody}</p>
      </div>
      <div className={`glass demo-cal is-${status}`}>
        {status !== 'ready' && (
          <div className="demo-state" role="status">
            {status === 'loading' && <p>{t.callLoading}</p>}
            {(status === 'failed' || slow) && (
              <p>{status === 'failed' ? t.callFailed : t.callSlow} <a href={direct}>{direct.replace('https://', '')}</a></p>
            )}
          </div>
        )}
        {/* cal.com draws its frame in here; it sets the frame's height to fit the month. */}
        <div ref={box} className="demo-frame" />
      </div>
    </main>
  );
}
