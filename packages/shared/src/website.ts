// The organization's website (module "website", docs/dev/FEATURES.md "Website"): pages in Markdown with blocks, served
// as HTML at <name>.<SITES_DOMAIN> (website.controller.ts, public-site.controller.ts) and edited on the Website page
// (Website.tsx). The API and the web apply the same rules from here.

/** Names a website may not take: the instances' own hosts and what could pass for them. */
export const RESERVED_SITE_NAMES: readonly string[] = [
  'app', 'api', 'www', 'auth', 'mail', 'smtp', 'imap', 'admin', 'portainer', 'demo', 'test', 'prod', 'preprod', 'staging',
  'apppp', 'apipp', 'appdemo', 'apidemo', 'apptest', 'apitest', 'wwwpp', 'status', 'support', 'help', 'docs', 'login', 'sso',
  'authpp', 'authdemo', 'authtest', 'sites', 'web', 'ftp', 'cdn', 'assets', 'static', 'ns1', 'ns2', 'mx', 'webmail', 'autodiscover',
];

const NAME = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;

/** A website's name (its subdomain): 3 to 40 of a-z, 0-9 and inner hyphens, none of the reserved ones; else null. */
export function cleanSiteName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase();
  return NAME.test(s) && !s.includes('--') && !RESERVED_SITE_NAMES.includes(s) ? s : null;
}

/** The website's name of a request's host (`fc-muster.apensum.ch:443` -> `fc-muster`), when it is one label below `domain`. */
export function siteNameOfHost(host: string | null | undefined, domain: string | null | undefined): string | null {
  if (!host || !domain) return null;
  const h = host.trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
  const d = domain.trim().toLowerCase().replace(/^\.+|\.+$/g, '');
  if (!d || !h.endsWith(`.${d}`)) return null;
  const label = h.slice(0, -(d.length + 1));
  return NAME.test(label) ? label : null;
}

/** A host as a request names it: lower case, without its port and a final dot. */
export function plainHost(host: string | null | undefined): string {
  return (host ?? '').trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
}

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * A website's own domain as entered (`www.fc-beispiel.ch`, also with `https://`, a path or upper case): always
 * `www.` and at least a name and a top-level domain below it, at most 253 characters; '' for none, null when it is no
 * such domain. Only `www.`: it can point to the site by a CNAME, which still holds when the server's address changes
 * (the bare domain is forwarded to it by its registrar).
 */
export function cleanOwnDomain(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/?#].*$/, '').replace(/\.$/, '');
  if (v === '') return '';
  if (v.length > 253 || !v.startsWith('www.')) return null;
  const labels = v.split('.');
  if (labels.length < 3 || !labels.every((l) => LABEL.test(l)) || !/^[a-z]{2,63}$/.test(labels[labels.length - 1])) return null;
  return v;
}

/** The TXT record that proves an own domain is the organization's: its name and the value it must hold. */
export function ownDomainRecord(domain: string, token: string): { name: string; value: string } {
  return { name: `_site-verify.${domain}`, value: `site-verify=${token}` };
}

/** A website's address. */
export function siteUrl(name: string, domain: string, secure = true): string {
  return `${secure ? 'https' : 'http'}://${name}.${domain}/`;
}

const PATH = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** A page's path: '' for the home page, else 1 to 60 of a-z, 0-9 and single hyphens; null when invalid. */
export function cleanPagePath(v: unknown): string | null {
  if (v === '' ) return '';
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase();
  return s === '' ? '' : s.length <= 60 && PATH.test(s) ? s : null;
}

/**
 * The members' page of a website: a module's page of the app (the club's helper page), served at the site's own
 * address by the edge proxy (docs/dev/FEATURES.md "Website", "Members' page"); every one of these paths leads to it,
 * links and the menu take the one in the site's language.
 */
export const MEMBERS_PATHS = { de: 'mitglieder', fr: 'membres', it: 'soci', en: 'members' } as const;
/** The members' page in the site's menu. */
export const MEMBERS_TITLES = { de: 'Mitglieder', fr: 'Membres', it: 'Soci', en: 'Members' } as const;

/** The language of a members' page path (`/mitglieder`, `/membres/`), null for any other path. */
export function membersPathLanguage(path: string | null | undefined): 'de' | 'fr' | 'it' | 'en' | null {
  const p = (path ?? '').toLowerCase().replace(/^\/+|\/+$/g, '');
  const hit = (Object.entries(MEMBERS_PATHS) as [keyof typeof MEMBERS_PATHS, string][]).find(([, v]) => v === p);
  return hit ? hit[0] : null;
}

/** Paths no page may take: the members' page's, and what the proxy sends to the app (its files under `assets`). */
export const RESERVED_PAGE_PATHS: readonly string[] = [...Object.values(MEMBERS_PATHS), 'assets', 'public'];

/** A path made from a title (`Über uns` -> `ueber-uns`). */
export function pathFromTitle(title: string): string {
  const map: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss', é: 'e', è: 'e', ê: 'e', à: 'a', â: 'a', ç: 'c', ô: 'o', î: 'i', ï: 'i', ù: 'u', û: 'u' };
  return title
    .toLowerCase()
    .replace(/[äöüßéèêàâçôîïùû]/g, (c) => map[c] ?? c)
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
}

/** The longest a page's text may be, and how many pages a website has at most. */
export const MAX_PAGE_BODY = 20_000;
export const MAX_PAGE_TITLE = 120;
/** Per language; an installation may allow another number (`WEBSITE_MAX_PAGES`, the API's website-limits.ts). */
export const MAX_PAGES = 40;
/** The line over a page's title picture. */
export const MAX_HERO_TEXT = 200;

/**
 * The languages a site may be in. Its main language is the site's (`websites.language`), its pages at the root; a page
 * in another one (`website_pages.language`, 222) is under that language's code (`/fr`, `/fr/equipe`).
 */
export const SITE_LANGUAGES = ['de', 'fr', 'it', 'en'] as const;
export type SiteLanguage = (typeof SITE_LANGUAGES)[number];

/** A site's language, else German. */
export function cleanSiteLanguage(v: unknown): SiteLanguage {
  return (SITE_LANGUAGES as readonly unknown[]).includes(v) ? (v as SiteLanguage) : 'de';
}

/** A language's code when a site may be in it, else null. */
export function siteLanguageOf(v: unknown): SiteLanguage | null {
  const s = typeof v === 'string' ? v.trim().toLowerCase().slice(0, 2) : '';
  return (SITE_LANGUAGES as readonly string[]).includes(s) ? (s as SiteLanguage) : null;
}

/** A page's path from the site's root: its own in the main language (`language` null), else under the code (`fr/equipe`, `fr`). */
export function sitePath(language: SiteLanguage | null | undefined, path: string): string {
  return language ? (path ? `${language}/${path}` : language) : path;
}

/** A path from the site's root as the language its first part names and the page's own path (`fr/equipe`); null for a path of the main language. */
export function splitSitePath(path: string): { language: SiteLanguage; path: string } | null {
  const m = /^(de|fr|it|en)(?:\/(.*))?$/.exec(path);
  return m ? { language: m[1] as SiteLanguage, path: (m[2] ?? '').replace(/\/+$/, '') } : null;
}

/** A path from the site's root (`equipe`, `fr/equipe`, `fr`, '' for home) in small letters; null when no page can have it. */
export function cleanSitePath(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase().replace(/^\/+|\/+$/g, '');
  const own = cleanPagePath(s);
  if (own !== null) return own;
  const at = splitSitePath(s);
  return at && cleanPagePath(at.path) !== null ? s : null;
}

/**
 * The designs a site is drawn in: classic (a colored bar, the page on a card), modern (white, wide, large type),
 * friendly (soft colors, rounded, serif titles), sporty (a dark bar, bold capitals, slanted stripes), journal (a serif
 * newspaper column, rules instead of cards), dark (a dark page, the color as a glow), sidebar (logo and menu in a
 * column on the left), playful (a dotted color, white rounded cards, a tilted title picture), bold (a deep bar in the
 * color, wide capitals, a large title picture, cards with pictures), landing (open and wide, the bar over the title
 * picture, large centered titles in Montserrat), elegant (a calm serif in Source Serif 4, light colors, thin rules).
 */
