import { createHmac, timingSafeEqual } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { escapeHtml, renderMarkdown, safeHref, unescapeHtml } from '@apensum/shared/markdown';
import { newsImageId, newsTextFor, type NewsTexts } from '@apensum/shared/news';
import { isDarkColor, parseBranding } from '@apensum/shared/branding';
import { menuGroups, CARD_TEMPLATES, heavyWeight, type SiteLook, type EmbedLook, siteBackgroundRules, siteBackgroundStyle, type SiteBackground, CORE_WEBSITE_BLOCKS, DEFAULT_FRAME, LAYOUT_BLOCKS, MAX_CONTACT_ANSWER, MAX_CONTACT_MESSAGE, buttonHref, contactSpec, type BlockParams, type ContactSpec, SOCIAL_NAMES, SOCIAL_NETWORKS, fillFrame, frameProblem, pageTree, orgSiteFont, SITE_FONT_STACKS, siteFontFaces, siteFonts, splitTiles, type MenuItem, type PageNode, type SiteFont, type SiteFooter, type SiteTemplate, type Tile } from '@apensum/shared/website';
import { PRODUCT } from '@apensum/shared/product';
import type { Db } from './db.service';
import { clock } from './clock';
import { purposeKey } from './jwt';
import { listsBlockHtml } from './list-website';
import { can } from './access';
import { directoryPeople } from './directory.controller';
import { signupTakes } from '@apensum/shared/eventSignup';
import { seatsLine, signUpLabel } from './event-signups';

/** The four languages a block's name comes in (the editor's "Insert block"). */
export interface BlockNames { en: string; de: string; fr: string; it: string }

/** What a block is drawn for: the organization, the visitor's language, where the site's own links start. */
export interface WebsiteBlockContext {
  db: Db;
  orgId: string;
  /** The organization's name. */
  orgName: string;
  /** The organization's slug (its public pages in the app: `#/join/<slug>`, `#/help/<slug>`). */
  slug: string;
  /** de, en, fr or it. */
  lang: string;
  /** The app's address (`APP_BASE_URL`), for links into it. */
  appUrl: string;
  /** Where the site's own paths start ('' behind the proxy; the API's path in development). */
  base: string;
  timeZone: string;
  /** Today in the organization's time zone (yyyy-mm-dd). */
  today: string;
  /** The page's path ('' = home), e.g. for a form to come back to. */
  path: string;
  /** The address's query (`?contact=sent` after the contact form, `?<block id>=sent` after a block's form). */
  query: Record<string, string>;
  /**
   * What a block's own form sent when the page is drawn again because it was not taken (`post` answered an error code,
   * which is in `query[<block id>]`), to fill the fields in again; null otherwise.
   */
  form: Record<string, string> | null;
  /** The hidden fields a block's form puts first (when it was drawn, signed; the page; a field only bots fill in). */
  formFields: string;
  /**
   * Who looks at a site only for members (signed in through the app, a member of the organization); null on a site
   * for everyone. A block that shows more to members checks their permissions as the app would.
   */
  viewer?: SiteViewer | null;
  /**
   * The site's members' page (`<site>/mitglieder`, members-page.ts) while a module on has one, else null: where a
   * block's links to the module's public page lead.
   */
  membersUrl?: string | null;
  /** Drawn for another website's frame (`/_embed/block/<id>`): links that leave the piece open in a new tab. */
  embed?: boolean;
}

/** A member signed in on a site only for members. */
export interface SiteViewer { userId: string; name: string }

/** What a block's form is taken with: the page's context and the visitor's address (for limits). */
export interface WebsitePostContext extends WebsiteBlockContext {
  ip: string;
}

/**
 * A block a page puts on its own line, `[[id]]`: the core's (`events`, `library`) or a module's
 * (`ApiPlugin.websiteBlocks`, e.g. the club's `club_join`). `render` gives HTML: everything from data escaped
 * (`escapeHtml`), nothing that runs; '' shows nothing.
 * A block may have a form of its own (`<form method="post" action="<base>/block/<id>">`, `ctx.formFields` first): the
 * core checks it is a person's (the hidden field, the signed time) and calls `post` with the fields sent; it answers
 * `sent` (the visitor comes back to the page with `?<id>=sent#<id>`) or an error code (the page is drawn again with
 * `query[<id>]` the code and `form` what was sent).
 */
/** Where a block stands: its line's parameters (`[[contact title="..."]]`) and which of the page's blocks of its id it is (0 the first). */
export interface WebsiteBlockPlace { params: BlockParams; index: number }

export interface WebsiteBlock {
  id: string;
  names: BlockNames;
  render: (ctx: WebsiteBlockContext, place?: WebsiteBlockPlace) => Promise<string>;
  post?: (ctx: WebsitePostContext, form: Record<string, string>) => Promise<string>;
  /**
   * Other websites may show it in a frame (`<site>/_embed/block/<id>`, public-site.controller.ts): its form then posts
   * to `${ctx.base}/block/<id>` as on the site (`ctx.base` ends in `/_embed`) and comes back into the frame.
   */
  embed?: boolean;
}

/** The hidden fields a block's form starts with: when it was drawn (signed), the page to come back to, the bots' field. */
export function blockFormFields(orgId: string, path: string, now = Date.now()): string { // real time: a form's age against bots
  return `<input type="hidden" name="t" value="${escapeHtml(contactToken(orgId, now))}"><input type="hidden" name="page" value="${escapeHtml(path)}">
<p class="hp" aria-hidden="true"><label>Website <input name="website" tabindex="-1" autocomplete="off"></label></p>`;
}

/** A block's form as sent: only text fields, each at most this long; the core's own fields left out. */
export const MAX_BLOCK_FIELD = 2000;
export function blockFormValues(body: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries((body ?? {}) as Record<string, unknown>)) {
    if (typeof v !== 'string' || k === 't' || k === 'page' || k === 'website' || !/^[A-Za-z0-9_-]{1,40}$/.test(k)) continue;
    out[k] = v.slice(0, MAX_BLOCK_FIELD);
  }
  return out;
}

const BLOCKS = new Map<string, { module: string; block: WebsiteBlock }>();

export function registerWebsiteBlocks(module: string, blocks: readonly WebsiteBlock[]): void {
  for (const block of blocks) {
    if (LAYOUT_BLOCKS.includes(block.id)) throw new Error(`website block ${block.id}: a layout line's id`);
    BLOCKS.set(block.id, { module, block });
  }
}

/** The blocks other websites may frame (`WebsiteBlock.embed`) of the modules on, with their names. */
export function embeddableBlocks(modules: Record<string, boolean>): { id: string; names: BlockNames }[] {
  return websiteBlocksFor(modules).filter((b) => b.embed).map((b) => ({ id: b.id, names: b.names }));
}

/** The blocks of the modules on in the organization (the core's with their module: events, library). */
export function websiteBlocksFor(modules: Record<string, boolean>): WebsiteBlock[] {
  return [...BLOCKS.values()].filter((b) => modules[b.module] === true).map((b) => b.block);
}

const t = (lang: string, texts: Record<string, string>) => texts[lang] ?? texts.en;

/** A day and time as the visitor reads them (the organization's time zone). */
export function eventWhen(startsAt: string, endsAt: string | null, allDay: boolean, lang: string, timeZone: string): string {
  const locale = { de: 'de-CH', fr: 'fr-CH', it: 'it-CH' }[lang] ?? 'en-GB';
  const day = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', timeZone }).format(new Date(startsAt));
  if (allDay) return day;
  const time = (iso: string) => new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone }).format(new Date(iso));
  return `${day}, ${time(startsAt)}${endsAt ? ` – ${time(endsAt)}` : ''}`;
}

/** A day as the visitor reads it. */
export function dayText(iso: string, lang: string, timeZone = 'UTC'): string {
  const locale = { de: 'de-CH', fr: 'fr-CH', it: 'it-CH' }[lang] ?? 'en-GB';
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone }).format(new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso));
}

/** The dates marked for the website from today, at most 12 (title, time, place, text; never who comes); a sign-up's way to its page. */
registerWebsiteBlocks('events', [{
  id: 'events',
  names: { en: 'Upcoming dates', de: 'Nächste Termine', fr: 'Prochains rendez-vous', it: 'Prossimi appuntamenti' },
  render: async (ctx) => {
    const rows = (await ctx.db.execute(sql`
      SELECT id, title, description, location, to_char(starts_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS starts_at,
             to_char(ends_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS ends_at, all_day, signup_open,
             signup_capacity, to_char(signup_deadline AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS signup_deadline,
             (SELECT count(*)::int FROM event_signups s WHERE s.event_id = events.id AND s.status = 'confirmed') AS confirmed
      FROM events WHERE organization_id = ${ctx.orgId}::uuid AND on_website AND cancelled_at IS NULL
        AND COALESCE(ends_at, starts_at) >= ${clock.now().toISOString()}::timestamptz - interval '1 day'
      ORDER BY starts_at LIMIT 12`)).rows as { id: string; title: string; description: string; location: string; starts_at: string; ends_at: string | null; all_day: boolean;
        signup_open: boolean; signup_capacity: number | null; signup_deadline: string | null; confirmed: number }[];
    const now = clock.now().toISOString();
    // A date that takes sign-ups: its seats and deadline, and the way to its page (event-signups.ts).
    const signup = (e: (typeof rows)[number]) => {
      if (!signupTakes({ open: e.signup_open, onWebsite: true, cancelled: false, startsAt: e.starts_at, deadline: e.signup_deadline }, now)) return '';
      const line = seatsLine({ capacity: e.signup_capacity, confirmed: e.confirmed, deadline: e.signup_deadline }, ctx.lang, ctx.timeZone);
      return `<div class="signup-line">${line ? `<span class="hint">${escapeHtml(line)}</span> ` : ''}<a class="button" href="${escapeHtml(`${ctx.base}/signup/${e.id}`)}">${escapeHtml(signUpLabel(ctx.lang))}</a></div>`;
    };
    if (!rows.length) return `<p class="muted">${escapeHtml(t(ctx.lang, { en: 'No dates planned at the moment.', de: 'Zurzeit sind keine Termine geplant.', fr: 'Aucun rendez-vous prévu pour le moment.', it: 'Al momento non ci sono appuntamenti.' }))}</p>`;
    return `<ul class="events">${rows.map((e) => `<li><div class="when">${escapeHtml(eventWhen(e.starts_at, e.ends_at, e.all_day, ctx.lang, ctx.timeZone))}</div>`
      + `<div class="what">${escapeHtml(e.title)}</div>${e.location ? `<div class="where">${escapeHtml(e.location)}</div>` : ''}`
      + `${e.description ? `<div class="text">${escapeHtml(e.description).replace(/\n/g, '<br>')}</div>` : ''}${signup(e)}</li>`).join('')}</ul>`;
  },
}]);

/** The library's public folders with their files (served by the site at /files/<id>). */
registerWebsiteBlocks('library', [{
  id: 'library',
  names: { en: 'Public documents', de: 'Öffentliche Dokumente', fr: 'Documents publics', it: 'Documenti pubblici' },
  render: async (ctx) => {
    const rows = (await ctx.db.execute(sql`
      SELECT l.name AS folder, f.id, f.name FROM library_files f JOIN library_folders l ON l.id = f.folder_id
      WHERE f.organization_id = ${ctx.orgId}::uuid AND l.level = 'public' ORDER BY l.sort_order, l.name, f.name`)).rows as { folder: string; id: string; name: string }[];
    if (!rows.length) return '';
    const folders = [...new Set(rows.map((r) => r.folder))];
    return `<div class="library">${folders.map((folder) => `<h3>${escapeHtml(folder)}</h3><ul>${rows.filter((r) => r.folder === folder)
      .map((r) => `<li><a href="${escapeHtml(`${ctx.base}/files/${r.id}`)}">${escapeHtml(r.name)}</a></li>`).join('')}</ul>`).join('')}</div>`;
  },
}]);

/** The news posts marked for the website, the latest five: title, day, text with its pictures, in the visitor's language. */
registerWebsiteBlocks('news', [{
  id: 'news',
  names: { en: 'News', de: 'News', fr: 'Actualités', it: 'Notizie' },
  render: async (ctx) => {
    const rows = (await ctx.db.execute(sql`
      SELECT texts, to_char(published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS published_at FROM news_posts
      WHERE organization_id = ${ctx.orgId}::uuid AND on_website AND published_at IS NOT NULL ORDER BY published_at DESC LIMIT 5`)).rows as { texts: NewsTexts; published_at: string }[];
    const posts = rows.map((r) => ({ text: newsTextFor(r.texts, ctx.lang), at: r.published_at })).filter((p) => p.text);
    if (!posts.length) return '';
    return `<div class="news">${posts.map((p) => `<article><div class="when">${escapeHtml(dayText(p.at, ctx.lang, ctx.timeZone || 'UTC'))}</div>`
      + `<h3>${escapeHtml(p.text!.title)}</h3>${pageTextHtml(p.text!.body, ctx.base)}</article>`).join('')}</div>`;
  },
}]);

