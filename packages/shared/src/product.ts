// The product this checkout builds: its name and addresses, in one place. The core says the product's name only through
// this file (texts through {{product}} / {{productSite}}, which t() fills; code through PRODUCT), so the same core serves
// every product built on it: afundum here, apensum (afundum with its modules) with its own copy of this file. A product
// owns this file, ProductMark.tsx, the web app's public/ icons and manifest (docs/dev/PRODUCT.md); a merge of the core
// keeps the product's own ones (.gitattributes merge=ours there).
// Never change domain, feedUidHost or slug of a running product: domain and feedUidHost are part of the calendar
// entries' UIDs people's calendars already hold (a change would show every entry twice), and slug names its servers'
// containers, folders and backups.

export const PRODUCT = {
  /** The name, as it stands in texts and mails ("Open in afundum"). */
  name: 'afundum',
  /** The deploys' prefix: an instance's containers, folders and backups are `<slug>-<env>` (scripts/product.sh). */
  slug: 'afundum',
  /** The website, where "More about afundum" leads (VITE_INFO_URL overrides it per instance). */
  website: 'https://afundum.com',
  /**
   * The website's languages, each under its own path (`/de/`): "More about afundum" opens the app's language there.
   * One language (or none): the website's front page itself.
   */
  siteLanguages: ['en'] as readonly string[],
  /** The website's host as shown in texts ("Website afundum.com"). */
  siteHost: 'afundum.com',
  /** The mail domain: the UIDs of Termine and module entries (`<uuid>@afundum.com`, `<module>-<uid>@afundum.com`). */
  domain: 'afundum.com',
  /** The host part of the absence feeds' UIDs (`absence-<id>@afundum`). */
  feedUidHost: 'afundum',
  /** The default contact address (EVENTS_MAILBOX, CONTACT_EMAIL override it per instance). */
  mail: 'info@afundum.com',
  /** Where the source code is (About dialog, AGPL). */
  sourceUrl: 'https://github.com/fporoli/afundum',
} as const;

/** The mail domain as a regular expression's text (the UIDs' patterns in ical.ts and calendar-items.ts). */
export const PRODUCT_DOMAIN_PATTERN = PRODUCT.domain.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The texts' product placeholders with their values: `{{product}}` (the name) and `{{productSite}}` (the site's host). */
export const PRODUCT_VARS: Readonly<Record<string, string>> = { product: PRODUCT.name, productSite: PRODUCT.siteHost };

/** A text with `{{product}}` and `{{productSite}}` filled in; every other placeholder stays as it is. */
export function withProduct(text: string): string {
  return text.includes('{{product') ? text.replace(/\{\{(product|productSite)\}\}/g, (_, k: string) => PRODUCT_VARS[k]) : text;
}