export const SITE_TEMPLATES = ['classic', 'modern', 'friendly', 'sporty', 'journal', 'dark', 'sidebar', 'playful', 'bold', 'landing', 'elegant'] as const;
export type SiteTemplate = (typeof SITE_TEMPLATES)[number];

/** A design's id, else the classic one. */
export function cleanTemplate(v: unknown): SiteTemplate {
  return (SITE_TEMPLATES as readonly unknown[]).includes(v) ? (v as SiteTemplate) : 'classic';
}

/** The designs whose page is a card: a band spans the card, not the window. */
export const CARD_TEMPLATES: readonly SiteTemplate[] = ['classic', 'friendly', 'sidebar', 'playful'];

/**
 * The typefaces a site may choose for its text and its titles (none: the design's own), served by the site itself
 * (`/_fonts/<font>-<400|700|400i>.woff2`, the Latin subset; nothing loads from elsewhere): the app's three, a serif
 * and a title face, and those many old sites are in (an import finds the nearest, website-look.ts).
 */
export const SITE_FONTS = ['lato', 'inter', 'source-sans-3', 'source-serif-4', 'montserrat', 'archivo', 'merriweather', 'nunito', 'open-sans', 'oswald', 'playfair-display', 'poppins', 'raleway', 'roboto'] as const;
export type SiteFont = (typeof SITE_FONTS)[number];
export const SITE_FONT_NAMES: Readonly<Record<SiteFont, string>> = { lato: 'Lato', inter: 'Inter', 'source-sans-3': 'Source Sans 3', 'source-serif-4': 'Source Serif 4', montserrat: 'Montserrat',
  archivo: 'Archivo', merriweather: 'Merriweather', nunito: 'Nunito', 'open-sans': 'Open Sans', oswald: 'Oswald', 'playfair-display': 'Playfair Display', poppins: 'Poppins', raleway: 'Raleway', roboto: 'Roboto' };

/** The weight of very bold titles (`SiteLook.weight` heavy): 800, or the nearest a typeface has. */
export function heavyWeight(font: SiteFont): '700' | '800' | '900' {
  return font === 'oswald' ? '700' : font === 'lato' ? '900' : '800';
}

/** A typeface's id, else null (the design's own). */
export function cleanSiteFont(v: unknown): SiteFont | null {
  return (SITE_FONTS as readonly unknown[]).includes(v) ? (v as SiteFont) : null;
}

/**
 * How a piece for another website looks (docs/dev/FEATURES.md "Website", "Embedding"): the accent color (#rrggbb,
 * lower case; null: the organization's), a typeface (null: the site's) and light text for a dark page around it.
 * It travels in the piece's address as one segment (`/_embed/<segment>/events`), so the links and forms inside the
 * frame keep it; never free CSS.
 */
export interface EmbedLook { accent: string | null; font: SiteFont | null; light: boolean }

/** A look as its address segment (`look-<hex|x>-<font|x>-<l|d>`); '' for the site's own look. */
export function embedLookSegment(look: EmbedLook): string {
  const accent = look.accent && /^#[0-9a-f]{6}$/i.test(look.accent) ? look.accent.slice(1).toLowerCase() : null;
  const font = cleanSiteFont(look.font);
  if (!accent && !font && !look.light) return '';
  return `look-${accent ?? 'x'}-${font ?? 'x'}-${look.light ? 'l' : 'd'}`;
}

/** A look from its address segment, else null (anything not exactly one: the address is not a piece's). */
export function readEmbedLook(segment: unknown): EmbedLook | null {
  const m = typeof segment === 'string' ? /^look-([0-9a-f]{6}|x)-([a-z0-9-]{1,20})-([ld])$/.exec(segment) : null;
  if (!m) return null;
  const font = m[2] === 'x' ? null : cleanSiteFont(m[2]);
  if (m[2] !== 'x' && !font) return null;
  return { accent: m[1] === 'x' ? null : `#${m[1]}`, font, light: m[3] === 'l' };
}

/** The typefaces a design brings itself (where the site chooses none). */
export const DESIGN_FONTS: Readonly<Partial<Record<SiteTemplate, { text?: SiteFont; heading?: SiteFont }>>> = {
  landing: { text: 'inter', heading: 'montserrat' },
  elegant: { text: 'source-sans-3', heading: 'source-serif-4' },
};

/** The site's typeface of the organization's own (its branding's `font`, Organization settings), else null (the system's). */
export function orgSiteFont(font: unknown): SiteFont | null {
  return font === 'lato' || font === 'inter' ? font : font === 'source-sans' ? 'source-sans-3' : null;
}

/**
 * The typefaces a site is drawn in: its own choice, else the organization's (`org`, orgSiteFont) for the text, else its
 * design's; titles its own choice, else the design's, else the text's (null: the design's stack of the system's).
 */
export function siteFonts(template: SiteTemplate, text: SiteFont | null, heading: SiteFont | null, org: SiteFont | null = null): { text: SiteFont | null; heading: SiteFont | null } {
  const own = DESIGN_FONTS[template] ?? {};
  return { text: text ?? org ?? own.text ?? null, heading: heading ?? own.heading ?? null };
}

/** Each typeface's CSS font stack, as the site and its members' page draw it. */
export const SITE_FONT_STACKS: Readonly<Record<SiteFont, string>> = {
  lato: '"Lato",system-ui,sans-serif',
  inter: '"Inter",system-ui,sans-serif',
  'source-sans-3': '"Source Sans 3",system-ui,sans-serif',
  'source-serif-4': '"Source Serif 4",Georgia,"Times New Roman",serif',
  montserrat: '"Montserrat",system-ui,sans-serif',
  archivo: '"Archivo",system-ui,sans-serif',
  merriweather: '"Merriweather",Georgia,"Times New Roman",serif',
  nunito: '"Nunito",system-ui,sans-serif',
  'open-sans': '"Open Sans",system-ui,sans-serif',
  oswald: '"Oswald","Arial Narrow",system-ui,sans-serif',
  'playfair-display': '"Playfair Display",Georgia,"Times New Roman",serif',
  poppins: '"Poppins",system-ui,sans-serif',
  raleway: '"Raleway",system-ui,sans-serif',
  roboto: '"Roboto",system-ui,sans-serif',
};

/**
 * The @font-face rules of a site's typefaces, their files at `base` (`_fonts/` on the site: `<font>-400.woff2`, `-700`,
 * `-400i`); `titles`: the titles' typeface also very bold (`heavy`) or bold and slanted (`italic`), as a look asks.
 */
export function siteFontFaces(fonts: readonly (SiteFont | null)[], base: string, titles: { font: SiteFont | null; heavy: boolean; italic: boolean } | null = null): string[] {
  return [...new Set(fonts.filter((f): f is SiteFont => !!f))].flatMap((f) => {
    // Oswald has no italic: the browser slants it.
    const files = [['400', ''], ['700', ''], ...(f === 'oswald' ? [] : [['400', 'i']]), ...(f === titles?.font && titles.heavy && heavyWeight(f) !== '700' ? [[heavyWeight(f), '']] : []),
      ...(f === titles?.font && titles.italic && f !== 'oswald' ? [['700', 'i']] : [])];
    return files.map(([w, i]) => `@font-face{font-family:"${SITE_FONT_NAMES[f]}";font-style:${i ? 'italic' : 'normal'};font-weight:${w};font-display:swap;src:url(${base}${f}-${w}${i}.woff2) format("woff2")}`);
  });
}

/**
 * A website's own look (`websites.look`, taken from the old site by an import, website-look.ts): drawn over its design,
 * for the website only (the app keeps the organization's colors and logo). What is missing is the design's.
 */
export interface SiteLook {
  /** Colors (#rrggbb): the accent (buttons, details), the page's ground and text, the titles, the bar on top, the footer. */
  accent?: string; ground?: string; ink?: string; title?: string; bar?: string; foot?: string;
  /** The titles: their weight, in capitals, slanted, set tight. */
  weight?: 'normal' | 'bold' | 'heavy'; caps?: boolean; italic?: boolean; tight?: boolean;
  /** The corners of cards and pictures, and of buttons (999: round ends), in pixels; buttons in capitals. */
  radius?: number; button?: number; buttonCaps?: boolean;
  /** The logo (a data: URL); `logoOnly`: it names the site, so its title does not stand beside it. */
  logo?: string; logoOnly?: boolean;
}

