import { PRODUCT } from '@worktime3/shared/product';

/** The product website, in the app's language: where "More about <product>" leads. */
export function infoUrl(locale: string, base: string = import.meta.env?.VITE_INFO_URL || PRODUCT.website): string {
  return `${base.replace(/\/$/, '')}/${encodeURIComponent(locale)}/`;
}