/**
 * The albums, the latest twelve with pictures: title, day, the pictures, each with its text on hover (and as its
 * `alt`), leading to its own page with the big picture (`picturePageHtml`, `<site>/_picture/<id>`).
 */
registerWebsiteBlocks('website', [{
  id: 'gallery',
  names: { en: 'Picture gallery', de: 'Bildergalerie', fr: 'Galerie de photos', it: 'Galleria fotografica' },
  render: async (ctx) => {
    const rows = (await ctx.db.execute(sql`
      SELECT a.title, to_char(a.day, 'YYYY-MM-DD') AS day, a.captions,
             (SELECT COALESCE(json_agg(d.id ORDER BY d.created_at, d.id), '[]'::json) FROM documents d
              WHERE d.organization_id = a.organization_id AND d.source_table = 'website_albums' AND d.source_table_id = a.id) AS pictures
      FROM website_albums a WHERE a.organization_id = ${ctx.orgId}::uuid ORDER BY a.day DESC, a.title LIMIT 12`)).rows as { title: string; day: string; captions: Record<string, string> | null; pictures: string[] }[];
    const albums = rows.filter((a) => a.pictures.length);
    if (!albums.length) return '';
    const from = ctx.path ? `?from=${encodeURIComponent(ctx.path)}` : '';
    const picture = (id: string, caption: string) => `<a href="${escapeHtml(`${ctx.base}/_picture/${id}${from}`)}"${caption ? ` title="${escapeHtml(caption)}"` : ''}>`
      + `<img src="${escapeHtml(`${ctx.base}/images/${id}`)}" alt="${escapeHtml(caption)}" loading="lazy" decoding="async">`
      + `${caption ? `<span class="caption" aria-hidden="true">${escapeHtml(caption)}</span>` : ''}</a>`;
    return `<div class="gallery">${albums.map((a) => `<section><h3>${escapeHtml(a.title)}</h3><div class="when">${escapeHtml(dayText(a.day, ctx.lang))}</div>`
      + `<div class="pictures">${a.pictures.map((id) => picture(id, typeof a.captions?.[id] === 'string' ? a.captions[id] : '')).join('')}</div></section>`).join('')}</div>`;
  },
}, {
  id: 'contact',
  names: { en: 'Contact form', de: 'Kontaktformular', fr: 'Formulaire de contact', it: 'Modulo di contatto' },
  render: async (ctx, place) => {
    const [site] = (await ctx.db.execute(sql`SELECT contact_email FROM websites WHERE organization_id = ${ctx.orgId}::uuid`)).rows as { contact_email: string | null }[];
    if (!site?.contact_email) return '';
    const index = place?.index ?? 0;
    // The state after sending is this form's only (the page may have several).
    const mine = (ctx.query.form ?? '0') === String(index);
    return contactFormHtml(ctx.lang, ctx.base, ctx.path, mine ? ctx.query.contact ?? '' : '', contactToken(ctx.orgId), contactSpec(place?.params ?? []), index);
  },
}]);

/** The shared lists marked for the website (list-website.ts). */
registerWebsiteBlocks('lists', [{
  id: 'lists',
  names: { en: 'Lists', de: 'Listen', fr: 'Listes', it: 'Liste' },
  render: (ctx) => listsBlockHtml(ctx.db, ctx.orgId, ctx.lang, ctx.base),
}]);

const DIRECTORY_TEXTS: Record<string, Record<string, string>> = {
  de: { search: 'Suchen', find: 'Name, Funktion, Abteilung …', name: 'Name', position: 'Funktion', department: 'Abteilung', location: 'Standort', phone: 'Telefon', email: 'E-Mail', none: 'Niemand gefunden.', members: 'Das Verzeichnis zeigt sich nur auf einer Website für Mitglieder.' },
  fr: { search: 'Rechercher', find: 'Nom, fonction, service …', name: 'Nom', position: 'Fonction', department: 'Service', location: 'Site', phone: 'Téléphone', email: 'E-mail', none: 'Personne trouvé.', members: 'L’annuaire ne s’affiche que sur un site réservé aux membres.' },
  it: { search: 'Cerca', find: 'Nome, funzione, reparto …', name: 'Nome', position: 'Funzione', department: 'Reparto', location: 'Sede', phone: 'Telefono', email: 'E-mail', none: 'Nessuno trovato.', members: 'L’elenco si vede solo su un sito riservato ai membri.' },
  en: { search: 'Search', find: 'Name, position, department …', name: 'Name', position: 'Position', department: 'Department', location: 'Location', phone: 'Phone', email: 'E-mail', none: 'Nobody found.', members: 'The directory only shows on a website for members.' },
};

/**
 * The organization's directory (`[[directory]]`), only on a site for members and only to a viewer who may see the
 * app's directory (`nav.directory` see): name, position, department, location, phone and e-mail, as the app's
 * Verzeichnis shows them (directory.controller.ts), never presence or absences; a search (`?q=`) without script.
 */
registerWebsiteBlocks('website', [{
  id: 'directory',
  names: { en: 'Directory (members only)', de: 'Verzeichnis (nur für Mitglieder)', fr: 'Annuaire (membres seulement)', it: 'Elenco (solo membri)' },
  render: async (ctx) => {
    const x = DIRECTORY_TEXTS[ctx.lang] ?? DIRECTORY_TEXTS.en;
    if (!ctx.viewer) return '';
    if (!(await can(ctx.db, ctx.orgId, ctx.viewer.userId, 'nav.directory', 'see'))) return '';
    const q = (ctx.query.q ?? '').trim().toLowerCase();
    const people = (await directoryPeople(ctx.db, ctx.orgId, '')).filter((p) => !q
      || [p.name, p.position, p.department, p.location, p.email, p.phone].some((v) => (v ?? '').toLowerCase().includes(q)));
    const cell = (v: string | null) => `<td>${v ? escapeHtml(v) : ''}</td>`;
    const search = `<form class="directory-search" method="get" action="${escapeHtml(`${ctx.base}/${ctx.path}`)}"><label><span class="sr">${escapeHtml(x.search)}</span>`
      + `<input type="search" name="q" value="${escapeHtml(ctx.query.q ?? '')}" maxlength="40" placeholder="${escapeHtml(x.find)}"></label> <button class="button" type="submit">${escapeHtml(x.search)}</button></form>`;
    if (!people.length) return `<div class="directory">${search}<p class="muted">${escapeHtml(x.none)}</p></div>`;
    return `<div class="directory">${search}<div class="list-table"><table><thead><tr><th>${escapeHtml(x.name)}</th><th>${escapeHtml(x.position)}</th><th>${escapeHtml(x.department)}</th>`
      + `<th>${escapeHtml(x.location)}</th><th>${escapeHtml(x.phone)}</th><th>${escapeHtml(x.email)}</th></tr></thead><tbody>${people.map((p) => `<tr><td>${escapeHtml(p.name)}</td>`
      + `${cell(p.position)}${cell(p.department)}${cell(p.location)}`
      + `<td>${p.phone ? `<a href="tel:${escapeHtml(p.phone.replace(/[^+\d]/g, ''))}">${escapeHtml(p.phone)}</a>` : ''}</td>`
      + `<td>${p.email ? `<a href="mailto:${escapeHtml(p.email)}">${escapeHtml(p.email)}</a>` : ''}</td></tr>`).join('')}</tbody></table></div></div>`;
  },
}]);

const MEMBERS_TEXTS: Record<string, { title: string; text: string; login: string; signedIn: string; logout: string }> = {
  de: { title: 'Nur für Mitglieder', text: 'Diese Website ist nur für die Mitglieder von {{site}}. Bitte melden Sie sich an, um sie zu sehen.', login: 'Anmelden', signedIn: 'Angemeldet als {{name}}', logout: 'Abmelden' },
  fr: { title: 'Réservé aux membres', text: 'Ce site est réservé aux membres de {{site}}. Connectez-vous pour le voir.', login: 'Se connecter', signedIn: 'Connecté·e en tant que {{name}}', logout: 'Se déconnecter' },
  it: { title: 'Solo per i membri', text: 'Questo sito è riservato ai membri di {{site}}. Acceda per vederlo.', login: 'Accedi', signedIn: 'Accesso come {{name}}', logout: 'Esci' },
  en: { title: 'Members only', text: 'This website is for the members of {{site}} only. Sign in to see it.', login: 'Sign in', signedIn: 'Signed in as {{name}}', logout: 'Sign out' },
};

/** The page a site only for members shows to someone not signed in: a line and the way to sign in through the app. */
export function membersOnlyPage(lang: string, siteTitle: string, loginUrl: string): { title: string; bodyHtml: string } {
  const x = MEMBERS_TEXTS[lang] ?? MEMBERS_TEXTS.en;
  return { title: x.title, bodyHtml: `<p>${escapeHtml(x.text.replace('{{site}}', siteTitle))}</p>\n<p><a class="button" href="${escapeHtml(loginUrl)}">${escapeHtml(x.login)}</a></p>` };
}

export const CONTACT_TEXTS: Record<string, Record<string, string>> = {
  de: { name: 'Name', email: 'E-Mail', message: 'Nachricht', remarks: 'Bemerkungen', choose: 'Bitte wählen', yes: 'ja', send: 'Senden', sent: 'Danke! Ihre Nachricht ist angekommen.', failed: 'Die Nachricht konnte nicht gesendet werden. Bitte versuchen Sie es später noch einmal.', expired: 'Die Seite war zu lange offen. Bitte senden Sie die Nachricht noch einmal.' },
  fr: { name: 'Nom', email: 'E-mail', message: 'Message', remarks: 'Remarques', choose: 'Veuillez choisir', yes: 'oui', send: 'Envoyer', sent: 'Merci ! Votre message est bien arrivé.', failed: 'Le message n’a pas pu être envoyé. Veuillez réessayer plus tard.', expired: 'La page est restée ouverte trop longtemps. Veuillez renvoyer le message.' },
  it: { name: 'Nome', email: 'E-mail', message: 'Messaggio', remarks: 'Osservazioni', choose: 'Scelga', yes: 'sì', send: 'Invia', sent: 'Grazie! Il suo messaggio è arrivato.', failed: 'Non è stato possibile inviare il messaggio. Riprovi più tardi.', expired: 'La pagina è rimasta aperta troppo a lungo. Invii di nuovo il messaggio.' },
  en: { name: 'Name', email: 'E-mail', message: 'Message', remarks: 'Remarks', choose: 'Please choose', yes: 'yes', send: 'Send', sent: 'Thank you! Your message has arrived.', failed: 'The message could not be sent. Please try again later.', expired: 'The page was open too long. Please send the message again.' },
};

/** A contact form's anchor: `contact` for the page's first, `contact-<n>` for the others. */
export function contactAnchor(index: number): string {
  return index ? `contact-${index}` : 'contact';
}

/** A question's field (`f<n>`, n from 1): a line, choices of one or several, a tick; escaped, required ones marked. */
export function contactFieldHtml(f: ContactSpec['fields'][number], n: number, x: Record<string, string>): string {
  const name = `f${n}`;
  const label = `${escapeHtml(f.label)}${f.required ? ' *' : ''}`;
  const req = f.required ? ' required' : '';
  if (f.type === 'text') return `<label>${label}<input name="${name}" maxlength="${MAX_CONTACT_ANSWER}"${req}></label>`;
  if (f.type === 'check') return `<label class="check"><input type="checkbox" name="${name}" value="${escapeHtml(x.yes)}"${req}> <span>${label}</span></label>`;
  if (f.type === 'choice' && f.options.length > 5) {
    return `<label>${label}<select name="${name}"${req}><option value="">${escapeHtml(x.choose)}</option>${f.options.map((o) => `<option>${escapeHtml(o)}</option>`).join('')}</select></label>`;
  }
  const kind = f.type === 'choice' ? 'radio' : 'checkbox';
  // A required choice of one: the browser asks for one of the radios; of several: the server checks it.
  return `<fieldset><legend>${label}</legend>${f.options.map((o) => `<label class="check"><input type="${kind}" name="${name}" value="${escapeHtml(o)}"${kind === 'radio' ? req : ''}> <span>${escapeHtml(o)}</span></label>`).join('')}</fieldset>`;
}

/**
 * The contact form (no script): a hidden field only bots fill in, a signed time to tell a bot's speed; after sending a
 * line saying how it went. With a spec (`[[contact title="..." choice="..."]]`): its title, its line and its questions
 * before the message, which is then optional ("Remarks"); `index` tells the page's forms apart.
 */