export const SITE_LOOK_COLORS = ['accent', 'ground', 'ink', 'title', 'bar', 'foot'] as const;
export type SiteLookColor = (typeof SITE_LOOK_COLORS)[number];
/** Longest logo of a website's own look, as a data: URL (about 180 KB; it stands in no page, the site serves it). */
export const MAX_SITE_LOGO = 245_000;

/** A look as stored or sent, its unusable parts left out; null when nothing is left. */
export function cleanSiteLook(raw: unknown): SiteLook | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const out: SiteLook = {};
  for (const k of SITE_LOOK_COLORS) if (typeof r[k] === 'string' && /^#[0-9a-f]{6}$/i.test(r[k])) out[k] = r[k].toLowerCase();
  if (r.weight === 'normal' || r.weight === 'bold' || r.weight === 'heavy') out.weight = r.weight;
  for (const k of ['caps', 'italic', 'tight', 'buttonCaps', 'logoOnly'] as const) if (typeof r[k] === 'boolean') out[k] = r[k];
  for (const [k, max] of [['radius', 40], ['button', 999]] as const) if (typeof r[k] === 'number' && Number.isFinite(r[k])) out[k] = Math.round(Math.min(max, Math.max(0, r[k])));
  if (typeof r.logo === 'string' && r.logo.length <= MAX_SITE_LOGO && /^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/]+={0,2}$/.test(r.logo)) out.logo = r.logo;
  if (!out.logo) delete out.logoOnly;
  return Object.keys(out).length ? out : null;
}

/** What an import found the old site to look like (`website_imports.design`), and what it replaced (`websites.look_before`). */
export interface SiteDesign { template: SiteTemplate; font: SiteFont | null; headingFont: SiteFont | null; look: SiteLook | null; customCss?: string; customHtml?: string; background?: SiteBackground | null }

export function readSiteDesign(raw: unknown): SiteDesign | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  return { template: cleanTemplate(r.template), font: cleanSiteFont(r.font), headingFont: cleanSiteFont(r.headingFont), look: cleanSiteLook(r.look),
    customCss: typeof r.customCss === 'string' ? r.customCss.slice(0, MAX_CUSTOM_CSS) : '', customHtml: typeof r.customHtml === 'string' ? r.customHtml.slice(0, MAX_CUSTOM_HTML) : '', background: cleanSiteBackground(r.background) };
}

/** The menu entry of the members' page: its own title at most this long (empty: the language's, MEMBERS_TITLES). */
export const MAX_MEMBERS_TITLE = 40;

/**
 * A block on its own line, `[[events]]`: the next dates, the public documents, a module's (e.g. `club_join`); it may
 * have parameters, `[[contact title="Kursanmeldung" choice="Tag: 29.09. | 30.09."]]` (`key="value"`, a key again and
 * again, values without double quotes).
 */
