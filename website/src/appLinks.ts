// The privacy policy lives in the app, not on the website. The website has no sign-in: people get
// an account after a demo call. VITE_APP_URL overrides the app's address, e.g. for staging.
const APP_URL = (import.meta.env.VITE_APP_URL || 'https://app.pultly.com').replace(/\/$/, '');

export const PRIVACY_URL = `${APP_URL}/privacy.html`;

export const CONTACT_EMAIL = 'hello@pultly.com';

// "Book a demo", the site's one call to action, opens the booking page on cal.com in a new tab.
// VITE_DEMO_URL overrides it at build time.
export const DEMO_URL = import.meta.env.VITE_DEMO_URL || 'https://cal.com/pultly/demo';