export function contactFormHtml(lang: string, base: string, path: string, state: string, token: string, spec: ContactSpec = { title: '', when: '', fields: [] }, index = 0): string {
  const x = CONTACT_TEXTS[lang] ?? CONTACT_TEXTS.en;
  const id = contactAnchor(index);
  const head = `${spec.title ? `<h3>${escapeHtml(spec.title)}</h3>` : ''}${spec.when ? `<p class="hint">${escapeHtml(spec.when)}</p>` : ''}`;
  if (state === 'sent') return `<div class="contact-done" id="${id}">${head}<p class="notice" role="status">${escapeHtml(x.sent)}</p></div>`;
  const notice = state === 'failed' || state === 'expired' ? `<p class="notice error" role="alert">${escapeHtml(x[state])}</p>` : '';
  const asks = spec.fields.length > 0;
  return `<form class="contact" id="${id}" method="post" action="${escapeHtml(`${base}/contact`)}">${head}${notice}
<input type="hidden" name="t" value="${escapeHtml(token)}"><input type="hidden" name="page" value="${escapeHtml(path)}"><input type="hidden" name="form" value="${index}">
<p class="hp" aria-hidden="true"><label>Website <input name="website" tabindex="-1" autocomplete="off"></label></p>
<div class="row"><label>${escapeHtml(x.name)}<input name="name" required maxlength="120" autocomplete="name"></label>
<label>${escapeHtml(x.email)}<input type="email" name="email" required maxlength="200" autocomplete="email"></label></div>
${spec.fields.map((f, i) => contactFieldHtml(f, i + 1, x)).join('\n')}${asks ? '\n' : ''}<label>${escapeHtml(asks ? x.remarks : x.message)}<textarea name="message"${asks ? '' : ' required'} rows="${asks ? 3 : 6}" maxlength="${MAX_CONTACT_MESSAGE}"></textarea></label>
<button class="button" type="submit">${escapeHtml(x.send)}</button></form>`;
}

const contactMac = (orgId: string, at: number) => createHmac('sha256', purposeKey('website-contact')).update(`${orgId}:${at}`).digest('base64url').slice(0, 22);

/** When the form was drawn, signed for this organization: `<ms>.<mac>`. */
export function contactToken(orgId: string, now = Date.now()): string { // real time: a form's age against bots
  return `${now}.${contactMac(orgId, now)}`;
}

/** How long ago (ms) a token of this organization was made; null when it is not one. */
export function contactTokenAge(orgId: string, token: unknown, now = Date.now()): number | null { // real time: a form's age against bots
  const m = typeof token === 'string' ? /^(\d{10,16})\.([A-Za-z0-9_-]{22})$/.exec(token) : null;
  if (!m) return null;
  const at = Number(m[1]);
  const want = Buffer.from(contactMac(orgId, at));
  const got = Buffer.from(m[2]);
  return want.length === got.length && timingSafeEqual(want, got) && at <= now ? now - at : null;
}

/** The core's blocks are registered above; a plugin's through plugins.ts. */
export const CORE_BLOCKS_REGISTERED = CORE_WEBSITE_BLOCKS.every((id) => BLOCKS.has(id));

/** A page's text as HTML: Markdown (escaped), pictures of its own (`doc:<id>` -> /images/<id>), safe links only. */
export function pageTextHtml(markdown: string, base: string): string {
  return renderMarkdown(markdown, {
    image: (src, alt) => {
      const id = newsImageId(unescapeHtml(src));
      return id ? `<img src="${escapeHtml(`${base}/images/${id}`)}" alt="${alt}" loading="lazy" decoding="async">` : alt;
    },
    link: (href, label) => (safeHref(unescapeHtml(href)) ? `<a href="${fromRoot(href, base)}" rel="noopener">${label}</a>` : label),
  });
}

/** A link within the site (`/kontakt`) from where the site stands (`base`, '' behind the proxy); any other as it is. */
function fromRoot(href: string, base: string): string {
  return base && href.startsWith('/') && !href.startsWith('//') && !href.startsWith(`${base}/`) ? `${escapeHtml(base)}${href}` : href;
}

/**
 * Tiles as HTML: each a card with its picture, its title (a link when it leads somewhere: the whole card answers a
 * click through the link's ::after, so no link holds another) and its text. `picture` gives a picture's address.
 */
export function tilesHtml(tiles: readonly Tile[], base: string, picture: (id: string) => string, kind = 'tiles'): string {
  if (!tiles.length) return '';
  return `<div class="${escapeHtml(kind)}">${tiles.map((t) => {
    const linked = !!t.href && safeHref(t.href);
    const title = linked ? `<a href="${fromRoot(escapeHtml(t.href!), base)}">${escapeHtml(t.title)}</a>` : escapeHtml(t.title);
    // A tile with a picture and no text is a logo, its picture shown whole, unless it leads to a page of the site (a teaser).
    const kind = `tile${linked ? ' linked' : ''}${t.picture && !t.text && !(linked && t.href!.startsWith('/')) ? ' logo' : ''}`;
    return `<article class="${kind}">${t.picture ? `<img src="${escapeHtml(picture(t.picture))}" alt="" loading="lazy" decoding="async">` : ''}`
      + `<div class="tile-body"><h3>${title}</h3>${t.text ? pageTextHtml(t.text, base) : ''}</div></article>`;
  }).join('')}</div>`;
}

/** What a page's body may show beyond its own text: its subpages as tiles (`[[subpages]]`). */
export interface PageExtras { subpages?: readonly Tile[] }

/**
 * A page's body with its blocks drawn (`pageTree`): text, tiles, columns, bands (a picture behind one), boxes, rows of
 * buttons and the blocks; unknown blocks (a module switched off) leave nothing.
 */
export async function pageBodyHtml(body: string, ctx: WebsiteBlockContext, blocks: readonly WebsiteBlock[], extras: PageExtras = {}): Promise<string> {
  const picture = (id: string) => `${ctx.base}/images/${id}`;
  // How many blocks of each id came before (a page's second contact form is told apart from its first).
  const seen = new Map<string, number>();
  const draw = async (nodes: readonly PageNode[]): Promise<string> => {
    const out: string[] = [];
    for (const n of nodes) {
      if (n.kind === 'text') out.push(pageTextHtml(n.markdown, ctx.base));
      else if (n.kind === 'tiles') {
        const { intro, tiles } = splitTiles(n.markdown);
        if (intro) out.push(pageTextHtml(intro, ctx.base));
        out.push(tilesHtml(tiles, ctx.base, picture, n.upright ? 'tiles upright' : 'tiles'));
      } else if (n.kind === 'subpages') out.push(tilesHtml(extras.subpages ?? [], ctx.base, picture, 'tiles subpages'));
      else if (n.kind === 'columns') {
        const columns: string[] = [];
        for (const c of n.columns) columns.push(`<div class="column">\n${await draw(c)}\n</div>`);
        out.push(`<div class="columns">${columns.join('')}</div>`);
      } else if (n.kind === 'band') {
        const kind = `band band-${n.options.color}${n.options.center ? ' center' : ''}${n.picture ? ' picture' : ''}`;
        const back = n.picture ? `<img class="band-picture" src="${escapeHtml(picture(n.picture))}" alt="" loading="lazy" decoding="async">` : '';
        out.push(`<section class="${kind}">${back}<div class="band-inner">${await draw(n.children)}</div></section>`);
      } else if (n.kind === 'box') out.push(`<div class="box">${await draw(n.children)}</div>`);
      else if (n.kind === 'buttons') {
        const links = n.buttons.flatMap((b) => {
          const href = buttonHref(b.link, ctx.base);
          return href ? [`<a class="button${b.outline ? ' outline' : ''}" href="${escapeHtml(href)}">${escapeHtml(b.text)}</a>`] : [];
        });
        if (links.length) out.push(`<p class="buttons">${links.join('')}</p>`);
      } else {
        const block = blocks.find((b) => b.id === n.id);
        const index = seen.get(n.id) ?? 0;
        seen.set(n.id, index + 1);
        const html = block ? await block.render(ctx, { params: n.params, index }).catch(() => '') : '';
        if (html) out.push(`<section class="block block-${escapeHtml(n.id)}">${html}</section>`);
      }
    }
    return out.join('\n');
  };
  return draw(pageTree(body));
}

export interface SiteShell {
  lang: string;
  siteTitle: string;
  pageTitle: string;
  /** The page's path ('' = home). */
  path: string;
  /** The page in the site's other languages and its own (a site in one language: none): the menu's last entries. */
  languages?: readonly { language: string; path: string; current: boolean }[];
  /** The page's translations and itself for search engines (`hreflang`), whole addresses. */
  alternates?: readonly { language: string; url: string }[];
  /** The path of the language's home page ('' in the main language, else its code). */
  homePath?: string;
  /** The menu (`siteMenu`): its pages, each maybe with pages under it. */
  menu: (Pick<MenuItem, 'path' | 'title'> & { children?: Pick<MenuItem, 'path' | 'title' | 'group'>[]; away?: boolean })[];
  base: string;
  logo: string | null;
  bodyHtml: string;
  /** The design (it only names the stylesheet). */
  template?: SiteTemplate;
  /** Changes with the stylesheet (design and own CSS), so a browser fetches the new one at once. */
  styleVersion?: string;
  /** The page's title picture (its address) and the line over it. */
  hero?: { src: string; text: string } | null;
  /** The organization's own frame (DEFAULT_FRAME's placeholders); empty or unusable: the design's. */
  frame?: string;
  /** The tab's and search engines' title when the page has its own (else `<page> – <site>`, the home page the site's). */
  headTitle?: string;
  /** For search engines and link previews: the page's description, its own address and a picture (absolute addresses). */
  meta?: { description: string; url: string; image: string | null; wide?: boolean } | null;
  /** The browser tab's icon (the organization's logo, served by the site). */
  icon?: string | null;
  /** The footer's text, social links and legal notice page (`footerHtml`); without it the site's title and the product. */
  footer?: SiteFooter | null;
  /** The paths of the site's pages (the footer links its legal notice only when that page is there). */
  paths?: readonly string[];
  /** Who is signed in on a site only for members: the footer names them with a way to sign out. */
  viewer?: SiteViewer | null;
}

/** The footer's words in the site's language. */
const FOOTER_TEXTS: Record<string, { imprint: string; social: string }> = {
  de: { imprint: 'Impressum', social: 'Soziale Netzwerke' },
  fr: { imprint: 'Mentions légales', social: 'Réseaux sociaux' },
  it: { imprint: 'Note legali', social: 'Social network' },
  en: { imprint: 'Legal notice', social: 'Social networks' },
};

/** The social networks' signs: drawn in the text's color, inline (the site's policy loads no picture from elsewhere). */
const SOCIAL_ICONS: Record<string, string> = {
  instagram: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none"/></svg>',
  facebook: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M14 8.6V11h3.4l-.5 3.6H14V22h-3.8v-7.4H7.5V11h2.7V8.3C10.2 5.6 11.8 4 14.4 4c1.2 0 2.3.1 2.6.1v3.1h-1.8c-.9 0-1.2.5-1.2 1.4z"/></svg>',
  youtube: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M6 5h12a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4zm4 3.8v6.4l5.4-3.2z"/></svg>',
  tiktok: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M14 3h3c.3 2 1.7 3.5 4 3.8v3.1c-1.5 0-2.9-.5-4-1.2V15a6 6 0 1 1-6-6v3.2a2.8 2.8 0 1 0 3 2.8z"/></svg>',
  linkedin: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4.5 3a2 2 0 1 1 0 4 2 2 0 0 1 0-4zM3 9h3v12H3zM9 9h3v1.7c.6-1 1.9-2 3.8-2 3.2 0 4.2 2 4.2 5V21h-3v-6.3c0-1.6-.4-3-2.1-3-1.9 0-2.9 1.2-2.9 3.2V21H9z"/></svg>',
};

/**
 * The footer ({{footer}}): its partners' logos, its text (Markdown, links only, no pictures; `[[next]]` between columns), its social links, then the site's title, the
 * legal notice (when that page is there) and the product.
 */