const BLOCK = /^\[\[([a-z][a-z0-9_]{1,40})((?:\s+[a-z]{1,20}="[^"\n]*")*)\s*\]\]$/;
const BLOCK_PARAM = /([a-z]{1,20})="([^"\n]*)"/g;

/** A block's parameters in their order (a key may come more than once). */
export type BlockParams = readonly (readonly [string, string])[];

export type PagePart = { kind: 'text'; markdown: string } | { kind: 'block'; id: string; params: BlockParams };

/** A page's text cut at its blocks (lines that hold only `[[id]]`), in order; empty text between them left out. */
export function pageParts(body: string): PagePart[] {
  const out: PagePart[] = [];
  let text: string[] = [];
  const flush = () => {
    const markdown = text.join('\n').trim();
    if (markdown) out.push({ kind: 'text', markdown });
    text = [];
  };
  for (const line of body.replace(/\r\n?/g, '\n').split('\n')) {
    const m = BLOCK.exec(line.trim());
    if (m) {
      flush();
      out.push({ kind: 'block', id: m[1], params: [...m[2].matchAll(BLOCK_PARAM)].map((p) => [p[1], p[2]] as const) });
    } else {
      text.push(line);
    }
  }
  flush();
  return out;
}

/** A block's line with its parameters (values: double quotes and line breaks become plain ones, empty ones left out). */
export function blockLine(id: string, params: BlockParams = []): string {
  const kept = params.map(([k, v]) => [k, v.replace(/"/g, '\u201d').replace(/\s*\n\s*/g, ' ').trim()] as const).filter(([, v]) => v);
  return `[[${id}${kept.map(([k, v]) => ` ${k}="${v}"`).join('')}]]`;
}

/**
 * A question of the contact form (`[[contact ...]]`): a line of text (`text="Question"`), a choice of one
 * (`choice="Question: a | b | c"`), of several (`multi="Question: a | b"`) or a tick (`check="Statement"`); a `*` at
 * the end of the question makes it required.
 */
export const CONTACT_FIELD_TYPES = ['text', 'choice', 'multi', 'check'] as const;
export type ContactFieldType = (typeof CONTACT_FIELD_TYPES)[number];
export interface ContactField { type: ContactFieldType; label: string; required: boolean; options: string[] }

/** The contact form a block's parameters ask for: a title, a line under it (when, what), its questions. */
export interface ContactSpec { title: string; when: string; fields: ContactField[] }

/** The most questions a contact form asks, answers a choice offers, and how long a question, an answer, a title may be. */
export const MAX_CONTACT_FIELDS = 12;
export const MAX_CONTACT_OPTIONS = 20;
export const MAX_CONTACT_LABEL = 200;
export const MAX_CONTACT_OPTION = 100;
export const MAX_CONTACT_ANSWER = 500;

/** The contact form of a block's parameters; unknown keys, empty questions and choices without answers left out. */
export function contactSpec(params: BlockParams): ContactSpec {
  const spec: ContactSpec = { title: '', when: '', fields: [] };
  for (const [key, raw] of params) {
    const value = raw.trim();
    if (key === 'title') spec.title = value.slice(0, MAX_CONTACT_LABEL);
    else if (key === 'when') spec.when = value.slice(0, MAX_CONTACT_LABEL);
    else if ((CONTACT_FIELD_TYPES as readonly string[]).includes(key) && spec.fields.length < MAX_CONTACT_FIELDS) {
      const type = key as ContactFieldType;
      const withOptions = type === 'choice' || type === 'multi';
      const colon = withOptions ? value.indexOf(':') : -1;
      let label = (colon >= 0 ? value.slice(0, colon) : value).trim();
      const required = label.endsWith('*');
      if (required) label = label.slice(0, -1).trim();
      const options = colon >= 0 ? [...new Set(value.slice(colon + 1).split('|').map((o) => o.trim().slice(0, MAX_CONTACT_OPTION)).filter(Boolean))].slice(0, MAX_CONTACT_OPTIONS) : [];
      if (!label || (withOptions && !options.length)) continue;
      spec.fields.push({ type, label: label.slice(0, MAX_CONTACT_LABEL), required, options });
    }
  }
  return spec;
}

/** A contact form's parameters, as `contactSpec` reads them back. */
export function contactParams(spec: ContactSpec): [string, string][] {
  const clean = (v: string) => v.replace(/[|:]/g, ' ').replace(/\s+/g, ' ').trim();
  const out: [string, string][] = [];
  if (spec.title.trim()) out.push(['title', spec.title.trim()]);
  if (spec.when.trim()) out.push(['when', spec.when.trim()]);
  for (const f of spec.fields) {
    const label = (f.type === 'choice' || f.type === 'multi' ? clean(f.label) : f.label.trim()) + (f.required ? '*' : '');
    if (!label.replace('*', '')) continue;
    const options = f.options.map((o) => o.replace(/\|/g, '/').trim()).filter(Boolean);
    if ((f.type === 'choice' || f.type === 'multi') && !options.length) continue;
    out.push([f.type, f.type === 'choice' || f.type === 'multi' ? `${label}: ${options.join(' | ')}` : label]);
  }
  return out;
}

/** The core's blocks: the dates and news posts marked for the website, the library's public documents, the albums, the contact form, the lists marked for it. */
export const CORE_WEBSITE_BLOCKS: readonly string[] = ['events', 'news', 'library', 'gallery', 'contact', 'lists', 'directory'];

/**
 * Lines that lay a page out rather than show something: `[[columns]]` starts two columns, `[[next]]` goes on in the
 * second, `[[end]]` ends them (an unended one ends with the page); `[[tiles]]` starts tiles (`splitTiles`; `shape="upright"`
 * for upright pictures), which `[[end]]` ends too; `[[subpages]]` shows the page's subpages as tiles. No block may take these ids.
 */
export const LAYOUT_BLOCKS: readonly string[] = ['columns', 'next', 'end', 'tiles', 'subpages', 'band', 'box', 'button'];

/**
 * Sections: `[[band]]` starts a band across the page (`color="accent"`, the organization's color, `"light"` or
 * `"dark"`; `align="center"`; the first own picture of its text goes behind it, with the text over it), `[[box]]` a
 * highlighted box; `[[end]]` ends either (an unended one ends with the page; a band ends a band before it, a box a box).
 */
export const BAND_COLORS = ['accent', 'light', 'dark'] as const;
export type BandColor = (typeof BAND_COLORS)[number];
export interface BandOptions { color: BandColor; center: boolean }

/** A band's color and alignment from its line (unknown values: the organization's color, on the left). */
export function bandOptions(params: BlockParams): BandOptions {
  const get = (k: string) => params.find(([key]) => key === k)?.[1].trim().toLowerCase();
  const color = get('color');
  return { color: (BAND_COLORS as readonly (string | undefined)[]).includes(color) ? color as BandColor : 'accent', center: get('align') === 'center' };
}

/** A button: `[[button text="Mitglied werden" link="/mitmachen"]]` (`style="outline"` drawn as a line); buttons one after the other stand in a row. */
export const MAX_BUTTON_TEXT = 60;
export interface SiteButton { text: string; link: string; outline: boolean }

/** A button from its line; null without a text or a link. */
export function buttonOf(params: BlockParams): SiteButton | null {
  const get = (k: string) => params.find(([key]) => key === k)?.[1].trim() ?? '';
  const text = get('text').slice(0, MAX_BUTTON_TEXT);
  const link = get('link');
  return text && link ? { text, link, outline: get('style').toLowerCase() === 'outline' } : null;
}

/**
 * Where a button leads: a page of the site (`/kontakt` or `kontakt`, from the site's root `base`), a place on the page
 * (`#…`), another website (http, https) or an address (mailto); null for anything else.
 */
export function buttonHref(link: string, base: string): string | null {
  const l = link.trim();
  if (/^(https?:\/\/|mailto:|#)/i.test(l)) return l;
  const path = l.replace(/^\/+/, '');
  return /^[a-z0-9-]*(?:\/[a-z0-9-]+)*\/?(?:[?#][^\s"<>]*)?$/i.test(path) ? `${base}/${path}` : null;
}

/** A page as drawn: its text, blocks and the parts its layout lines make, each holding its own (`pageTree`). */
export type PageNode =
  | { kind: 'text'; markdown: string }
  | { kind: 'block'; id: string; params: BlockParams }
  | { kind: 'tiles'; markdown: string; /** Its pictures upright (`shape="upright"`: people). */ upright?: true }
  | { kind: 'subpages' }
  | { kind: 'columns'; columns: PageNode[][] }
  | { kind: 'band'; options: BandOptions; picture: string | null; children: PageNode[] }
  | { kind: 'box'; children: PageNode[] }
  | { kind: 'buttons'; buttons: SiteButton[] };

/**
 * A page's parts as the site draws them (the API's `pageBodyHtml`, the editor's preview): columns, bands and boxes
 * hold what comes up to their `[[end]]` (the innermost ends first), tiles gather the text up to theirs (any other
 * block ends them too), buttons one after the other make one row, a button without text or link is left out.
 */
export function pageTree(body: string): PageNode[] {
  const root: PageNode[] = [];
  type Holder = Extract<PageNode, { kind: 'columns' | 'band' | 'box' }>;
  const open: Holder[] = [];
  let tiles: string[] | null = null;
  let upright = false;
  const here = (): PageNode[] => {
    const top = open[open.length - 1];
    if (!top) return root;
    return top.kind === 'columns' ? top.columns[top.columns.length - 1] : top.children;
  };
  const closeTiles = () => {
    if (tiles) here().push({ kind: 'tiles', markdown: tiles.join('\n\n'), ...(upright ? { upright } : {}) });
    tiles = null;
  };
  // Ends the innermost open one of a kind and everything opened in it.
  const closeLast = (kind: Holder['kind']) => {
    for (let i = open.length - 1; i >= 0; i--) if (open[i].kind === kind) { open.length = i; return; }
  };
  const start = (node: Holder) => {
    here().push(node);
    open.push(node);
  };
  for (const part of pageParts(body)) {
    if (tiles) {
      if (part.kind === 'text') { tiles.push(part.markdown); continue; }
      closeTiles();
      if (part.id === 'end') continue;
    }
    if (part.kind === 'text') { here().push(part); continue; }
    switch (part.id) {
      case 'tiles':
        tiles = [];
        upright = part.params.some(([k, v]) => k === 'shape' && v.trim().toLowerCase() === 'upright');
        break;
      case 'subpages': here().push({ kind: 'subpages' }); break;
      case 'columns':
        if (open[open.length - 1]?.kind === 'columns') open.pop();
        start({ kind: 'columns', columns: [[]] });
        break;
      case 'next': {
        const top = open[open.length - 1];
        if (top?.kind === 'columns' && top.columns.length === 1) top.columns.push([]);
        break;
      }
      case 'end': open.pop(); break;
      case 'band':
        closeLast('band');
        start({ kind: 'band', options: bandOptions(part.params), picture: null, children: [] });
        break;
      case 'box':
        closeLast('box');
        start({ kind: 'box', children: [] });
        break;
      case 'button': {
        const button = buttonOf(part.params);
        if (!button) break;
        const list = here();
        const last = list[list.length - 1];
        if (last?.kind === 'buttons') last.buttons.push(button);
        else list.push({ kind: 'buttons', buttons: [button] });
        break;
      }
      default: here().push(part);
    }
  }
  closeTiles();
  // A band's first own picture goes behind it.
  const pictures = (nodes: PageNode[]) => {
    for (const n of nodes) {
      if (n.kind === 'columns') n.columns.forEach(pictures);
      if (n.kind === 'box') pictures(n.children);
      if (n.kind !== 'band') continue;
      pictures(n.children);
      const at = n.children.findIndex((c) => c.kind === 'text' && PICTURE.test(c.markdown));
      if (at < 0) continue;
      const text = n.children[at] as { kind: 'text'; markdown: string };
      const pic = PICTURE.exec(text.markdown)!;
      n.picture = pic[1].slice(4).toLowerCase();
      const rest = text.markdown.replace(pic[0], '').trim();
      if (rest) n.children[at] = { kind: 'text', markdown: rest };
      else n.children.splice(at, 1);
    }
  };
  pictures(root);
  return root;
}

/** A tile: its title, where it leads (a link in its heading), its picture (a page's own, `doc:<id>`) and its text (Markdown). */
export interface Tile { title: string; href: string | null; picture: string | null; text: string }

const TILE_HEADING = /^\s{0,3}###\s+(.*)$/;
const HEADING_LINK = /^\[([^\]]+)\]\(([^)\s]+)\)\s*$/;
const PICTURE = /!\[[^\]]*\]\((doc:[0-9a-f-]{36})\)/i;

/**
 * The text between `[[tiles]]` and `[[end]]` as tiles: each `### heading` starts one (`### [Title](/path)` makes the
 * tile lead there), its first own picture goes on top, the rest is its text; what comes before the first heading
 * stays text above them (`intro`).
 */
export function splitTiles(markdown: string): { intro: string; tiles: Tile[] } {
  const intro: string[] = [];
  const tiles: { head: string; lines: string[] }[] = [];
  for (const line of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    const m = TILE_HEADING.exec(line);
    if (m) tiles.push({ head: m[1].trim(), lines: [] });
    else if (tiles.length) tiles[tiles.length - 1].lines.push(line);
    else intro.push(line);
  }
  return {
    intro: intro.join('\n').trim(),
    tiles: tiles.map(({ head, lines }) => {
      const link = HEADING_LINK.exec(head);
      let body = lines.join('\n');
      const pic = PICTURE.exec(body);
      if (pic) body = body.replace(pic[0], '');
      return { title: link ? link[1].trim() : head, href: link ? link[2] : null, picture: pic ? pic[1].slice(4).toLowerCase() : null, text: body.trim() };
    }),
  };
}

/** A page as the menu and the subpages' tiles see it. */
export interface MenuPage { id: string; path: string; title: string; inMenu: boolean; parentId: string | null; /** Its group in the submenu it stands in ('' or none: without). */ group?: string }
export interface MenuItem { id: string; path: string; title: string; children: MenuItem[]; group?: string }
/** The longest title of a submenu's group. */
export const MAX_MENU_GROUP = 60;

/** A submenu's pages by their groups, those without one first, each group where its first page stands. */
export function menuGroups<P extends { group?: string }>(children: readonly P[]): { title: string; pages: P[] }[] {
  const out: { title: string; pages: P[] }[] = [];
  for (const c of children) {
    const title = c.group ?? '';
    const known = out.find((g) => g.title === title);
    if (known) known.pages.push(c);
    else out.push({ title, pages: [c] });
  }
  return [...out.filter((g) => !g.title), ...out.filter((g) => g.title)];
}

/**
 * The site's menu: the pages in the menu in their order (the home page always, at ''), each page with a parent in
 * the menu under it (one level); a page whose parent is not in the menu, or is itself under one, stands on its own.
 */
export function siteMenu(pages: readonly MenuPage[], homeId: string | null): MenuItem[] {
  const shown = pages.filter((p) => p.inMenu || p.id === homeId);
  const top = (p: MenuPage) => p.id === homeId || !p.parentId || !shown.some((q) => q.id === p.parentId && q.id !== homeId && !q.parentId);
  const item = (p: MenuPage): MenuItem => ({ id: p.id, path: p.id === homeId ? '' : p.path, title: p.title, children: [] });
  const out = shown.filter(top).map(item);
  for (const p of shown) {
    if (top(p)) continue;
    out.find((m) => m.id === p.parentId)?.children.push({ ...item(p), ...(p.group ? { group: p.group } : {}) });
  }
  return out;
}

/**
 * Whether a page may stand under `parentId` (null: on its own always): not the home page, not under itself, not under
 * a page that stands under another or is the home page, and not when pages stand under it (one level).
 */
export function parentProblem(page: { id: string | null; path: string }, parentId: string | null, pages: readonly { id: string; path: string; parentId: string | null }[]): string | null {
  if (!parentId) return null;
  const parent = pages.find((p) => p.id === parentId);
  if (!parent || parent.id === page.id || parent.path === '' || parent.parentId) return 'website-parent-invalid';
  if (page.path === '' || (page.id && pages.some((p) => p.parentId === page.id))) return 'website-parent-invalid';
  return null;
}

/** The most pictures an album holds; a contact message's longest text. */
export const MAX_ALBUM_PICTURES = 60;
/** A picture's text in an album (`website_albums.captions`), optional: one line. */
export const MAX_PICTURE_CAPTION = 300;
export const MAX_CONTACT_MESSAGE = 5000;

/** The longest own stylesheet and HTML frame a website may have. */
export const MAX_CUSTOM_CSS = 50_000;
export const MAX_CUSTOM_HTML = 20_000;

/**
 * The page's body around its content, the designs' and the start of an own one. Placeholders: {{home}} (the home
 * page's address), {{logo}} (the organization's logo or nothing), {{siteTitle}}, {{pageTitle}}, {{menu}} (the pages as a
 * list, nothing with a single page), {{hero}} (the title picture or nothing), {{heading}} (the page's title as <h1>,
 * nothing under a title picture), {{content}} (the page, required), {{footer}} (the footer's text, the social links, the
 * site's title with the legal notice and the product) and {{product}}.
 */
export const DEFAULT_FRAME = `<header><div class="wrap"><a class="brand" href="{{home}}">{{logo}}<span>{{siteTitle}}</span></a>{{menu}}</div></header>
{{hero}}<main class="wrap">
{{heading}}{{content}}
</main>
<footer><div class="wrap">{{footer}}</div></footer>`;

export const FRAME_PLACEHOLDERS: readonly string[] = ['home', 'logo', 'siteTitle', 'pageTitle', 'menu', 'hero', 'heading', 'content', 'footer', 'product'];

/** What an own frame may not hold: what runs, loads, redirects or frames, and the document's own parts (the site writes its head). */
const FRAME_FORBIDDEN = /<\s*\/?\s*(script|meta|base|i?frame|frameset|object|embed|link|style|form|html|head|body|title|noscript|template|portal)\b|\son[a-z]+\s*=|javascript\s*:|vbscript\s*:|data\s*:\s*text\/html/i;

/** Why an own frame cannot be used (an error code), or null; '' is the design's own. */
export function frameProblem(html: string): string | null {
  if (!html.trim()) return null;
  if (html.length > MAX_CUSTOM_HTML) return 'website-text-too-long';
  if (FRAME_FORBIDDEN.test(html)) return 'website-frame-forbidden';
  if (!html.includes('{{content}}')) return 'website-frame-content';
  return null;
}

/** A frame with its placeholders filled in one pass (values are not read for placeholders again; unknown ones stay). */
export function fillFrame(frame: string, values: Readonly<Record<string, string>>): string {
  return frame.replace(/\{\{([a-zA-Z]+)\}\}/g, (all, key: string) => (Object.hasOwn(values, key) ? values[key] : all));
}

/** The social networks a footer links to, in this order, with their names. */
export const SOCIAL_NETWORKS = ['instagram', 'facebook', 'youtube', 'tiktok', 'linkedin'] as const;
export type SocialNetwork = (typeof SOCIAL_NETWORKS)[number];
export const SOCIAL_NAMES: Readonly<Record<SocialNetwork, string>> = { instagram: 'Instagram', facebook: 'Facebook', youtube: 'YouTube', tiktok: 'TikTok', linkedin: 'LinkedIn' };

/** The longest footer text and social link; the most logos in it and their longest name. */
export const MAX_FOOTER_TEXT = 3000;
export const MAX_FOOTER_LOGOS = 24;
export const MAX_FOOTER_LOGO_NAME = 80;
export const MAX_SOCIAL_LINK = 300;

/**
 * A website's footer (`websites.footer`): a short Markdown text (address, contact; a line `[[next]]` starts a further
 * column), a row of partners' logos (each a document of the website), links to its social networks
 * (https only) and the path of its legal notice page (null: none).
 */
export interface SiteFooter {
  text: string;
  links: Partial<Record<SocialNetwork, string>>;
  imprint: string | null;
  /** Without any: left out. */
  logos?: FooterLogos;
}
export interface FooterLogo { name: string; link: string | null; /** The document of its picture; null: its name is shown. */ picture: string | null }
export interface FooterLogos { title: string; /** Drawn without their colors. */ gray: boolean; items: FooterLogo[] }

/** The logos of a footer: names without markup, links http(s) only, at most MAX_FOOTER_LOGOS; undefined without any. */
export function cleanFooterLogos(v: unknown): FooterLogos | undefined {
  const r = (v && typeof v === 'object' ? v : {}) as { title?: unknown; gray?: unknown; items?: unknown };
  const line = (x: unknown) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, MAX_FOOTER_LOGO_NAME) : '');
  const items = (Array.isArray(r.items) ? r.items as unknown[] : []).slice(0, MAX_FOOTER_LOGOS).flatMap((x) => {
    const i = (x && typeof x === 'object' ? x : {}) as { name?: unknown; link?: unknown; picture?: unknown };
    const link = typeof i.link === 'string' && i.link.trim().length <= MAX_SOCIAL_LINK && /^https?:\/\/[^\s"'<>\\]+$/i.test(i.link.trim()) ? i.link.trim() : null;
    const picture = typeof i.picture === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(i.picture) ? i.picture.toLowerCase() : null;
    return line(i.name) || picture ? [{ name: line(i.name), link, picture }] : [];
  });
  return items.length ? { title: line(r.title), gray: r.gray === true, items } : undefined;
}

/** The site's own footer with what an old one says where it says nothing itself (an import's drafts and their publishing). */
export function mergeFooter(mine: SiteFooter, theirs: SiteFooter): SiteFooter {
  const logos = mine.logos ?? theirs.logos;
  return { text: mine.text.trim() ? mine.text : theirs.text, links: { ...theirs.links, ...mine.links }, imprint: mine.imprint ?? theirs.imprint, ...(logos ? { logos } : {}) };
}

/** A social link: https, `instagram.com/x` taken as `https://instagram.com/x`; '' for none; null when unusable. */
export function cleanSocialLink(v: unknown): string | null {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (!s) return '';
  const url = /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s.replace(/^\/+/, '')}`;
  if (url.length > MAX_SOCIAL_LINK || !/^https:\/\/[^\s"'<>\\]+$/i.test(url)) return null;
  try {
    const host = new URL(url).hostname;
    return host.includes('.') ? url : null;
  } catch {
    return null;
  }
}

/** A footer as sent by the editor; null when a part is unusable (too long a text, a link that is not https). */
export function cleanFooter(v: unknown): SiteFooter | null {
  const r = (v && typeof v === 'object' ? v : {}) as { text?: unknown; links?: unknown; imprint?: unknown; logos?: unknown };
  const logos = cleanFooterLogos(r.logos);
  const text = typeof r.text === 'string' ? r.text.trim() : '';
  if (text.length > MAX_FOOTER_TEXT) return null;
  const given = (r.links && typeof r.links === 'object' ? r.links : {}) as Record<string, unknown>;
  const links: SiteFooter['links'] = {};
  for (const n of SOCIAL_NETWORKS) {
    const link = cleanSocialLink(given[n]);
    if (link === null) return null;
    if (link) links[n] = link;
  }
  const path = r.imprint === null || r.imprint === undefined || r.imprint === '' ? '' : cleanPagePath(r.imprint);
  if (path === null) return null;
  return { text, links, imprint: path || null, ...(logos ? { logos } : {}) };
}

/** A stored footer, read leniently: what is unusable is left out. */
export function readFooter(v: unknown): SiteFooter {
  const r = (v && typeof v === 'object' ? v : {}) as { text?: unknown; links?: unknown; imprint?: unknown; logos?: unknown };
  const logos = cleanFooterLogos(r.logos);
  const given = (r.links && typeof r.links === 'object' ? r.links : {}) as Record<string, unknown>;
  const links: SiteFooter['links'] = {};
  for (const n of SOCIAL_NETWORKS) {
    const link = cleanSocialLink(given[n]);
    if (link) links[n] = link;
  }
  const path = cleanPagePath(r.imprint);
  return { text: typeof r.text === 'string' ? r.text.slice(0, MAX_FOOTER_TEXT) : '', links, imprint: path || null, ...(logos ? { logos } : {}) };
}

/**
 * A page's description for search engines and link previews: the line over its title picture, else the start of its
 * text before its first block (more only while that is short) as plain words (no Markdown, pictures or blocks), at most
 * `max` characters cut at a word; '' when it has none.
 */
export function pageDescription(body: string, heroText = '', max = 160): string {
  const cut = (s: string) => {
    const one = s.replace(/\s+/g, ' ').trim();
    if (one.length <= max) return one;
    const head = one.slice(0, max - 1);
    const space = head.lastIndexOf(' ');
    return `${(space > max / 2 ? head.slice(0, space) : head).replace(/[\s,;:.\u2013-]+$/, '')}…`;
  };
  if (heroText.trim()) return cut(heroText);
  // The text up to the first block (what follows one is usually its heading), more only while that is short.
  const all = pageParts(body);
  // A heading right before a block is the block's.
  const parts = all.flatMap((p, i) => (p.kind !== 'text' ? []
    : [all[i + 1]?.kind === 'block' ? p.markdown.replace(/(\n|^)\s{0,3}#{1,6}\s[^\n]*\s*$/, '').trim() : p.markdown]))
    .filter(Boolean);
  let text = '';
  for (const part of parts) {
    if (text.length >= 80) break;
    text = text ? `${text}\n\n${part}` : part;
  }
  const plain = text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, '')
    .replace(/^\s*([-*_]\s*){3,}$/gm, ' ')
    // An escaped marker (`2\. Liga`) is text.
    .replace(/^(\s*\d*)\\(?=[-*>#.)])/gm, '$1')
    .replace(/[*_`~|]+/g, '');
  return cut(plain);
}

/** The first picture of a page's own text (`![...](doc:<id>)`), its document id; null when it has none. */
export function firstPicture(body: string): string | null {
  const m = /!\[[^\]]*\]\((doc:[0-9a-f-]{36})\)/i.exec(body);
  return m ? m[1].slice(4).toLowerCase() : null;
}

