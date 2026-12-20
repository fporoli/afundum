// Organization look and feel: colors and a logo an admin picks for their organization.
// Stored in `organizations.settings.branding`, served by GET/PUT organizations/:id/branding,
// applied by the web app's theme (theme.ts). The API and the browser validate with the same
// functions below.
//
// Keep this file erasable TypeScript (no enums, no imports) so Node tests can load it directly.

export interface OrgBranding {
  /** App bar (top header) background. */
  headerColor?: string;
  /** Page background behind the content cards (light mode only). */
  backgroundColor?: string;
  /** Navigation sidebar background (light mode only). */
  sidebarColor?: string;
  /** Logo shown in the app bar: a `data:image/...;base64,` URL. */
  logo?: string;
  /** The colorful look: colored icons in the navigation and an icon on the buttons (off by default). */
  colorful?: boolean;
  /** The app's typeface (BRANDING_FONTS; none: the system's). Self-hosted fonts, bundled with the web app. */
  font?: BrandingFont;
  /**
   * Where the navigation sits: 'top' shows its areas (the navbar's groups) in a row under the app bar and on the left
   * only the chosen area's pages; none: all of it on the left (the default; always so on a phone).
   */
  menu?: BrandingMenu;
}

/** Where the navigation sits (OrgBranding.menu): all of it on the left (default), or its areas on top. */
export const BRANDING_MENUS = ['side', 'top'] as const;
export type BrandingMenu = (typeof BRANDING_MENUS)[number];

export const BRANDING_COLOR_KEYS = ['headerColor', 'backgroundColor', 'sidebarColor'] as const;

/** The typefaces an organization may pick: the system's (default), Lato, Inter, Source Sans 3. */
export const BRANDING_FONTS = ['system', 'lato', 'inter', 'source-sans'] as const;
export type BrandingFont = (typeof BRANDING_FONTS)[number];
const isFont = (v: unknown): v is BrandingFont => (BRANDING_FONTS as readonly unknown[]).includes(v);
export type BrandingColorKey = (typeof BRANDING_COLOR_KEYS)[number];

/**
 * Longest accepted logo data URL, in characters. Stays under the API's default 100 KB JSON
 * body limit; the web app scales raster images down to logo size before upload, so a photo
 * still fits.
 */
export const MAX_LOGO_DATA_URL_LENGTH = 90_000;

export const LOGO_MIME_TYPES: readonly string[] = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml'];

export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
}

/** A base64 data URL of an accepted image type (length is checked separately). */
export function isLogoDataUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = /^data:([a-z+/]+);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  return !!m && LOGO_MIME_TYPES.includes(m[1]);
}

/** Reads stored branding leniently: keeps the valid fields, drops anything else. */
export function parseBranding(raw: unknown): OrgBranding {
  const out: OrgBranding = {};
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as Record<string, unknown>;
  for (const key of BRANDING_COLOR_KEYS) if (isHexColor(r[key])) out[key] = (r[key] as string).toLowerCase();
  if (isLogoDataUrl(r.logo) && r.logo.length <= MAX_LOGO_DATA_URL_LENGTH) out.logo = r.logo;
  if (r.colorful === true) out.colorful = true;
  if (isFont(r.font) && r.font !== 'system') out.font = r.font;
  if (r.menu === 'top') out.menu = 'top';
  return out;
}

export type BrandingResult = { ok: true; branding: OrgBranding } | { ok: false; error: 'invalid-color' | 'invalid-logo' | 'logo-too-large' | 'invalid-style' };

/**
 * Validates a full branding object to save. Missing, null and empty-string fields mean
 * "use the default"; anything else must be valid or the whole save is refused.
 */
export function validateBranding(input: unknown): BrandingResult {
  const r = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const branding: OrgBranding = {};
  for (const key of BRANDING_COLOR_KEYS) {
    const v = r[key];
    if (v === undefined || v === null || v === '') continue;
    if (!isHexColor(v)) return { ok: false, error: 'invalid-color' };
    branding[key] = v.toLowerCase();
  }
  const logo = r.logo;
  if (logo !== undefined && logo !== null && logo !== '') {
    if (!isLogoDataUrl(logo)) return { ok: false, error: 'invalid-logo' };
    if (logo.length > MAX_LOGO_DATA_URL_LENGTH) return { ok: false, error: 'logo-too-large' };
    branding.logo = logo;
  }
  const colorful = r.colorful;
  if (colorful !== undefined && colorful !== null && typeof colorful !== 'boolean') return { ok: false, error: 'invalid-style' };
  if (colorful === true) branding.colorful = true;
  const font = r.font;
  if (font !== undefined && font !== null && font !== '' && !isFont(font)) return { ok: false, error: 'invalid-style' };
  if (isFont(font) && font !== 'system') branding.font = font;
  const menu = r.menu;
  if (menu !== undefined && menu !== null && menu !== '' && !(BRANDING_MENUS as readonly unknown[]).includes(menu)) return { ok: false, error: 'invalid-style' };
  if (menu === 'top') branding.menu = 'top';
  return { ok: true, branding };
}

/** WCAG relative luminance of a `#rrggbb` color (0 = black, 1 = white). */
export function relativeLuminance(hex: string): number {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** True when text on this background should be light. */
export function isDarkColor(hex: string): boolean {
  // Crossover where white and near-black text have equal contrast.
  return relativeLuminance(hex) < 0.179;
}

/** Readable text color for a background: white on dark colors, the app's dark text otherwise. */
export function contrastTextColor(hex: string): string {
  return isDarkColor(hex) ? '#ffffff' : '#1a1f36';
}