export function footerHtml(footer: SiteFooter | null | undefined, siteTitle: string, base: string, lang: string, paths: readonly string[] = [], viewer?: SiteViewer | null): string {
  const words = FOOTER_TEXTS[lang] ?? FOOTER_TEXTS.en;
  const out: string[] = [];
  if (footer?.logos) {
    const { title, gray, items } = footer.logos;
    out.push(`<div class="footer-logos${gray ? ' gray' : ''}">${title ? `<p>${escapeHtml(title)}</p>` : ''}<ul>${items.map((i) => {
      const shown = i.picture ? `<img src="${escapeHtml(`${base}/images/${i.picture}`)}" alt="${escapeHtml(i.name)}" loading="lazy" decoding="async">` : `<span>${escapeHtml(i.name)}</span>`;
      return `<li>${i.link ? `<a href="${escapeHtml(i.link)}" rel="noopener" title="${escapeHtml(i.name)}">${shown}</a>` : shown}</li>`;
    }).join('')}</ul></div>`);
  }
  if (footer?.text.trim()) {
    const columns = footer.text.replace(/\r\n?/g, '\n').split(/^\s*\[\[next\]\]\s*$/m).filter((c) => c.trim()).map((c) => `<div class="footer-text">${renderMarkdown(c, {
      image: (_src, alt) => alt,
      link: (href, label) => (safeHref(unescapeHtml(href)) ? `<a href="${fromRoot(href, base)}" rel="noopener">${label}</a>` : label),
    })}</div>`);
    if (columns.length > 1) out.push(`<div class="footer-columns">${columns.join('')}</div>`);
    else out.push(...columns);
  }
  const links = SOCIAL_NETWORKS.filter((n) => footer?.links[n]);
  if (links.length) {
    out.push(`<ul class="social" aria-label="${escapeHtml(words.social)}">${links
      .map((n) => `<li><a href="${escapeHtml(footer!.links[n]!)}" rel="noopener me" aria-label="${escapeHtml(SOCIAL_NAMES[n])}" title="${escapeHtml(SOCIAL_NAMES[n])}">${SOCIAL_ICONS[n] ?? escapeHtml(SOCIAL_NAMES[n])}</a></li>`).join('')}</ul>`);
  }
  const imprint = footer?.imprint && paths.includes(footer.imprint)
    ? ` · <a href="${escapeHtml(`${base}/${footer.imprint}`)}">${escapeHtml(words.imprint)}</a>` : '';
  const m = MEMBERS_TEXTS[lang] ?? MEMBERS_TEXTS.en;
  const signedIn = viewer ? ` · ${escapeHtml(m.signedIn.replace('{{name}}', viewer.name))} · <a href="${escapeHtml(`${base}/_logout`)}">${escapeHtml(m.logout)}</a>` : '';
  out.push(`<div class="footer-meta">${escapeHtml(siteTitle)}${imprint} · ${escapeHtml(PRODUCT.name)}${signedIn}</div>`);
  return out.join('\n');
}

/** The page shown for an address that is no page, in the site's language. */
const NOT_FOUND: Record<string, { title: string; text: string; home: string }> = {
  de: { title: 'Seite nicht gefunden', text: 'Diese Seite gibt es nicht (mehr).', home: 'Zur Startseite' },
  fr: { title: 'Page introuvable', text: 'Cette page n’existe pas (ou plus).', home: 'Vers la page d’accueil' },
  it: { title: 'Pagina non trovata', text: 'Questa pagina non esiste (più).', home: 'Alla pagina iniziale' },
  en: { title: 'Page not found', text: 'This page does not exist (anymore).', home: 'To the home page' },
};

/** The not-found page's title and text with a way back home. */
export function notFoundPage(lang: string, base: string, home = ''): { title: string; bodyHtml: string } {
  const w = NOT_FOUND[lang] ?? NOT_FOUND.en;
  return { title: w.title, bodyHtml: `<p>${escapeHtml(w.text)}</p>\n<p><a class="button" href="${escapeHtml(`${base}/${home}`)}">${escapeHtml(w.home)}</a></p>` };
}

/** The site's pages for search engines: every page at its address (the home page at the root). */
export function sitemapXml(origin: string, paths: readonly string[]): string {
  const urls = [...new Set(paths)].map((p) => `  <url><loc>${escapeHtml(`${origin}/${p}`)}</loc></url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

/** Search engines may read everything; the sitemap says where the pages are. */
export function robotsTxt(origin: string): string {
  return `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`;
}

/** The locale a link preview names (Open Graph), for the site's language. */
const OG_LOCALE: Record<string, string> = { de: 'de_CH', fr: 'fr_CH', it: 'it_CH', en: 'en_GB' };

/** The head's lines for search engines, link previews (Open Graph) and the tab's icon. */
function headMeta(s: SiteShell): string {
  const lines: string[] = [];
  const m = s.meta;
  if (m) {
    const attr = (v: string) => escapeHtml(v);
    if (m.description) lines.push(`<meta name="description" content="${attr(m.description)}">`);
    lines.push(`<link rel="canonical" href="${attr(m.url)}">`);
    if ((s.alternates?.length ?? 0) > 1) for (const a of s.alternates!) lines.push(`<link rel="alternate" hreflang="${attr(a.language)}" href="${attr(a.url)}">`);
    lines.push('<meta property="og:type" content="website">');
    lines.push(`<meta property="og:site_name" content="${attr(s.siteTitle)}">`);
    lines.push(`<meta property="og:title" content="${attr(s.headTitle || (s.path === (s.homePath ?? '') ? s.siteTitle : s.pageTitle))}">`);
    if (m.description) lines.push(`<meta property="og:description" content="${attr(m.description)}">`);
    lines.push(`<meta property="og:url" content="${attr(m.url)}">`);
    lines.push(`<meta property="og:locale" content="${OG_LOCALE[s.lang] ?? 'en_GB'}">`);
    if (m.image) lines.push(`<meta property="og:image" content="${attr(m.image)}">`);
    lines.push(`<meta name="twitter:card" content="${m.image && m.wide !== false ? 'summary_large_image' : 'summary'}">`);
  }
  if (s.icon) lines.push(`<link rel="icon" href="${escapeHtml(s.icon)}">`);
  return lines.length ? `${lines.join('\n')}\n` : '';
}

/** The arrow after a menu entry that leads out of the site (inline, no script; it takes the link's colour). */
const AWAY_ARROW = '<svg class="away-arrow" aria-hidden="true" viewBox="0 0 16 16" width="0.9em" height="0.9em"><path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** The languages by their own names. */
const LANGUAGE_NAMES: Record<string, string> = { de: 'Deutsch', fr: 'Français', it: 'Italiano', en: 'English' };

/** The whole page: the site's head (its stylesheet, no script), then the frame (header, title picture, page, footer) filled in. */
export function siteHtml(s: SiteShell): string {
  const href = (path: string) => escapeHtml(`${s.base}/${path}`);
  const home = s.homePath ?? '';
  const title = s.headTitle || (s.path === home ? s.siteTitle : `${s.pageTitle} – ${s.siteTitle}`);
  // A page with pages under it: a submenu (shown on hover or focus; on a narrow screen open in the page's own part).
  // `away`: a page outside the site (the members' page), an arrow after its title says so.
  const link = (m: { path: string; title: string; away?: boolean }) => `<a href="${href(m.path)}"${m.path === s.path ? ' aria-current="page"' : ''}${m.away ? ' class="away"' : ''}>${escapeHtml(m.title)}${m.away ? AWAY_ARROW : ''}</a>`;
  // Where an entry stands in the bar, by the length of the titles: its submenu's groups gather on that side.
  const side = (m: SiteShell['menu'][number]) => {
    const width = (e: { title: string }) => e.title.length + 4;
    const before = s.menu.slice(0, s.menu.indexOf(m)).reduce((n, e) => n + width(e), 0);
    const at = (before + width(m) / 2) / s.menu.reduce((n, e) => n + width(e), 0);
    return at < 1 / 3 ? '' : at < 0.6 ? ' mid' : ' end';
  };
  // With groups each is a list of its own under its title, side by side.
  const submenu = (m: SiteShell['menu'][number], children: NonNullable<SiteShell['menu'][number]['children']>) => {
    const list = (pages: typeof children) => pages.map((c) => `<li>${link(c)}</li>`).join('');
    const groups = menuGroups(children);
    if (!groups.some((g) => g.title)) return `<ul>${list(children)}</ul>`;
    return `<ul class="groups${side(m)}">${groups.map((g) => `<li class="group">${g.title ? `<span>${escapeHtml(g.title)}</span>` : ''}<ul>${list(g.pages)}</ul></li>`).join('')}</ul>`;
  };
  const entry = (m: SiteShell['menu'][number]) => (m.children?.length
    ? `<li class="has-sub${m.path === s.path || m.children.some((c) => c.path === s.path) ? ' open' : ''}">${link(m)}${submenu(m, m.children)}</li>`
    : `<li>${link(m)}</li>`);
  // The languages are one entry of the bar, so a narrow window never takes them apart.
  const languages = s.languages?.length ? `<li class="langs">${s.languages.map((l) => `<a href="${href(l.path)}" lang="${escapeHtml(l.language)}" hreflang="${escapeHtml(l.language)}" title="${escapeHtml(LANGUAGE_NAMES[l.language] ?? l.language)}"${l.current ? ' aria-current="true"' : ''}>${escapeHtml(l.language.toUpperCase())}</a>`).join('')}</li>` : '';
  const menu = s.menu.length > 1 || s.menu.some((m) => m.children?.length) || languages
    ? `<nav><ul>${s.menu.map(entry).join('')}${languages}</ul></nav>`
    : '';
  const hero = s.hero
    ? `<section class="hero"><img src="${escapeHtml(s.hero.src)}" alt=""><div class="hero-text"><div class="wrap"><h1>${escapeHtml(s.pageTitle)}</h1>${s.hero.text ? `<p>${escapeHtml(s.hero.text)}</p>` : ''}</div></div></section>\n`
    : '';
  const frame = s.frame && s.frame.trim() && frameProblem(s.frame) === null ? s.frame : DEFAULT_FRAME;
  const body = fillFrame(frame, {
    home: href(home),
    logo: s.logo ? `<img src="${escapeHtml(s.logo)}" alt="">` : '',
    siteTitle: escapeHtml(s.siteTitle),
    pageTitle: escapeHtml(s.pageTitle),
    menu,
    hero,
    // A home page that opens with a band has its own headline: its title is there for who does not see the page.
    heading: s.hero ? '' : `<h1${s.path === home && /^\s*<section class="band/.test(s.bodyHtml) ? ' class="sr"' : ''}>${escapeHtml(s.pageTitle)}</h1>\n`,
    content: s.bodyHtml,
    footer: footerHtml(s.footer, s.siteTitle, s.base, s.lang, s.paths, s.viewer),
    product: escapeHtml(PRODUCT.name),
  });
  return `<!DOCTYPE html>
<html lang="${escapeHtml(s.lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
${headMeta(s)}<link rel="stylesheet" href="${href(`style.css?v=${s.styleVersion ?? s.template ?? 'classic'}`)}">
</head>
<body>
${body}
</body>
</html>
`;
}

/**
 * A piece of the site for another website's iframe (`/_embed/...`): the site's stylesheet and the piece, no menu, no
 * footer, nothing that runs; its own links (a date's sign-up) stay in the frame.
 */
export function embedHtml(p: { lang: string; title: string; siteTitle: string; base: string; styleVersion: string; bodyHtml: string; look?: string }): string {
  return `<!DOCTYPE html>
<html lang="${escapeHtml(p.lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(p.title === p.siteTitle ? p.siteTitle : `${p.title} – ${p.siteTitle}`)}</title>
<link rel="stylesheet" href="${escapeHtml(`${p.base}/style.css?v=${p.styleVersion}&embed=${p.look || 'site'}`)}">
</head>
<body class="embed">
<main class="embed-main">
${p.bodyHtml}
</main>
</body>
</html>
`;
}

/**
 * A picture of an album on a page of its own (`<site>/_picture/<id>`, from the `gallery` block): big, its text behind
 * an info button (a `<details>`: no script on the site) when it has one, the way back to the gallery's page
 * (`back`) and to the album's picture before and after.
 */
export function picturePageHtml(p: { lang: string; base: string; album: { title: string; day: string }; id: string; caption: string; index: number; count: number;
  prev: string | null; next: string | null; back: string; from: string }): string {
  const link = (id: string) => `${p.base}/_picture/${id}${p.from ? `?from=${encodeURIComponent(p.from)}` : ''}`;
  const info = t(p.lang, { en: 'About this picture', de: 'Zu diesem Bild', fr: 'À propos de cette photo', it: 'Su questa foto' });
  return `<div class="picture-page">
<p class="picture-head"><a href="${escapeHtml(p.back)}">‹ ${escapeHtml(p.album.title)}</a> <span class="muted">${escapeHtml(dayText(p.album.day, p.lang))} · ${p.index + 1} / ${p.count}</span></p>
<figure class="picture-big"><img src="${escapeHtml(`${p.base}/images/${p.id}`)}" alt="${escapeHtml(p.caption)}">${p.caption
    ? `<details class="picture-info"><summary title="${escapeHtml(info)}"><span aria-hidden="true">i</span><span class="sr">${escapeHtml(info)}</span></summary><p>${escapeHtml(p.caption)}</p></details>` : ''}</figure>
<p class="picture-nav">${p.prev ? `<a rel="prev" href="${escapeHtml(link(p.prev))}">‹ ${escapeHtml(t(p.lang, { en: 'Previous', de: 'Vorheriges', fr: 'Précédente', it: 'Precedente' }))}</a>` : '<span></span>'}${p.next
    ? `<a rel="next" href="${escapeHtml(link(p.next))}">${escapeHtml(t(p.lang, { en: 'Next', de: 'Nächstes', fr: 'Suivante', it: 'Successiva' }))} ›</a>` : ''}</p>
</div>`;
}