/** A page's own title and description for search engines (empty: its title, and the start of its text). */
export const MAX_SEO_TITLE = 70;
export const MAX_SEO_DESCRIPTION = 300;
/** What search engines show of a description; longer ones are cut there. */
export const SEO_DESCRIPTION_SHOWN = 160;

/**
 * Moving a site here: the old site's addresses (`/verein/vorstand.html`, `/index.php?id=12`) and where each leads now,
 * a page of the site (`/vorstand`) or another website (https); the site answers them with a 301.
 */
export const MAX_REDIRECTS = 3000;
export const MAX_REDIRECT_LENGTH = 500;
export interface SiteRedirect { from: string; to: string }

/**
 * An old address as the site compares it: its path and query, without the host of a whole address or what follows
 * a `#`, decoded, in small letters, without a slash at the end; null for the home page or what is no address.
 */
export function oldAddress(raw: string): string | null {
  let v = raw.trim().replace(/#.*$/, '');
  v = v.replace(/^https?:\/\/[^/?#]*/i, '');
  if (!v || /\s/.test(v) || v.length > MAX_REDIRECT_LENGTH) return null;
  if (!v.startsWith('/')) v = `/${v}`;
  const q = v.indexOf('?');
  let path = q < 0 ? v : v.slice(0, q);
  const query = q < 0 ? '' : v.slice(q + 1);
  try {
    path = decodeURIComponent(path);
  } catch {
    return null;
  }
  path = path.toLowerCase().replace(/\/+$/, '');
  if (!path && !query) return null;
  return `${path || '/'}${query ? `?${query.toLowerCase()}` : ''}`;
}

/** Where an old address leads: a page of the site (`/path`, in small letters, no slash at the end) or another website; null otherwise. */
export function redirectTarget(raw: string): string | null {
  const v = raw.trim();
  if (/^https?:\/\/[^\s/?#]+[^\s]*$/i.test(v)) return v.length <= MAX_REDIRECT_LENGTH ? v : null;
  const path = v.replace(/^\/+/, '').replace(/\/+$/, '').toLowerCase();
  return path === '' || cleanSitePath(path) !== null || membersPathLanguage(path) ? `/${path}` : null;
}

export type RedirectProblem = 'website-redirect-from' | 'website-redirect-to' | 'website-redirect-twice' | 'website-redirect-too-many';

/**
 * The redirects as written on the Website page: a line each, the old address and where it leads, apart by spaces or
 * `->`; empty lines and lines starting with `#` say nothing. The problems by line (from 1).
 */
export function parseRedirects(text: string): { redirects: SiteRedirect[]; problems: { line: number; error: RedirectProblem }[] } {
  const redirects: SiteRedirect[] = [];
  const problems: { line: number; error: RedirectProblem }[] = [];
  const seen = new Set<string>();
  text.replace(/\r\n?/g, '\n').split('\n').forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const parts = line.split(/\s*->\s*|\s+/).filter(Boolean);
    const from = parts.length === 2 ? oldAddress(parts[0]) : null;
    const to = parts.length === 2 ? redirectTarget(parts[1]) : null;
    if (!from) problems.push({ line: i + 1, error: 'website-redirect-from' });
    else if (!to) problems.push({ line: i + 1, error: 'website-redirect-to' });
    else if (seen.has(from)) problems.push({ line: i + 1, error: 'website-redirect-twice' });
    else if (redirects.length >= MAX_REDIRECTS) problems.push({ line: i + 1, error: 'website-redirect-too-many' });
    else {
      seen.add(from);
      redirects.push({ from, to });
    }
  });
  return { redirects, problems };
}

/** The stored redirects as text to edit (`parseRedirects` reads it back). */
export function redirectsText(redirects: readonly SiteRedirect[]): string {
  return redirects.map((r) => `${r.from}  ${r.to}`).join('\n');
}

/** The stored redirects, anything unusable left out. */
export function readRedirects(v: unknown): SiteRedirect[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((r) => {
    const from = typeof r?.from === 'string' ? oldAddress(r.from) : null;
    const to = typeof r?.to === 'string' ? redirectTarget(r.to) : null;
    return from && to ? [{ from, to }] : [];
  }).slice(0, MAX_REDIRECTS);
}

/** An old site's start page by its file (`/index.html`, `/verein/index.php`): the folder it stands for. */
const INDEX_FILE = /\/index\.(?:html?|php|aspx?|jsp|cfm|shtml)$/;

/**
 * Where a request for an address that is no page leads: its redirect, by path and query, else by path alone; an old
 * start page file (`/index.html`) the folder's redirect, or the home page; null when none.
 */
export function findRedirect(redirects: readonly SiteRedirect[], path: string, query = ''): string | null {
  const full = oldAddress(`/${path}${query ? `?${query.replace(/^\?/, '')}` : ''}`);
  const bare = oldAddress(`/${path}`);
  const hit = (a: string | null) => (a ? redirects.find((r) => r.from === a)?.to ?? null : null);
  const direct = hit(full) ?? hit(bare);
  if (direct) return direct;
  const lower = `/${path}`.toLowerCase();
  if (!INDEX_FILE.test(lower)) return null;
  const folder = lower.replace(INDEX_FILE, '');
  return folder ? hit(oldAddress(folder)) : '/';
}

/** The page links of a page's text: Markdown links, tiles' headings and buttons that lead within the site, as paths ('' = home). */
export function pageLinks(body: string): string[] {
  const out: string[] = [];
  const add = (href: string) => {
    const h = href.trim();
    if (/^(https?:|mailto:|tel:|#)/i.test(h) || h.startsWith('//')) return;
    if (!h.startsWith('/') && !/^[a-z0-9-]+$/i.test(h)) return;
    out.push(h.replace(/[?#].*$/, '').replace(/^\/+/, '').replace(/\/+$/, '').toLowerCase());
  };
  for (const m of body.matchAll(/(?<!!)\[[^\]]+\]\(([^)\s]+)\)/g)) add(m[1]);
  for (const part of pageParts(body)) {
    if (part.kind === 'block' && part.id === 'button') {
      const b = buttonOf(part.params);
      if (b) add(b.link);
    }
  }
  return out;
}

/**
 * The links of the site's pages that lead nowhere: to no page, no members' page, no picture or file of the site and
 * no redirect; each with the page it is on.
 */
export function deadLinks(pages: readonly { id: string; path: string; body: string }[], redirects: readonly SiteRedirect[] = []): { pageId: string; link: string }[] {
  const known = new Set(['', ...pages.map((p) => p.path), ...Object.values(MEMBERS_PATHS)]);
  const out: { pageId: string; link: string }[] = [];
  for (const p of pages) {
    for (const link of new Set(pageLinks(p.body))) {
      if (known.has(link) || /^(images|files|_[a-z]+)\//.test(link) || ['sitemap.xml', 'robots.txt'].includes(link)) continue;
      if (findRedirect(redirects, link)) continue;
      out.push({ pageId: p.id, link: `/${link}` });
    }
  }
  return out;
}

/**
 * The photos that come with the sites (209, `apps/api/site-photos/`, their sources in its SOURCES.md, all CC0):
 * served by each site from its own address (`/_photos/<id>.jpg`, `-small.jpg` for the editor's choice).
 */
export const SITE_PHOTOS = ['alps', 'peaks', 'sunset', 'snow', 'clouds', 'forest', 'stadium', 'floodlight'] as const;
export type SitePhoto = (typeof SITE_PHOTOS)[number];

/** A photo's ground while it loads: its main color. */
const PHOTO_GROUNDS: Record<SitePhoto, string> = {
  alps: '#5d7351', peaks: '#1f3a5c', sunset: '#4b3b52', snow: '#b9c9da', clouds: '#2f5f9a', forest: '#2e4527', stadium: '#56704a', floodlight: '#1d222b',
};

/** Whether a background is one of the photos that come with the sites. */
export function isSitePhoto(kind: string): kind is SitePhoto {
  return (SITE_PHOTOS as readonly string[]).includes(kind);
}

/**
 * A site's background (docs/dev/FEATURES.md "Website", 208, 209): drawn ones in the organization's color, the
 * photos that come with the sites, or its own picture (`picture`, `websites.background_document_id`). Behind the
 * page, which then stands on a card.
 */
export const SITE_BACKGROUNDS = ['mountains', 'contours', 'pitch', 'dots', 'waves', 'confetti', 'linen', 'stripes', ...SITE_PHOTOS, 'picture'] as const;
export type SiteBackground = (typeof SITE_BACKGROUNDS)[number];

/** A background's id, else null (none: the design's own ground). */
export function cleanSiteBackground(v: unknown): SiteBackground | null {
  return (SITE_BACKGROUNDS as readonly unknown[]).includes(v) ? (v as SiteBackground) : null;
}

/** One layer of a background, as CSS's `background-*` values. */
export interface BackgroundLayer { image: string; size: string; position: string; repeat: string }

export interface SiteBackgroundStyle {
  color: string;
  /** Front to back. */
  layers: BackgroundLayer[];
  /** The ground is dark: what stands on it directly takes light text. */
  darkGround: boolean;
  /**
   * A photo (`url(...)`): drawn on its own layer behind the page, which glides up slower than the page as it scrolls
   * (`siteBackgroundRules`); null: the layers lie on the page's ground.
   */
  photo: string | null;
}

const HEX6 = /^#[0-9a-f]{6}$/i;

/** A color as `rgba(...)` with an alpha (an invalid color: the sites' default). */
function rgba(hex: string, alpha: number): string {
  const h = HEX6.test(hex) ? hex : '#1a7f6e';
  const n = parseInt(h.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

/** An SVG drawing as a `url()` CSS takes (the site's policy admits `data:` pictures). */
function svgUrl(svg: string): string {
  return `url("data:image/svg+xml,${encodeURIComponent(svg).replace(/'/g, '%27').replace(/\(/g, '%28').replace(/\)/g, '%29')}")`;
}

const layer = (image: string, size = 'auto', position = '0 0', repeat = 'repeat'): BackgroundLayer => ({ image, size, position, repeat });

/**
 * How a background is drawn: its ground, its layers, whether the ground is dark. `accent` the organization's color
 * (#rrggbb; anything else: the default), `dark` the site's design is dark, `picture` the own picture's address,
 * `photoUrl` where a photo that comes with the sites is (default: the site's own `_photos/<id>.jpg`, beside its
 * stylesheet).
 */
export function siteBackgroundStyle(kind: SiteBackground, accentRaw: string, opts: { dark?: boolean; picture?: string | null; photoUrl?: (photo: SitePhoto) => string } = {}): SiteBackgroundStyle {
  if (isSitePhoto(kind)) {
    const photo = `url("${(opts.photoUrl ?? ((p) => `_photos/${p}.jpg`))(kind).replace(/["\\\n\r]/g, '')}")`;
    return { color: PHOTO_GROUNDS[kind], darkGround: true, photo, layers: [layer(photo, 'cover', 'center', 'no-repeat')] };
  }
  const accent = HEX6.test(accentRaw) ? accentRaw.toLowerCase() : '#1a7f6e';
  const dark = !!opts.dark;
  const ground = (light: string) => (dark ? '#101317' : light);
  const a = (alpha: number) => rgba(accent, dark ? Math.min(1, alpha * 1.3) : alpha);
  const at = (alpha: number) => (dark ? Math.min(1, alpha * 1.3) : alpha).toFixed(2);
  const plain = { darkGround: dark, photo: null };
  switch (kind) {
    case 'mountains': {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 360" preserveAspectRatio="xMidYMax slice"><g fill="${accent}">`
        + `<path fill-opacity="${at(0.16)}" d="M0 250 175 214 350 236 590 150 800 222 1025 176 1240 228 1450 182 1600 210V360H0Z"/>`
        + `<path fill-opacity="${at(0.32)}" d="M0 292 240 252 460 278 750 222 990 270 1230 236 1600 286V360H0Z"/>`
        + `<path fill-opacity="${at(0.5)}" d="M0 330 300 304 600 322 950 296 1300 318 1600 302V360H0Z"/></g></svg>`;
      return { ...plain, color: ground('#eef3f7'), layers: [layer(svgUrl(svg), 'max(100%,1000px) auto', 'center bottom', 'no-repeat'), layer(dark ? 'none' : 'linear-gradient(#f6f9fb,#dde8ef)')] };
    }
    case 'contours': {
      const ring = (cx: number, cy: number, r: number) => `<path d="M${cx + r} ${cy}c0 ${r * 0.7}-${r * 0.5} ${r * 1.05}-${r * 1.1} ${r * 0.95}S${cx - r} ${cy + r * 0.2} ${cx - r} ${cy - r * 0.1}s${r * 0.55}-${r * 0.95} ${r * 1.05}-${r * 0.9}S${cx + r} ${cy - r * 0.5} ${cx + r} ${cy}Z"/>`;
      const rings = [30, 58, 88, 120].map((r) => ring(330, 120, r)).join('') + [26, 52, 80, 110].map((r) => ring(110, 360, r)).join('');
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="480" viewBox="0 0 480 480"><g fill="none" stroke="${accent}" stroke-opacity="${at(0.3)}" stroke-width="1.2">${rings}</g></svg>`;
      return { ...plain, color: ground('#f7f8f5'), layers: [layer(svgUrl(svg), '480px 480px')] };
    }
    case 'pitch': {
      // A whole field, its lines closed, one after the other down a long page.
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 1800"><g fill="none" stroke="#fff" stroke-opacity=".4" stroke-width="4">'
        + '<rect x="40" y="40" width="1120" height="1720"/><line x1="40" y1="900" x2="1160" y2="900"/><circle cx="600" cy="900" r="150"/>'
        + '<rect x="330" y="40" width="540" height="210"/><rect x="470" y="40" width="260" height="80"/><path d="M490 250a140 140 0 0 0 220 0"/>'
        + '<rect x="330" y="1550" width="540" height="210"/><rect x="470" y="1680" width="260" height="80"/><path d="M490 1550a140 140 0 0 1 220 0"/></g>'
        + '<circle cx="600" cy="900" r="7" fill="#fff" fill-opacity=".4"/></svg>';
      return { color: accent, darkGround: true, photo: null, layers: [
        layer(svgUrl(svg), 'min(1200px,100%) auto', 'center top', 'repeat-y'),
        layer('repeating-linear-gradient(0deg,rgba(255,255,255,.06) 0 60px,transparent 60px 120px)'),
        layer('linear-gradient(rgba(0,0,0,.14),rgba(0,0,0,.14))'),
      ] };
    }
    case 'dots':
      return { ...plain, color: ground('#f5f7f9'), layers: [layer(`radial-gradient(${a(0.28)} 1.6px,transparent 1.9px)`, '18px 18px')] };
    case 'waves': {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 360" preserveAspectRatio="xMidYMax slice"><g fill="${accent}">`
        + `<path fill-opacity="${at(0.12)}" d="M0 236C300 214 550 256 850 238S1350 244 1600 230V360H0Z"/>`
        + `<path fill-opacity="${at(0.2)}" d="M0 268C350 244 600 288 930 266S1410 272 1600 262V360H0Z"/>`
        + `<path fill-opacity="${at(0.32)}" d="M0 298C320 280 640 316 980 296S1450 300 1600 292V360H0Z"/>`
        + `<path fill-opacity="${at(0.5)}" d="M0 328C400 312 700 340 1050 324S1480 326 1600 320V360H0Z"/></g></svg>`;
      return { ...plain, color: ground('#f3f7f9'), layers: [layer(svgUrl(svg), 'max(100%,1000px) auto', 'center bottom', 'no-repeat')] };
    }
    case 'confetti': {
      const bits = (color: string, opacity: string, shapes: string) => `<g fill="${color}" fill-opacity="${opacity}">${shapes}</g>`;
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="360" viewBox="0 0 360 360">'
        + bits(accent, at(0.5), '<rect x="12" y="250" width="12" height="5" transform="rotate(30 18 252)"/><circle cx="40" cy="300" r="4"/><rect x="290" y="70" width="12" height="5" transform="rotate(-25 296 72)"/><path d="M260 320l8-12 8 12z"/><circle cx="160" cy="40" r="3"/><rect x="200" y="192" width="11" height="5" transform="rotate(60 205 194)"/><rect x="80" y="140" width="10" height="4" transform="rotate(-40 85 142)"/>')
        + bits('#e3a72f', '0.65', '<circle cx="70" cy="62" r="3.5"/><rect x="150" y="300" width="10" height="5" transform="rotate(-15 155 302)"/><path d="M28 180l7-11 7 11z"/><circle cx="238" cy="130" r="4"/><rect x="330" y="230" width="9" height="5" transform="rotate(45 334 232)"/>')
        + bits('#d9534f', '0.4', '<circle cx="110" cy="250" r="3"/><rect x="300" y="340" width="10" height="4" transform="rotate(20 305 342)"/><path d="M220 20l6-9 6 9z"/><circle cx="20" cy="110" r="3"/>')
        + '</svg>';
      return { ...plain, color: ground('#fbf8f3'), layers: [layer(svgUrl(svg), '360px 360px')] };
    }
    case 'linen': {
      const thread = dark ? 'rgba(255,255,255,.035)' : 'rgba(80,60,30,.05)';
      return { ...plain, color: ground('#f4eee3'), layers: [
        layer(`repeating-linear-gradient(0deg,${thread} 0 1px,transparent 1px 4px)`),
        layer(`repeating-linear-gradient(90deg,${thread} 0 1px,transparent 1px 5px)`),
      ] };
    }
    case 'stripes':
      return { color: accent, darkGround: true, photo: null, layers: [layer('repeating-linear-gradient(135deg,rgba(255,255,255,.09) 0 16px,transparent 16px 32px)')] };
    case 'picture': {
      const photo = opts.picture ? `url("${opts.picture.replace(/["\\\n\r]/g, '')}")` : null;
      return { color: ground('#e9edf0'), darkGround: true, photo, layers: photo ? [layer(photo, 'cover', 'center', 'no-repeat')] : [] };
    }
  }
}

/**
 * How far a photo glides while the whole page scrolls (`siteBackgroundRules`), as a share of the window's height: the
 * layer is that much taller than the window. Slower than the page, as WordPress themes' parallax.
 */
export const PHOTO_GLIDE_VH = 25;

/**
 * A background as a page's style rules (`body` the selector of its body): the ground and drawings on the body, or a
 * photo on a layer fixed behind the page (`::before`) that a scroll-driven animation moves up slowly as the page
 * scrolls; where the browser has no such animation, or motion is not wanted, the photo stands still. No script.
 */
export function siteBackgroundRules(s: SiteBackgroundStyle, body = 'body'): string {
  if (!s.photo) return `html{min-height:100%}\n${body}{min-height:100vh;${siteBackgroundCss(s)}}\n`;
  // The ground on html: the body stays clear, so the layer at z-index -1 shows between the ground and the page.
  return `html{min-height:100%;background:${s.color}}\n${body}{min-height:100vh;background:transparent}\n`
    + `${body}::before{content:"";position:fixed;z-index:-1;left:0;right:0;top:0;height:100vh;pointer-events:none;background:${s.photo} center/cover no-repeat}\n`
    + `@supports (animation-timeline:scroll()){@media (prefers-reduced-motion:no-preference){`
    + `${body}::before{height:${100 + PHOTO_GLIDE_VH}vh;animation:site-photo-glide linear both;animation-timeline:scroll(root)}}}\n`
    + `@keyframes site-photo-glide{to{transform:translateY(-${PHOTO_GLIDE_VH}vh)}}\n`;
}

/** A background's style as CSS declarations, for a rule (`body{…}`). */
export function siteBackgroundCss(s: SiteBackgroundStyle): string {
  const layers = s.layers.filter((l) => l.image !== 'none');
  if (!layers.length) return `background:${s.color}`;
  return `background-color:${s.color};background-image:${layers.map((l) => l.image).join(',')};background-size:${layers.map((l) => l.size).join(',')};`
    + `background-position:${layers.map((l) => l.position).join(',')};background-repeat:${layers.map((l) => l.repeat).join(',')}`;
}
