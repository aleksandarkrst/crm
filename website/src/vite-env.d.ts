/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Where the app runs, for the privacy policy link. Defaults to https://app.pultly.com. */
  readonly VITE_APP_URL?: string;
  /** Overrides the booking page "Book a demo" opens. Defaults to https://cal.com/pultly/demo. */
  readonly VITE_DEMO_URL?: string;
  /** The MailerLite account and embedded form newsletter signups go to; unset = not stored. */
  readonly VITE_MAILERLITE_ACCOUNT_ID?: string;
  readonly VITE_MAILERLITE_FORM_ID?: string;
  /** The site's own address in canonical and hreflang links and the sitemap. Defaults to https://pultly.com. */
  readonly VITE_SITE_URL?: string;
}

/** The year of the build, for the footer (vite.config.ts). */
declare const __BUILD_YEAR__: number;