/** What has a white ground of its own in a piece (cards, tables, fields): its text stays dark when the rest is light. */
const EMBED_CARDS = '.events li,.board div,.list-card,.list-table table,.tile,.contact .text,.notice,.signin a';

/**
 * A piece's look beyond accent and typeface (which `siteCss` takes): light text for a dark page around the frame,
 * the cards and fields keeping their dark text and the accent's links (`accent` the color the piece is drawn in).
 */
export function embedLookCss(look: EmbedLook, accent: string): string {
  if (!look.light) return '';
  const link = isDarkColor(accent) ? accent : shade(accent, 0.45);
  return [
    'body.embed{color:#f3f5f7}',
    'body.embed :is(h1,h2,h3,h4,legend,label){color:inherit}',
    'body.embed a:not(.button){color:#fff}',
    'body.embed :is(.muted,.hint,.when,.where,.full){color:#c3cbd4}',
    'body.embed blockquote{background:rgba(255,255,255,.08)}',
    `body.embed :is(${EMBED_CARDS}){color:#1d232b}`,
    `body.embed :is(${EMBED_CARDS}) :is(.muted,.hint,.when,.where,.full){color:#5b6573}`,
    `body.embed :is(${EMBED_CARDS}) a:not(.button){color:${link}}`,
    'body.embed :is(.contact input,.contact textarea,.contact select,.directory-search input){color:#1d232b}',
  ].map((l) => `${l}\n`).join('');
}

/** A color mixed with white (`amount` 0 = the color, 1 = white), as #rrggbb. */
export function tint(hex: string, amount: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return '#ffffff';
  const n = parseInt(m[1], 16);
  const mix = (c: number) => Math.round(c + (255 - c) * amount).toString(16).padStart(2, '0');
  return `#${mix((n >> 16) & 255)}${mix((n >> 8) & 255)}${mix(n & 255)}`;
}

/** A color mixed with black (`amount` 0 = the color, 1 = black), as #rrggbb. */
export function shade(hex: string, amount: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return '#000000';
  const n = parseInt(m[1], 16);
  const mix = (c: number) => Math.round(c * (1 - amount)).toString(16).padStart(2, '0');
  return `#${mix((n >> 16) & 255)}${mix((n >> 8) & 255)}${mix(n & 255)}`;
}

/** What every design shares: the text, pictures, blocks and the title picture's frame. */
function baseCss(accent: string, onAccent: string): string {
  return `*{box-sizing:border-box}
body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;line-height:1.6;color:#1d232b}
.wrap{max-width:960px;margin:0 auto;padding:0 20px}
.brand{display:flex;align-items:center;gap:12px;color:inherit;text-decoration:none;font-weight:700;font-size:1.3rem}
.brand img{height:44px;width:auto;border-radius:6px;background:#fff}
nav ul{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:4px}
nav a{color:inherit;text-decoration:none;padding:6px 12px;display:block}
nav .away-arrow{margin-left:.3em;vertical-align:-.05em}
h1{font-size:2rem;line-height:1.2;margin:24px 0 16px}
h2{margin-top:32px}
a{color:${isDarkColor(accent) ? accent : shade(accent, 0.45)}}
img{max-width:100%;height:auto;border-radius:8px}
blockquote{margin:16px 0;padding:8px 16px;border-left:4px solid ${accent};background:#f3f5f7}
.block{margin:24px 0}
main>:first-child{margin-top:0}
.muted{color:#5b6573}
.events{list-style:none;padding:0;margin:0;display:grid;gap:12px}
.events li{border:1px solid #e3e8f0;border-radius:10px;padding:12px 16px;background:#fff}
.events .when{font-size:.9rem;color:#5b6573}
.events .what{font-weight:700;font-size:1.1rem}
.events .where{color:#5b6573}
.events .shifts{list-style:none;padding:0;margin:8px 0 0;display:grid;gap:4px}
.events .shifts li{border:none;border-radius:0;box-shadow:none;background:none;padding:0}
.shifts .free{color:#15803d;font-size:.9rem}
.shifts .full{color:#5b6573;font-size:.9rem}
body.embed{background:transparent;margin:0}
.embed-main{padding:8px 4px;max-width:none}
.embed-main h1{font-size:1.5rem;margin:0 0 8px}
.events .signup-line{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;margin-top:8px}
.events .signup-line .hint,.signup .hint,.signup .when,.signup .where{font-size:.9rem;color:#5b6573}
.signup .when{font-weight:600;margin-bottom:0}
.signup .where{margin-top:2px}
.signup form{margin-top:24px}
.contact h2{margin:0}
.library h3{margin-bottom:4px}
.columns{display:grid;grid-template-columns:1fr 1fr;gap:32px;align-items:start}
.column>:first-child{margin-top:0}
@media (max-width:720px){.columns{grid-template-columns:1fr;gap:0}}
.news article{padding:4px 0 16px;border-bottom:1px solid #e3e8f0}
.news article:last-child{border-bottom:none}
.news h3{margin:2px 0 8px;font-size:1.3rem}
.news .when,.gallery .when{font-size:.9rem;color:#5b6573}
.gallery h3{margin:24px 0 0}
.gallery .pictures{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px;margin-top:10px}
.gallery .pictures img{width:100%;aspect-ratio:4/3;object-fit:cover;display:block}
.gallery .pictures a{position:relative;display:block;border-radius:8px;overflow:hidden}
.gallery .caption{position:absolute;left:0;right:0;bottom:0;padding:6px 8px;background:rgba(0,0,0,.66);color:#fff;font-size:.85rem;line-height:1.3;opacity:0;transition:opacity .15s;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.gallery .pictures a:hover .caption,.gallery .pictures a:focus-visible .caption{opacity:1}
.picture-head{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:baseline;margin:0 0 12px}
.picture-big{position:relative;margin:0}
.picture-big img{display:block;width:100%;max-height:78vh;object-fit:contain;background:#111;border-radius:8px}
.picture-info summary{list-style:none;position:absolute;z-index:1;top:10px;right:10px;width:38px;height:38px;border-radius:50%;background:rgba(0,0,0,.6);color:#fff;font:700 20px/38px Georgia,serif;text-align:center;cursor:pointer}
.picture-info summary::-webkit-details-marker{display:none}
.picture-info summary:focus-visible{outline:2px solid #fff;outline-offset:2px}
.picture-info[open] summary{background:#fff;color:#111}
.picture-info{position:absolute;top:0;left:0;right:0}
.picture-info p{margin:0;padding:16px 60px 16px 16px;background:rgba(0,0,0,.72);color:#fff;border-radius:8px 8px 0 0}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.picture-nav{display:flex;justify-content:space-between;margin:12px 0 0}
.contact{display:grid;gap:14px;max-width:560px}
.contact label{display:grid;gap:4px;font-weight:600}
.contact input,.contact textarea,.contact select,.directory-search input{font:inherit;font-weight:400;padding:10px 12px;border:1px solid #c9d1da;border-radius:8px;background:#fff;color:inherit}
.contact input:focus,.contact textarea:focus,.contact select:focus,.directory-search input:focus{outline:2px solid ${accent};outline-offset:1px;border-color:transparent}
.contact button{justify-self:start;border:none;cursor:pointer;font:inherit;font-weight:600}
.contact .row{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:14px}
.contact label,.contact .row>*{min-width:0}
.contact input,.contact textarea,.contact select{min-width:0;max-width:100%}
.contact fieldset{border:none;padding:0;margin:0;display:grid;gap:8px}
.contact legend{font-weight:600;padding:0;margin-bottom:6px}
.contact label.check{display:flex;gap:10px;align-items:flex-start;font-weight:400}
.contact label.check input{padding:0;margin-top:4px}
.contact .hint{font-size:.9rem;color:#5b6573;margin:0}
.signin{display:flex;flex-wrap:wrap;gap:8px}
.signin a{display:inline-flex;align-items:center;gap:10px;padding:9px 16px;border:1px solid #c9d1da;border-radius:8px;background:#fff;color:#1f2933;text-decoration:none;font-weight:600}
.signin a:hover{border-color:#8a96a3}.signin svg{width:18px;height:18px;flex:none}
.contact .or{margin:6px 0 0;font-weight:600}
.contact h3,.contact-done h3{margin:0}
.contact details summary{cursor:pointer;font-weight:600}
.contact details[open] summary{margin-bottom:10px}
.contact details .row+.row{margin-top:10px}
.contact .text{white-space:pre-line;padding:12px 16px;border-radius:8px;background:#f3f5f8}
.board{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px;margin:0}
.board div{padding:12px 16px;border:1px solid #e3e8f0;border-radius:10px;background:#fff}
.board dt{font-size:.9rem;color:#5b6573}
.board dd{margin:2px 0 0;font-weight:600}
.site-list+.site-list{margin-top:40px}
.site-list h3{margin:24px 0 8px}
.directory-search{display:flex;gap:8px;align-items:stretch;flex-wrap:wrap;margin:0 0 16px}
.directory-search label{flex:0 1 22rem}
.directory-search input{width:100%;box-sizing:border-box;height:100%}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.list-table{overflow-x:auto}
.list-table table{width:100%;border-collapse:collapse;background:#fff}
.list-table th,.list-table td{text-align:left;padding:8px 12px;border-bottom:1px solid #e3e8f0;vertical-align:top}
.list-table th{font-size:.85rem;color:#5b6573;font-weight:600}
.list-table .num{text-align:right;white-space:nowrap}
.list-table tr.group th{padding:20px 12px 6px;font-size:1.05rem;color:inherit;font-weight:700;border-bottom:2px solid #e3e8f0}
.list-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:16px}
.list-card{border:1px solid #e3e8f0;border-radius:10px;background:#fff;overflow:hidden}
.list-card img{width:100%;aspect-ratio:4/3;object-fit:cover;display:block}
.list-card-body{padding:12px 16px}
.list-card h4{margin:0 0 6px;font-size:1.05rem}
.list-card dl{display:grid;grid-template-columns:auto 1fr;gap:2px 10px;margin:0 0 6px;font-size:.92rem}
.list-card dt{color:#5b6573}
.list-card dd{margin:0}
.list-card .text{font-size:.95rem}
.list-card .text>:first-child{margin-top:0}
.list-card .text>:last-child{margin-bottom:0}
.tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:20px;margin:20px 0 40px}
.tile{position:relative;display:flex;flex-direction:column;background:#fff;border:1px solid #e3e8f0;border-radius:10px;overflow:hidden;transition:transform .15s,box-shadow .15s}
.tile img{display:block;width:100%;aspect-ratio:16/10;object-fit:cover;border-radius:0}
.tiles.upright .tile img{aspect-ratio:4/5;object-position:center 20%}
.tile.logo img{aspect-ratio:12/5;object-fit:contain;padding:16px 20px;background:#fff}
.tile-body{padding:14px 18px 18px}
.tile h3{margin:0 0 6px;font-size:1.1rem;line-height:1.3}
.tile h3 a{color:inherit;text-decoration:none}
.tile h3 a::after{content:"";position:absolute;inset:0}
.tile-body p{margin:0 0 6px;color:#5b6573}
.tile-body>:last-child{margin-bottom:0}
.tile.linked:hover{transform:translateY(-3px);box-shadow:0 10px 24px rgba(0,0,0,.12)}
.tile.linked:focus-within{outline:2px solid ${accent};outline-offset:2px}
/* Links in its text stay above the title's, which covers the whole tile (so the title's own must not be positioned). */
.tile-body>:not(h3) a{position:relative;z-index:1}
nav li{position:relative}
nav li.langs{display:flex;align-items:center;margin-left:auto}nav li.langs a{margin:0;padding-left:7px;padding-right:7px;font-size:.85em;letter-spacing:.04em}nav li.langs a[aria-current=true]{text-decoration:underline;text-underline-offset:4px}
nav li>ul{display:none;position:absolute;top:100%;left:0;z-index:20;min-width:210px;flex-direction:column;flex-wrap:nowrap;gap:0;padding:6px;background:#fff;color:#1d232b;border-radius:8px;box-shadow:0 10px 28px rgba(0,0,0,.18);text-align:left}
nav li:hover>ul,nav li:focus-within>ul{display:flex}
@media (min-width:721px){nav li:hover>ul:has(>li:nth-child(11)),nav li:focus-within>ul:has(>li:nth-child(11)){display:grid;grid-template-columns:1fr 1fr;min-width:340px}}
nav li>ul a{color:#1d232b;margin:0;padding:8px 12px;border:none;border-radius:6px;transform:none;white-space:nowrap;text-transform:none;letter-spacing:normal;font-size:.95rem;font-style:normal;background:none;box-shadow:none}
nav li>ul a:hover,nav li>ul a[aria-current=page]{background:#eef1f5;color:#1d232b}
nav li.group{position:static}
nav li.group>span{display:block;padding:8px 12px 4px;font-size:.74rem;font-weight:700;letter-spacing:.1em;text-transform:uppercase;opacity:.65}
nav li.group>ul,nav li.group:hover>ul,nav li.group:focus-within>ul{position:static;display:flex;min-width:0;padding:0;background:none;box-shadow:none;color:inherit}
/* As wide as the menu, right under the entry's line: it never leaves the window, and the way down from the entry leads into it. */
@media (min-width:721px){nav>ul{position:relative}nav li:has(>ul.groups){position:static}nav li>ul.groups{top:auto;right:0}nav li:hover>ul.groups,nav li:focus-within>ul.groups{flex-direction:row;align-items:flex-start;gap:10px 18px;padding:10px;flex-wrap:wrap}nav li>ul.mid{justify-content:center}nav li>ul.end{justify-content:flex-end}}
nav .has-sub>a::after{content:"";display:inline-block;margin-left:6px;vertical-align:.2em;border:4px solid transparent;border-top-color:currentColor;border-bottom-width:0}
@media (max-width:720px){nav li>ul{position:static;display:none;min-width:0;padding:0 0 4px 14px;background:none;box-shadow:none;color:inherit}nav li.open>ul{display:flex}nav li>ul a{color:inherit}nav li>ul a:hover,nav li>ul a[aria-current=page]{background:rgba(127,127,127,.15);color:inherit}}
.hp{position:absolute;left:-10000px;width:1px;height:1px;overflow:hidden}
.notice{padding:12px 16px;border-radius:8px;background:#e8f5ee;color:#14532d}
.notice.error{background:#fdecec;color:#7f1d1d}
.button{display:inline-block;background:${accent};color:${onAccent};padding:10px 20px;border-radius:999px;text-decoration:none;font-weight:600}
.hero{position:relative;height:clamp(220px,42vw,440px);overflow:hidden;background:#2b3138}
.hero img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:0}
.hero-text{position:absolute;inset:0;display:flex;align-items:flex-end;color:#fff;background:linear-gradient(to top,rgba(0,0,0,.62),rgba(0,0,0,0) 65%)}
.hero-text .wrap{width:100%;padding-bottom:28px}
.hero h1{margin:0 0 6px;color:#fff;font-size:clamp(1.8rem,4.5vw,3rem);text-shadow:0 1px 4px rgba(0,0,0,.45)}
.hero p{margin:0;font-size:1.15rem;max-width:40em;text-shadow:0 1px 3px rgba(0,0,0,.45)}
footer{color:#5b6573;font-size:.9rem;padding:8px 0 32px}
.footer-text>:first-child{margin-top:0}
.footer-text p{margin:0 0 6px}
.footer-columns{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:28px 48px;margin:0 0 20px;text-align:left}
.footer-columns ul{list-style:none;margin:0 0 16px;padding:0}
.footer-columns li{margin:0 0 6px}
.footer-columns a{color:inherit;text-decoration:none}
.footer-columns a:hover{text-decoration:underline}
.footer-columns strong{display:block;margin-bottom:4px;font-size:.78rem;letter-spacing:.12em;text-transform:uppercase;opacity:.75}
.footer-logos{margin:0 0 28px;padding:0 0 28px;border-bottom:1px solid rgba(127,127,127,.3)}
.footer-logos p{margin:0 0 14px;font-size:.78rem;font-weight:700;letter-spacing:.12em;text-transform:uppercase;opacity:.75}
.footer-logos ul{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(170px,45%),1fr));gap:12px}
.footer-logos li,.footer-logos a{display:flex;align-items:center;justify-content:center}
.footer-logos li{height:72px;padding:8px 14px;background:#fff;color:#1d232b;border-radius:10px}
.footer-logos a{width:100%;height:100%;color:inherit;text-decoration:none;font-weight:600;text-align:center}
.footer-logos img{max-width:100%;max-height:56px;width:auto;object-fit:contain;border-radius:0}
.footer-logos.gray img{filter:grayscale(1);opacity:.75}
.footer-logos.gray li:hover img{filter:none;opacity:1}
footer .social{list-style:none;padding:0;margin:12px 0;display:flex;flex-wrap:wrap;gap:10px}
footer .social a{display:inline-flex;align-items:center;justify-content:center;width:38px;height:38px;border-radius:50%;background:rgba(127,127,127,.16);color:inherit;transition:background .15s}
footer .social a:hover{background:rgba(127,127,127,.3)}
footer .social svg{width:20px;height:20px}
.footer-meta{margin-top:8px}
${sectionsCss(accent, onAccent)}`;
}

