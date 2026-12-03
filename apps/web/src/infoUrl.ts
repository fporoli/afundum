import { PRODUCT } from '@apensum/shared/product';

/**
 * The product website, where "More about <product>" leads: in the app's language where the site has its languages
 * under their own paths (`PRODUCT.siteLanguages`, e.g. `/de/`), else its front page.
 */
export function infoUrl(locale: string, base: string = import.meta.env?.VITE_INFO_URL || PRODUCT.website,
  languages: readonly string[] = PRODUCT.siteLanguages): string {
  const root = base.replace(/\/$/, '');
  if (languages.length < 2) return `${root}/`;
  return `${root}/${encodeURIComponent(languages.includes(locale) ? locale : languages[0])}/`;
}
