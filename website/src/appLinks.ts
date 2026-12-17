// Sign in and the privacy policy live in the app, not on the website.
// VITE_APP_URL overrides the app's address, e.g. for staging or local development.
const APP_URL = (import.meta.env.VITE_APP_URL || 'https://app.pultly.com').replace(/\/$/, '');

export const SIGN_IN_URL = `${APP_URL}/login`;
export const PRIVACY_URL = `${APP_URL}/privacy.html`;

export const CONTACT_EMAIL = 'hello@pultly.com';

// "Book a demo", the site's one call to action, opens Aleksandar's booking page (cal.com).
// VITE_DEMO_URL sets it at build time; until it is set, the button starts an email instead.
export const DEMO_URL = import.meta.env.VITE_DEMO_URL || `mailto:${CONTACT_EMAIL}?subject=Pultly%20demo`;