/**
 * Bands, boxes and buttons: a band reaches across the window (a design whose page is a card: across the card,
 * `cardBandsCss`), its text in the page's column; in a column or a box it is a colored panel.
 */
function sectionsCss(accent: string, onAccent: string): string {
  const light = tint(accent, 0.9);
  const deep = shade(accent, 0.6);
  const ink = isDarkColor(accent) ? accent : shade(accent, 0.45);
  return `body{overflow-x:clip}
.buttons{display:flex;flex-wrap:wrap;gap:12px;margin:24px 0}
.button:hover{filter:brightness(1.08)}
.button.outline{background:transparent;color:${ink};box-shadow:inset 0 0 0 2px currentColor}
.band{position:relative;margin:48px calc(50% - 50vw);padding:56px calc(50vw - 50%);background:${accent};color:${onAccent}}
.band-inner>:first-child{margin-top:0}
.band-inner>:last-child{margin-bottom:0}
.band h1,.band h2,.band h3{color:inherit;border-color:currentColor}
.band a:not(.button){color:inherit}
.band.center{text-align:center}
.band.center .buttons{justify-content:center}
.band.center .band-inner>p,.band.center .band-inner>ul{margin-left:auto;margin-right:auto}
.band-accent .button:not(.outline){background:${onAccent};color:${isDarkColor(onAccent) ? tint(accent, 0.2) : ink}}
.band-accent .button.outline,.band-dark .button.outline,.band.picture .button.outline{color:inherit}
.band-light{background:${light};color:#1d232b}
.band-dark{background:${deep};color:#fff}
.band.picture{isolation:isolate;display:flex;align-items:center;min-height:clamp(280px,38vw,480px);background:#2b3138;color:#fff;overflow:hidden}
.band.picture .band-picture{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:0}
.band.picture::before{content:"";position:absolute;inset:0;z-index:1;background:rgba(0,0,0,.46)}
.band.picture .band-inner{position:relative;z-index:2;width:100%;text-shadow:0 1px 3px rgba(0,0,0,.4)}
.band.picture .button{text-shadow:none}
.band:has(+.band){margin-bottom:0}
.band+.band{margin-top:0}
.band .box{color:#1d232b}
.column .band,.box .band{margin:24px 0;padding:24px;border-radius:12px}
.box{margin:24px 0;padding:20px 24px;border-radius:10px;background:${light};border-left:5px solid ${accent}}
.box>:first-child{margin-top:0}
.box>:last-child{margin-bottom:0}
@media (max-width:720px){.band{padding-top:40px;padding-bottom:40px}}
`;
}

/** A design whose page is a card: a band spans the card (its 20 pixels of margin on either side), not the window. */
const CARD_BANDS_CSS = `main .band{margin-left:-20px;margin-right:-20px;padding-left:20px;padding-right:20px}
main .column .band,main .box .band{margin-left:0;margin-right:0;padding:24px}
`;

/** The typefaces the site is drawn in (the font files from the site itself, `/_fonts/...`). */
const FONT_STACKS = SITE_FONT_STACKS;

/** The font files a site serves: `<font>-400.woff2`, `-700`, `-800`/`-900` (very bold titles), `-400i` (italic), each of `@fontsource/<font>`, Latin. */
export function siteFontFile(file: string): { pkg: string; path: string } | null {
  const m = /^([a-z0-9-]+)-(400|700|800|900)(i?)\.woff2$/.exec(file);
  const font = m && (Object.keys(FONT_STACKS) as SiteFont[]).find((f) => f === m[1]);
  return font ? { pkg: `@fontsource/${font}`, path: `files/${font}-latin-${m[2]}-${m[3] ? 'italic' : 'normal'}.woff2` } : null;
}

/** The fonts' faces and where they apply: the text everywhere, the titles in headings and the site's name. */
export function fontsCss(text: SiteFont | null, heading: SiteFont | null, look: SiteLook | null = null): string {
  const faces = siteFontFaces([text, heading], '_fonts/', { font: heading ?? text, heavy: look?.weight === 'heavy', italic: look?.italic === true });
  return [
    ...faces,
    ...(text ? [`body,input,textarea,select,button{font-family:${FONT_STACKS[text]}}`] : []),
    ...(heading ? [`h1,h2,h3,h4,.brand{font-family:${FONT_STACKS[heading]}}`] : []),
  ].map((l) => `${l}\n`).join('');
}

