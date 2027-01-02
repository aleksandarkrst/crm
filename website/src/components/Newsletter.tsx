import { useState, type FormEvent } from 'react';
import { useLang } from '../lang';

// Signups go to a MailerLite embedded form (Forms → Embedded forms in MailerLite), which adds
// people to its group and sends the confirmation email (double opt-in is set on the form). Both IDs
// are in the form's embed code: .../jsonp/<account id>/forms/<form id>/subscribe. They are public.
// Without them, the form only shows its thank-you message and nothing is stored.
const ACCOUNT_ID = import.meta.env.VITE_MAILERLITE_ACCOUNT_ID || '';
const FORM_ID = import.meta.env.VITE_MAILERLITE_FORM_ID || '';
const SUBSCRIBE_URL = ACCOUNT_ID && FORM_ID
  ? `https://assets.mailerlite.com/jsonp/${ACCOUNT_ID}/forms/${FORM_ID}/subscribe`
  : '';

type Status = 'idle' | 'sending' | 'done' | 'error';

/**
 * The newsletter is hidden for now (Aleksandar, CD-341 local check): set this to true to show the
 * panel again on the home page, the blog and each article, in both languages.
 */
const NEWSLETTER_ON = false;

/** The dark newsletter panel at the bottom of the home page, the blog and each article. Email only. */
export function Newsletter() {
  return NEWSLETTER_ON ? <NewsletterPanel /> : null;
}

function NewsletterPanel() {
  const { t } = useLang();
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<Status>('idle');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!SUBSCRIBE_URL) { setStatus('done'); return; }
    setStatus('sending');
    try {
      // The same fields MailerLite's own embed script sends.
      const body = new URLSearchParams({ 'fields[email]': email.trim(), 'ml-submit': '1', anticsrf: 'true' });
      const res = await fetch(SUBSCRIBE_URL, { method: 'POST', body });
      const data = (await res.json().catch(() => null)) as { success?: boolean } | null;
      setStatus(res.ok && data?.success ? 'done' : 'error');
    } catch {
      setStatus('error');
    }
  };

  return (
    <section className="in section">
      <div className="nl" data-reveal>
        <div className="blob" style={{ width: 520, height: 420, right: -160, top: -180, background: 'rgba(198,241,106,.28)', zIndex: 0 }} />
        <div className="nl-col">
          <h2 className="h2">{t.nlTitle}</h2>
          <p className="p">{t.nlSub}</p>
        </div>
        <div className="nl-col">
          {status === 'done' ? (
            <p className="nl-done" role="status">{t.nlDone}</p>
          ) : (
            <form className="nl-form" onSubmit={submit}>
              <input className="nl-input" type="email" name="email" autoComplete="email" required
                aria-label={t.nlPlaceholder} placeholder={t.nlPlaceholder} value={email}
                onChange={(e) => { setEmail(e.target.value); if (status === 'error') setStatus('idle'); }} />
              <button type="submit" className="btn lime nl-btn" disabled={status === 'sending'}>{t.nlCta}</button>
              {status === 'error' && <p className="nl-error" role="alert">{t.nlError}</p>}
              <span className="nl-note">{t.nlNote}</span>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
