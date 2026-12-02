/** The product website, in the app's language: where "More about afundum" leads. */
export function infoUrl(locale: string, base: string = import.meta.env?.VITE_INFO_URL || 'https://www.afundum.com'): string {
  return `${base.replace(/\/$/, '')}/${encodeURIComponent(locale)}/`;
}