const DESIGNS: Record<SiteTemplate, (accent: string, onAccent: string, page: string | null) => string> = {
  /** A bar in the organization's color, the page on a white card. */
  classic: (accent, onAccent, page) => `body{background:${page ?? '#f6f7f9'}}
header{background:${accent};color:${onAccent}}
header .wrap{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding-top:14px;padding-bottom:14px}
nav a{border-radius:999px}
nav a:hover,nav a[aria-current=page]{background:rgba(255,255,255,.2)}
main.wrap{background:#fff;margin-top:24px;margin-bottom:24px;padding-top:24px;padding-bottom:24px;border-radius:12px;box-shadow:0 1px 3px rgba(0,0,0,.08)}
`,
  /** White and wide, large type, the color in the details. */
  modern: (accent, onAccent) => `body{background:#fff}
.wrap{max-width:1100px}
header{background:#fff;color:#111;border-bottom:1px solid #e6e8eb;position:sticky;top:0;z-index:2}
header .wrap{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding-top:16px;padding-bottom:16px}
.brand{font-size:1.2rem;letter-spacing:-.01em}
nav a{color:#3b4350;font-weight:500;border-bottom:2px solid transparent;padding:6px 2px;margin:0 10px}
nav a:hover{color:#111}
nav a[aria-current=page]{color:#111;border-bottom-color:${accent}}
main.wrap{padding-top:40px;padding-bottom:48px}
h1{font-size:clamp(2.2rem,5vw,3.2rem);font-weight:800;letter-spacing:-.02em;margin-top:32px}
h2{font-size:1.6rem;letter-spacing:-.01em}
.hero{height:clamp(260px,50vw,560px)}
.events{grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:16px}
.events li{border:none;border-top:4px solid ${accent};border-radius:0;box-shadow:0 2px 12px rgba(0,0,0,.07);padding:16px 18px}
.button{border-radius:6px;padding:12px 24px}
.button:hover{filter:brightness(1.08)}
footer{border-top:1px solid #e6e8eb;padding-top:20px}
`,
  /** Soft colors, rounded shapes, titles in a serif. */
  friendly: (accent, onAccent, page) => `body{background:${page ?? tint(accent, 0.92)}}
header{background:${accent};color:${onAccent};border-radius:0 0 28px 28px}
header .wrap{display:flex;flex-direction:column;align-items:center;gap:10px;padding-top:22px;padding-bottom:18px;text-align:center}
.brand{flex-direction:column;gap:8px;font-family:Georgia,"Times New Roman",serif;font-size:1.6rem;font-weight:700}
.brand img{height:64px;border-radius:50%}
nav ul{justify-content:center}
nav a{border-radius:999px;background:rgba(255,255,255,.16)}
nav a:hover,nav a[aria-current=page]{background:rgba(255,255,255,.34)}
h1,h2,h3{font-family:Georgia,"Times New Roman",serif}
main.wrap{background:#fff;margin-top:24px;margin-bottom:24px;padding-top:28px;padding-bottom:28px;border-radius:24px;box-shadow:0 6px 24px rgba(0,0,0,.06)}
.hero{max-width:920px;margin:24px auto 0;border-radius:24px;height:clamp(220px,38vw,400px)}
.hero-text{align-items:center;justify-content:center;text-align:center;background:rgba(0,0,0,.34)}
.hero-text .wrap{padding-bottom:0}
.hero p{margin:0 auto}
.events li{border:none;border-left:6px solid ${accent};border-radius:16px;background:${tint(accent, 0.94)}}
.tile{border-radius:18px;border-color:${tint(accent, 0.8)}}
blockquote{border-radius:0 12px 12px 0;background:${tint(accent, 0.92)}}
footer{text-align:center}
footer .social{justify-content:center}
`,
  /** A dark bar with a stripe in the color, bold capitals, slanted accents. */
  sporty: (accent, onAccent) => `body{background:#f2f3f5}
header{background:#15181d;color:#fff;border-bottom:6px solid ${accent}}
header .wrap{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding-top:14px;padding-bottom:14px}
.brand{text-transform:uppercase;letter-spacing:.04em;font-weight:900;font-style:italic}
.brand img{border-radius:4px}
nav a{text-transform:uppercase;font-weight:700;font-size:.85rem;letter-spacing:.08em;padding:8px 14px;transform:skewX(-12deg)}
nav a:hover,nav a[aria-current=page]{background:${accent};color:${onAccent}}
h1,h2{text-transform:uppercase;font-weight:900;font-style:italic;letter-spacing:.01em}
h1{font-size:clamp(2rem,5vw,3rem)}
h1::after{content:"";display:block;width:72px;height:6px;margin-top:12px;background:${accent};transform:skewX(-24deg)}
.hero{clip-path:polygon(0 0,100% 0,100% 86%,0 100%)}
.hero h1::after{background:#fff}
.hero-text .wrap{padding-bottom:56px}
main.wrap{padding-top:16px;padding-bottom:40px}
.events li{border:none;border-left:8px solid ${accent};border-radius:0;box-shadow:0 2px 10px rgba(0,0,0,.08)}
.events .what{text-transform:uppercase;font-style:italic;font-weight:900}
.tile{border:none;border-radius:0;border-bottom:6px solid ${accent};box-shadow:0 2px 10px rgba(0,0,0,.08)}
.tile h3{text-transform:uppercase;font-style:italic;font-weight:900}
.button{border-radius:2px;text-transform:uppercase;letter-spacing:.06em;font-style:italic;transform:skewX(-10deg)}
footer{background:#15181d;color:#aab2bd;padding:24px 0 36px}
footer a{color:#fff}
`,
  /** A newspaper: a serif column, rules instead of cards, the color in the details. */
  journal: (accent) => `body{background:#fbfaf6;font-family:Georgia,"Times New Roman",serif;color:#222}
.wrap{max-width:780px}
header{color:#111;text-align:center;border-bottom:1px solid #d9d4c7}
header .wrap{display:flex;flex-direction:column;align-items:center;gap:10px;padding-top:28px;padding-bottom:0}
.brand{flex-direction:column;font-size:2.4rem;font-weight:700;letter-spacing:-.01em;padding-bottom:14px;border-bottom:4px double #222;width:100%;justify-content:center}
.brand img{height:56px;background:none}
nav ul{justify-content:center;padding:6px 0}
nav a{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-transform:uppercase;font-size:.78rem;letter-spacing:.14em;color:#444;padding:6px 14px}
nav a:hover,nav a[aria-current=page]{color:${accent}}
h1{font-size:clamp(2rem,4.5vw,2.8rem);font-weight:700;text-align:center;margin-top:36px}
h2{font-size:1.5rem;border-top:1px solid #d9d4c7;padding-top:20px}
main.wrap{padding-top:8px;padding-bottom:40px;font-size:1.08rem}
main.wrap>p:first-of-type::first-letter{float:left;font-size:3.4em;line-height:.9;padding:4px 8px 0 0;color:${accent}}
.hero{max-width:780px;margin:24px auto 0;height:clamp(200px,36vw,380px)}
.hero img{filter:saturate(.85)}
.hero-text{text-align:center}
.hero p{margin:0 auto}
blockquote{border-left:none;background:none;font-style:italic;font-size:1.2rem;text-align:center;border-top:1px solid #d9d4c7;border-bottom:1px solid #d9d4c7;padding:16px 24px}
.events{gap:0}
.events li{border:none;border-bottom:1px solid #d9d4c7;border-radius:0;background:none;padding:14px 0}
.events .when,.news .when,.gallery .when{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-transform:uppercase;font-size:.75rem;letter-spacing:.1em;color:${accent}}
.board div,.list-card{border-radius:0;background:none;border-color:#d9d4c7}
.tile{border:none;border-top:1px solid #d9d4c7;border-radius:0;background:none}
.tile img{filter:saturate(.85)}
.tile-body{padding:12px 0 0}
.tile.linked:hover{transform:none;box-shadow:none}
.tile.linked:hover h3{color:${accent}}
.button{border-radius:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-transform:uppercase;letter-spacing:.1em;font-size:.85rem}
footer{border-top:4px double #222;text-align:center;padding-top:20px}
footer .social{justify-content:center}
`,
  /** A dark page, the color as a glow; pictures stand out. */
  dark: (accent, onAccent) => `body{background:#101317;color:#e4e7eb}
a{color:${isDarkColor(accent) ? tint(accent, 0.45) : accent}}
header{background:rgba(16,19,23,.92);border-bottom:1px solid #242a32;position:sticky;top:0;z-index:2}
header .wrap{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding-top:14px;padding-bottom:14px}
.brand{color:#fff}
.brand img{background:none}
nav a{color:#b9c0c9;border-radius:999px}
nav a:hover{color:#fff}
nav a[aria-current=page]{color:#fff;background:${accent}33;box-shadow:inset 0 0 0 1px ${accent}88}
h1,h2,h3{color:#fff}
h1{font-size:clamp(2.1rem,5vw,3.2rem);font-weight:800;letter-spacing:-.02em}
main.wrap{padding-top:32px;padding-bottom:48px}
.hero{background:#000}
.hero-text{background:linear-gradient(to top,rgba(16,19,23,1),rgba(16,19,23,0) 70%)}
blockquote{background:#181c22}
.muted,.events .when,.events .where,.news .when,.gallery .when,.board dt,.list-card dt,.list-table th{color:#8e98a4}
.events li,.board div,.list-card,.list-table table{background:#181c22;border-color:#262c35}
.events li{border-radius:14px;box-shadow:0 0 0 1px #262c35,0 0 24px ${accent}14}
.list-table th,.list-table td,.news article{border-color:#262c35}
.contact input,.contact textarea,.contact select,.directory-search input{background:#181c22;border-color:#2e3540;color:#e4e7eb}
.contact .text{background:#181c22}
.contact .hint{color:#8e98a4}
.tile{background:#181c22;border-color:#262c35}
.tile-body p{color:#8e98a4}
.tile.linked:hover{box-shadow:0 0 24px ${accent}44}
nav li>ul{background:#181c22;color:#e4e7eb;box-shadow:0 10px 28px rgba(0,0,0,.6),0 0 0 1px #262c35}
nav li>ul a{color:#e4e7eb}
nav li>ul a:hover,nav li>ul a[aria-current=page]{background:#262c35;color:#fff}
.shifts .free{color:#86efac}
.shifts .full{color:#8e98a4}
.notice{background:#12301f;color:#b7f0cd}
.notice.error{background:#3a1616;color:#fbc4c4}
.button{box-shadow:0 0 24px ${accent}66;color:${onAccent}}
.band-light,.box{background:#181c22;color:#e4e7eb}
.band-dark{background:#07090b}
.band .box{color:#e4e7eb}
img{border-radius:12px}
footer{border-top:1px solid #242a32;color:#8e98a4;padding-top:20px}
`,
  /** Logo and menu in a column on the left; on a narrow screen they go on top. */
  sidebar: (accent, onAccent, page) => `body{background:${page ?? '#f5f6f8'}}
header{background:${accent};color:${onAccent}}
header .wrap{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding-top:14px;padding-bottom:14px}
nav a{border-radius:8px}
nav a:hover,nav a[aria-current=page]{background:rgba(255,255,255,.2)}
main.wrap{background:#fff;margin-top:24px;margin-bottom:24px;padding-top:24px;padding-bottom:24px;border-radius:12px}
@media (min-width:900px){
body{padding-left:260px}
header{position:fixed;left:0;top:0;bottom:0;width:260px;overflow-y:auto}
header .wrap{flex-direction:column;align-items:stretch;justify-content:flex-start;gap:28px;padding:32px 20px}
.brand{flex-direction:column;align-items:flex-start;font-size:1.35rem;line-height:1.25}
.brand img{height:72px}
nav ul{flex-direction:column;gap:2px}
nav a{padding:9px 14px}
nav a[aria-current=page]{font-weight:700}
nav li>ul{position:static;display:flex;min-width:0;padding:2px 0 6px 14px;background:none;box-shadow:none;color:inherit}
nav li:hover>ul.groups,nav li:focus-within>ul.groups{flex-direction:column;width:auto;padding:2px 0 6px 14px;gap:0}
nav li>ul a{color:inherit;padding:6px 12px}
nav li>ul a:hover,nav li>ul a[aria-current=page]{background:rgba(255,255,255,.2);color:inherit}
nav .has-sub>a::after{display:none}
nav li.langs{margin-left:0}
.hero{margin:24px 24px 0;border-radius:16px}
main.wrap{margin:24px;max-width:960px}
footer .wrap{margin:0 24px;max-width:960px}
}
`,
  /** A dotted color, white rounded cards, a tilted title picture. */
  playful: (accent, onAccent) => `body{background-color:${tint(accent, 0.86)};background-image:radial-gradient(${tint(accent, 0.7)} 2px,transparent 2px);background-size:22px 22px;font-family:ui-rounded,"Trebuchet MS","Segoe UI",system-ui,sans-serif}
header .wrap{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;background:#fff;border-radius:999px;margin-top:18px;padding:10px 14px 10px 22px;box-shadow:0 6px 0 ${tint(accent, 0.6)}}
.brand{color:${shade(accent, 0.35)};font-weight:800}
.brand img{border-radius:50%}
nav a{border-radius:999px;font-weight:700;color:${shade(accent, 0.35)}}
nav a:hover{background:${tint(accent, 0.85)}}
nav a[aria-current=page]{background:${accent};color:${onAccent}}
h1,h2{color:${shade(accent, 0.4)};font-weight:800}
.hero{max-width:900px;margin:32px auto 0;border-radius:28px;border:8px solid #fff;transform:rotate(-1.2deg);box-shadow:0 10px 0 ${tint(accent, 0.6)}}
.hero-text{background:linear-gradient(to top,rgba(0,0,0,.5),rgba(0,0,0,0) 60%)}
main.wrap{background:#fff;margin-top:32px;margin-bottom:28px;padding-top:28px;padding-bottom:32px;border-radius:32px;box-shadow:0 8px 0 ${tint(accent, 0.6)}}
.events li{border:3px solid ${tint(accent, 0.7)};border-radius:20px;background:${tint(accent, 0.94)}}
.events li:nth-child(even){transform:rotate(.4deg)}
.events li:nth-child(odd){transform:rotate(-.4deg)}
.board div,.list-card{border-radius:20px;border-width:3px}
.tile{border:3px solid ${tint(accent, 0.7)};border-radius:20px}
.tile:nth-child(even){transform:rotate(.5deg)}
.tile:nth-child(odd){transform:rotate(-.5deg)}
img{border-radius:18px}
.button{padding:12px 26px;font-weight:800;box-shadow:0 5px 0 ${shade(accent, 0.3)}}
footer{text-align:center}
footer .social{justify-content:center}
`,
  /** A deep bar in the color, wide capitals, a large title picture with its line in the light color, cards with pictures. */
  bold: (accent) => {
    const deep = shade(accent, 0.55);
    const light = isDarkColor(accent) ? tint(accent, 0.45) : accent;
    const onLight = isDarkColor(light) ? '#ffffff' : '#111111';
    const heavy = '"Arial Black","Helvetica Neue",Arial,system-ui,sans-serif';
    return `body{background:#f4f6fa;color:#1e2740}
.wrap{max-width:1140px}
header{background:${deep};color:#fff;position:sticky;top:0;z-index:5;box-shadow:0 2px 12px rgba(0,0,0,.25)}
header .wrap{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding-top:10px;padding-bottom:10px}
.brand{font-family:${heavy};text-transform:uppercase;letter-spacing:.12em;font-size:1rem}
.brand img{height:56px;border-radius:50%;border:3px solid ${light};background:#fff}
nav>ul>li>a{font-family:${heavy};text-transform:uppercase;letter-spacing:.12em;font-size:.72rem;padding:8px 6px;margin:0 4px;border-bottom:3px solid transparent}
nav>ul>li>a:hover{color:${light}}
nav>ul>li>a[aria-current=page],nav>ul>li.open>a{color:${light};border-bottom-color:${light}}
h1,h2,h3{font-family:${heavy};text-transform:uppercase;letter-spacing:.1em}
h1{color:${deep};font-size:clamp(1.6rem,4vw,2.4rem);margin-top:36px}
h2{font-size:1.2rem;color:${deep};margin-top:52px;padding-bottom:10px;border-bottom:3px solid ${light};display:inline-block}
h3{font-size:.95rem;color:${deep}}
.hero{height:clamp(300px,46vw,560px)}
.hero-text{align-items:center;background:linear-gradient(to top,${deep}e6,${deep}1a 75%)}
.hero h1{color:#fff;letter-spacing:.18em;font-size:clamp(1.8rem,5vw,3.6rem)}
.hero p{color:${light};text-transform:uppercase;letter-spacing:.3em;font-size:clamp(.95rem,2vw,1.25rem);font-weight:600}
main.wrap{padding-top:24px;padding-bottom:48px}
.tile{border:none;border-radius:4px;box-shadow:0 6px 20px rgba(0,0,0,.1)}
.tile h3{font-size:.88rem}
.events{grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:16px}
.events li{border:none;border-left:5px solid ${light};border-radius:2px;box-shadow:0 4px 14px rgba(0,0,0,.08)}
.events .what{color:${deep}}
blockquote{border-left-color:${light}}
.button{background:${light};color:${onLight};border-radius:3px;font-family:${heavy};text-transform:uppercase;letter-spacing:.12em;font-size:.78rem;padding:12px 24px}
footer{background:${deep};color:#d3d8e4;padding:36px 0;margin-top:48px}
footer a{color:${light}}
`;
  },
  /** Open and wide: the bar over the title picture, large centered titles, soft cards, a dark footer. */
  landing: (accent, onAccent, page) => `body{background:${page ?? '#fff'}}
.wrap{max-width:1140px}
header{background:#fff;color:#111;box-shadow:0 1px 0 #eceef1;position:relative;z-index:5}
header .wrap{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding-top:18px;padding-bottom:18px}
.brand{font-size:1.25rem}
nav a{font-weight:600;border-radius:999px;padding:8px 16px}
nav a:hover{background:rgba(127,127,127,.16)}
nav a[aria-current=page]{background:${accent};color:${onAccent}}
body:has(.hero) header{position:absolute;left:0;right:0;top:0;background:linear-gradient(to bottom,rgba(0,0,0,.55),rgba(0,0,0,0));color:#fff;box-shadow:none}
.hero{height:clamp(400px,72vh,760px)}
.hero-text{align-items:center;justify-content:center;text-align:center;background:rgba(0,0,0,.36)}
.hero-text .wrap{padding:60px 20px 0}
.hero h1{font-size:clamp(2.4rem,6.5vw,4.6rem);letter-spacing:-.02em}
.hero p{margin:0 auto;font-size:clamp(1.1rem,2.2vw,1.45rem)}
h1{font-size:clamp(2.2rem,5vw,3.4rem);text-align:center;letter-spacing:-.02em;margin:56px 0 32px}
h2{font-size:clamp(1.5rem,3vw,2.1rem);letter-spacing:-.01em;margin-top:56px}
main.wrap{padding-top:48px;padding-bottom:64px}
.button{padding:14px 28px;box-shadow:0 6px 18px rgba(0,0,0,.14)}
.tile,.events li,.list-card,.board div{border:none;border-radius:16px;box-shadow:0 8px 28px rgba(0,0,0,.08)}
.band{padding-top:80px;padding-bottom:80px}
.band h2{font-size:clamp(1.8rem,4vw,2.6rem);margin-top:0}
footer{background:#14171c;color:#aab2bd;padding:44px 0 52px;margin-top:0}
footer a{color:#fff}
main>.band:last-child{margin-bottom:-64px}
`,
  /** Calm: a serif for the titles, light colors, thin rules, the logo and menu centered. */
  elegant: (accent, onAccent, page) => {
    const ground = page ?? '#faf8f5';
    const ink = isDarkColor(accent) ? accent : shade(accent, 0.45);
    return `body{background:${ground};color:#2a2724}
.wrap{max-width:860px}
header{text-align:center;border-bottom:1px solid #e7e2da}
header .wrap{display:flex;flex-direction:column;align-items:center;gap:14px;padding-top:34px;padding-bottom:12px}
.brand{flex-direction:column;gap:10px;font-size:2rem;font-weight:400;letter-spacing:.01em}
.brand img{height:60px;background:none}
nav ul{justify-content:center}
nav a{text-transform:uppercase;font-size:.78rem;letter-spacing:.16em;color:#5d574f;padding:6px 14px}
nav a:hover,nav a[aria-current=page]{color:${ink}}
nav a[aria-current=page]{box-shadow:inset 0 -1px 0 currentColor}
h1,h2,h3{font-weight:400}
h1{font-size:clamp(2.2rem,5vw,3.2rem);text-align:center;margin:52px 0 36px}
h1::after{content:"";display:block;width:48px;height:1px;background:${accent};margin:22px auto 0}
h2{font-size:1.75rem;margin-top:52px}
main.wrap{padding-top:44px;padding-bottom:60px;font-size:1.06rem}
.hero{max-width:1120px;margin:32px auto 0;height:clamp(240px,40vw,480px)}
.hero-text{align-items:center;justify-content:center;text-align:center;background:rgba(20,16,12,.3)}
.hero-text .wrap{padding-bottom:0}
.hero h1::after{background:#fff}
.hero p{margin:0 auto}
blockquote{border-left:none;background:none;text-align:center;font-style:italic;font-size:1.25rem;color:#5d574f}
.events li,.board div,.list-card,.tile{border-color:#e7e2da;border-radius:2px;background:#fff}
.tile.linked:hover{transform:none;box-shadow:0 8px 24px rgba(60,40,20,.08)}
.button{border-radius:2px;text-transform:uppercase;letter-spacing:.14em;font-size:.8rem;padding:13px 26px}
img{border-radius:2px}
.band-light{background:${tint(accent, 0.93)}}
.box{border-radius:2px;border-left-width:2px;background:#fff;box-shadow:inset 0 0 0 1px #e7e2da}
footer{border-top:1px solid #e7e2da;text-align:center;padding-top:28px}
footer .social{justify-content:center}
`;
  },
};

