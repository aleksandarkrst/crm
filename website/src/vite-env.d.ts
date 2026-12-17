/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Where the app runs; sign in and the privacy policy link there. Defaults to https://app.pultly.com. */
  readonly VITE_APP_URL?: string;
  /** The booking page "Book a demo" opens (cal.com). Unset = an email to hello@pultly.com. */
  readonly VITE_DEMO_URL?: string;
  /** The MailerLite account and embedded form newsletter signups go to; unset = not stored. */
  readonly VITE_MAILERLITE_ACCOUNT_ID?: string;
  readonly VITE_MAILERLITE_FORM_ID?: string;
  /** The site's own address in canonical and hreflang links and the sitemap. Defaults to https://pultly.com. */
  readonly VITE_SITE_URL?: string;
}
