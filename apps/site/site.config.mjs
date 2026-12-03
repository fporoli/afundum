// Settings of the website. The build reads them; the `site` workflow can override the
// SITE_* environment variables. The legal notice (Impressum) needs the operator's name and
// address: a `--strict` build (the deploy) fails while any of the required fields is empty.
export default {
  /** Public hostname, without www (www redirects here). */
  domain: process.env.SITE_DOMAIN || 'afundum.com',
  /**
   * The live demo (sample data, demo accounts on its login page): every "Demo" button. Empty (no demo instance yet):
   * the buttons say "Get started" and lead to the open-source page's section on running afundum.
   */
  // The public demo (the vps workflow's `demo` instance, reset every two hours); SITE_DEMO_URL='' builds without it.
  demoUrl: process.env.SITE_DEMO_URL ?? 'https://appdemo.afundum.com',
  /**
   * The app's web address for the "Log in" button (customers); empty hides the button. The demo's own address counts as
   * none: its button is "Demo login".
   */
  appUrl: process.env.SITE_APP_URL && process.env.SITE_APP_URL !== (process.env.SITE_DEMO_URL ?? 'https://appdemo.afundum.com') ? process.env.SITE_APP_URL : '',
  /**
   * The contact form's target: the afundum API's `public/contact` (it mails the message to
   * CONTACT_EMAIL). Empty = no form, only the e-mail link.
   */
  contactUrl: process.env.SITE_CONTACT_URL || '',
  /** The public source code (AGPL-3.0): footer, home page and security page. Empty = not mentioned. */
  sourceUrl: process.env.SITE_SOURCE_URL ?? 'https://github.com/fporoli/afundum',
  /** Where contact mail goes (mailto links). */
  email: process.env.SITE_EMAIL || 'info@afundum.com',
  /** Who runs the website (legal notice). A person for now: there is no company yet. */
  operator: {
    name: 'Fabio Poroli',
    street: 'Im Riet 18',
    /** Postcode and place. */
    city: '8260 Stein am Rhein',
    country: 'Schweiz / Suisse / Svizzera / Switzerland',
    /**
     * Shown only after a click ("Show phone number", static/assets/reveal.js): the page holds it
     * encoded, so crawlers and scrapers reading the HTML don't find it. Empty = no phone anywhere.
     */
    phone: '+41 79 746 30 88',
    /** Optional: someone else responsible for the content, UID once there is a company. */
    responsible: '',
    uid: '',
  },
  about: {
    /** Portrait (file in static/assets/). Empty = initials. */
    photo: '/assets/portrait.jpg',
    /** Full profile address, e.g. https://www.linkedin.com/in/... Empty = no link. */
    linkedin: 'https://www.linkedin.com/in/fabioporoli/',
  },
};

export const REQUIRED_OPERATOR_FIELDS = ['name', 'street', 'city'];