/** The designs whose dark text stands on the page's own ground, not on a card: a dark ground would hide it. */
const lightOnly = (template: SiteTemplate) => template !== 'dark' && !CARD_TEMPLATES.includes(template);

/** The contrast of white on a color (`#rrggbb`), as WCAG counts it. */
function whiteContrast(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}

/**
 * A website's own look over its design (`SiteLook`, taken from the old site by an import): ground, text and titles, the
 * bar on top, the footer, corners, buttons and the logo. With a drawn background the ground and footer are that one's.
 */
export function lookCss(look: SiteLook, template: SiteTemplate, heading: SiteFont | null, background = false): string {
  const css: string[] = [];
  const on = (color: string) => (isDarkColor(color) ? '#ffffff' : '#16181d');
  const darkGround = !!look.ground && isDarkColor(look.ground);
  const groundFits = darkGround ? !lightOnly(template) : template !== 'dark';
  if (look.ground && groundFits && !background) css.push(`body{background:${look.ground}}`);
  // The text stands on the design's cards too: a light one only where those are dark.
  const fits = (color: string | undefined) => !!color && isDarkColor(color) === (template !== 'dark');
  if (fits(look.ink)) css.push(`body{color:${look.ink}}`);
  if (fits(look.title)) css.push(`h1,h2,h3,h4{color:${look.title}}`);
  if (look.bar) {
    const ink = on(look.bar);
    css.push(`header{background:${look.bar};color:${ink};border-bottom-color:${isDarkColor(look.bar) ? look.bar : shade(look.bar, 0.1)}}`,
      'nav>ul>li>a,nav>ul>li>a:hover,nav>ul>li>a[aria-current=page]{color:inherit}');
  }
  if (look.foot && !background) {
    const dark = isDarkColor(look.foot);
    css.push(`footer{background:${look.foot};color:${dark ? 'rgba(255,255,255,.82)' : '#3b4350'};border-top-color:${dark ? 'transparent' : shade(look.foot, 0.1)};padding-top:32px}`, 'footer a{color:inherit}');
    if (dark) css.push(`.band-dark{background:${look.foot}}`);
  }
  if (look.weight) css.push(`h1,h2,h3,h4,.brand{font-weight:${look.weight === 'heavy' ? (heading ? heavyWeight(heading) : '800') : look.weight === 'bold' ? '700' : '400'}}`);
  if (look.caps !== undefined) css.push(`h1,h2{text-transform:${look.caps ? 'uppercase' : 'none'}}`);
  if (look.italic !== undefined) css.push(`h1,h2,h3,h4{font-style:${look.italic ? 'italic' : 'normal'}}`);
  if (look.tight) css.push('h1,h2,h3{letter-spacing:-.03em}h1{line-height:1.05}');
  if (look.radius !== undefined) css.push(`img,.tile,.events li,.board div,.list-card,.box,.gallery .pictures a{border-radius:${look.radius}px}`);
  if (look.button !== undefined) css.push(`.button{border-radius:${look.button}px}`);
  if (look.buttonCaps !== undefined) css.push(look.buttonCaps ? '.button{text-transform:uppercase;letter-spacing:.08em;font-size:.86rem}' : '.button{text-transform:none;letter-spacing:normal}');
  // Pictures in the text end within the window, in line with it; heavy titles stand as large as such sites show them.
  css.push('main figure{margin:24px 0}main figure img{max-height:min(80vh,720px);width:auto}.hero img{object-position:center 25%}');
  // A home page's opening band lies right under the bar.
  if (!background && !CARD_TEMPLATES.includes(template)) css.push('main.wrap:has(>h1.sr+.band){padding-top:0}main>h1.sr+.band{margin-top:0}');
  if (look.weight === 'heavy') css.push('h1,.band.picture h2{font-size:clamp(2.1rem,5vw,3.6rem)}');
  if (look.logo) css.push('.brand img{height:54px;max-width:260px;object-fit:contain;border-radius:0;background:none}');
  if (look.logo && look.logoOnly) css.push('.brand span{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}');
  return css.length ? `${css.join('\n')}\n` : '';
}

/**
 * The site's stylesheet: the design, in the organization's colors (its header color, else the product's), its
 * typefaces (its own choice, else the organization's for the text, else the design's: `siteFonts`), the website's own look
 * over it (`lookCss`), then its own CSS.
 */
export function siteCss(brandingRaw: unknown, template: SiteTemplate = 'classic', customCss = '', fonts: { text: SiteFont | null; heading: SiteFont | null } = { text: null, heading: null },
  background: { kind: SiteBackground; picture: string | null } | null = null, look: SiteLook | null = null): string {
  const b = parseBranding(brandingRaw);
  const accent = look?.accent ?? b.headerColor ?? '#1a7f6e';
  // On an old site's own accent white as long as it is readable, as such sites have it (a bright red).
  const onAccent = isDarkColor(accent) || (look?.accent && whiteContrast(accent) >= 3.5) ? '#ffffff' : '#111111';
  const own = customCss.trim() ? `\n/* The organization's own CSS */\n${customCss}\n` : '';
  // The site's own typefaces, else the organization's (Organization settings), else the design's.
  const used = siteFonts(template, fonts.text, fonts.heading, orgSiteFont(b.font));
  // With a background the page is a card in every design, so a band spans the card.
  return baseCss(accent, onAccent) + (DESIGNS[template] ?? DESIGNS.classic)(accent, onAccent, b.backgroundColor ?? null)
    + (background ? backgroundCss(template, background, accent) : '')
    + (CARD_TEMPLATES.includes(template) || background ? CARD_BANDS_CSS : '') + fontsCss(used.text, used.heading, look)
    + (look ? lookCss(look, template, used.heading ?? used.text, !!background) : '') + own;
}

/**
 * A site's background (`siteBackgroundStyle`): behind the page, which stands on a card (the card designs' own; the
 * others get one) with the footer on a sheet of its own (but in `sporty`, whose footer has its own ground), so the
 * text stays on a calm ground; in the dark design the card is dark.
 */
export function backgroundCss(template: SiteTemplate, background: { kind: SiteBackground; picture: string | null }, accent: string): string {
  const dark = template === 'dark';
  const style = siteBackgroundStyle(background.kind, accent, { dark, picture: background.picture });
  let css = siteBackgroundRules(style);
  if (!CARD_TEMPLATES.includes(template)) {
    css += `main.wrap{background:${dark ? '#171b21' : '#fff'};margin-top:24px;margin-bottom:24px;padding-top:24px;padding-bottom:24px;border-radius:12px;box-shadow:0 2px 16px rgba(0,0,0,.1)}\n`;
  }
  if (template !== 'sporty') {
    css += `footer .wrap{background:${dark ? 'rgba(23,27,33,.94)' : 'rgba(255,255,255,.94)'};border-radius:12px;padding-top:12px;padding-bottom:12px;margin-bottom:24px}\n`;
  }
  return css;
}
