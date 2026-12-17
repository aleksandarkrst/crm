// The privacy policy lives in the app, not on the website. The website has no sign-in: people get
// an account after a demo call. VITE_APP_URL overrides the app's address, e.g. for staging.
const APP_URL = (import.meta.env.VITE_APP_URL || 'https://app.pultly.com').replace(/\/$/, '');

export const PRIVACY_URL = `${APP_URL}/privacy.html`;

export const CONTACT_EMAIL = 'hello@pultly.com';

// "Book a demo", the site's one call to action, opens Aleksandar's booking page (cal.com), set at
// build time with VITE_DEMO_URL. There is no fallback: without it the buttons link nowhere.
export const DEMO_URL = import.meta.env.VITE_DEMO_URL || '';
