import { sql } from 'drizzle-orm';
import { escapeHtml, renderMarkdown, safeHref, unescapeHtml } from '@apensum/shared/markdown';
import { MAX_WEBSITE_ENTRIES, MAX_WEBSITE_LISTS, entryNumber, type ListField, type ListFunctions } from '@apensum/shared/lists';
import type { Db } from './db.service';
import { sqlNow } from './clock';

/**
 * The block `[[lists]]` (module `lists`, docs/dev/FEATURES.md "Lists"): the organization's shared lists marked for the
 * website (`functions.website`), each with its entries by category; the title and category always, otherwise only the
 * parts the list names (`websiteShows`). Never who added an entry, who keeps it, its interests or anything of a private
 * list; expired and checked-off entries stay out.
 */

const WORDS: Record<string, Record<string, string>> = {
  de: { title: 'Bezeichnung', number: 'Nr.', status: 'Status', quantity: 'Anzahl', place: 'Standort', other: 'Weiteres', yes: 'ja', no: 'nein' },
  fr: { title: 'Désignation', number: 'N°', status: 'Statut', quantity: 'Quantité', place: 'Emplacement', other: 'Autres', yes: 'oui', no: 'non' },
  it: { title: 'Denominazione', number: 'N.', status: 'Stato', quantity: 'Quantità', place: 'Ubicazione', other: 'Altro', yes: 'sì', no: 'no' },
  en: { title: 'Item', number: 'No.', status: 'Status', quantity: 'Quantity', place: 'Place', other: 'Other', yes: 'yes', no: 'no' },
};

interface SiteList { id: string; name: string; description: string; fields: ListField[]; categories: string[]; functions: ListFunctions }
interface SiteEntry {
  list_id: string; id: string; title: string; body: string; category: string | null; values: Record<string, unknown> | null;
  status: string | null; number: number | null; stock: { quantity?: number; place?: string } | null; photo: string | null;
}

const localeOf = (lang: string) => ({ de: 'de-CH', fr: 'fr-CH', it: 'it-CH' }[lang] ?? 'en-GB');

/** A field's value as the visitor reads it ('' for none). */
function valueHtml(field: ListField, value: unknown, lang: string): string {
  if (value === undefined || value === null || value === '') return '';
  const w = WORDS[lang] ?? WORDS.en;
  switch (field.type) {
    case 'number':
      return typeof value === 'number' ? escapeHtml(new Intl.NumberFormat(localeOf(lang), { maximumFractionDigits: 2 }).format(value)) : '';
    case 'date':
      return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
        ? escapeHtml(new Intl.DateTimeFormat(localeOf(lang), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${value}T12:00:00Z`)))
        : '';
    case 'checkbox':
      return value === true ? escapeHtml(w.yes) : escapeHtml(w.no);
    case 'link':
      return typeof value === 'string' && safeHref(value) ? `<a href="${escapeHtml(value)}" rel="noopener nofollow">${escapeHtml(value.replace(/^https?:\/\//, ''))}</a>` : '';
    default:
      return escapeHtml(String(value)).replace(/\n/g, '<br>');
  }
}

/** An entry's text (Markdown, escaped): safe links only, no pictures (an entry's photos are its own). */
const bodyHtml = (markdown: string) => renderMarkdown(markdown, {
  image: (_src, alt) => alt,
  link: (href, label) => (safeHref(unescapeHtml(href)) ? `<a href="${href}" rel="noopener nofollow">${label}</a>` : label),
});

/** The quantity as the visitor reads it. */
const quantityText = (q: number | undefined, lang: string) => (typeof q === 'number' ? new Intl.NumberFormat(localeOf(lang), { maximumFractionDigits: 3 }).format(q) : '');

/** The lists on the website as HTML ('' when none). */
export async function listsBlockHtml(db: Db, orgId: string, lang: string, base: string): Promise<string> {
  const lists = (await db.execute(sql`
    SELECT id, name, description, fields, categories, functions FROM lists
    WHERE organization_id = ${orgId}::uuid AND owner_user_id IS NULL AND (functions ->> 'website') = 'true'
    ORDER BY lower(name) LIMIT ${MAX_WEBSITE_LISTS}`)).rows as unknown as SiteList[];
  if (!lists.length) return '';
  const entries = (await db.execute(sql`
    SELECT * FROM (
      SELECT e.list_id, e.id, e.title, e.body, e.category, e."values", e.status, e.number, e.stock,
             (SELECT d.id FROM documents d WHERE d.organization_id = e.organization_id AND d.source_table = 'list_entries' AND d.source_table_id = e.id
               ORDER BY d.id LIMIT 1) AS photo,
             row_number() OVER (PARTITION BY e.list_id ORDER BY e.number NULLS LAST, lower(e.title)) AS n
      FROM list_entries e
      WHERE e.organization_id = ${orgId}::uuid AND e.list_id = ANY(${`{${lists.map((l) => l.id).join(',')}}`}::uuid[])
        AND NOT e.done AND (e.expires_at IS NULL OR e.expires_at > ${sqlNow()})) x
    WHERE n <= ${MAX_WEBSITE_ENTRIES} ORDER BY n`)).rows as unknown as SiteEntry[];
  const w = WORDS[lang] ?? WORDS.en;
  const out: string[] = [];
  for (const list of lists) {
    const shows = new Set(list.functions?.websiteShows ?? []);
    const mine = entries.filter((e) => e.list_id === list.id);
    const fields = list.fields.filter((f) => shows.has(`field:${f.key}`));
    const cards = shows.has('photo') || shows.has('text');
    const cols: { head: string; cell: (e: SiteEntry) => string; num?: boolean }[] = [
      ...(shows.has('number') && list.functions?.numbering ? [{ head: w.number, cell: (e: SiteEntry) => escapeHtml(entryNumber(list.functions, e.number)) }] : []),
      ...(cards ? [] : [{ head: w.title, cell: (e: SiteEntry) => escapeHtml(e.title) }]),
      ...(shows.has('status') && list.functions?.statuses?.length ? [{ head: w.status, cell: (e: SiteEntry) => escapeHtml(e.status ?? '') }] : []),
      ...(shows.has('quantity') && list.functions?.stock ? [{ head: w.quantity, cell: (e: SiteEntry) => escapeHtml(quantityText(e.stock?.quantity, lang)), num: true }] : []),
      ...(shows.has('place') && list.functions?.stock ? [{ head: w.place, cell: (e: SiteEntry) => escapeHtml(e.stock?.place ?? '') }] : []),
      ...fields.map((f) => ({ head: f.label, cell: (e: SiteEntry) => valueHtml(f, e.values?.[f.key], lang), num: f.type === 'number' })),
    ];
    // By category in the list's order, entries without one (or with one taken away) last.
    const groups = [...list.categories, null].map((c) => ({
      name: c, entries: mine.filter((e) => (c === null ? !e.category || !list.categories.includes(e.category) : e.category === c)),
    })).filter((g) => g.entries.length);
    const headed = groups.length > 1 || (groups.length === 1 && groups[0].name !== null);
    let parts: string;
    if (cards) {
      parts = groups.map((g) => `${headed ? `<h3>${escapeHtml(g.name ?? w.other)}</h3>` : ''}<div class="list-cards">${g.entries.map((e) => {
        const facts = cols.map((c) => ({ head: c.head, value: c.cell(e) })).filter((f) => f.value);
        return `<article class="list-card">${shows.has('photo') && e.photo ? `<img src="${escapeHtml(`${base}/images/${e.photo}`)}" alt="" loading="lazy" decoding="async">` : ''}`
          + `<div class="list-card-body"><h4>${escapeHtml(e.title)}</h4>`
          + `${facts.length ? `<dl>${facts.map((f) => `<dt>${escapeHtml(f.head)}</dt><dd>${f.value}</dd>`).join('')}</dl>` : ''}`
          + `${shows.has('text') && e.body ? `<div class="text">${bodyHtml(e.body)}</div>` : ''}</div></article>`;
      }).join('')}</div>`).join('');
    } else {
      // One table, so the columns line up; each category a heading row.
      const th = (c: (typeof cols)[number]) => `<th${c.num ? ' class="num"' : ''}>${escapeHtml(c.head)}</th>`;
      parts = `<div class="list-table"><table><thead><tr>${cols.map(th).join('')}</tr></thead>${groups.map((g) => `<tbody>`
        + `${headed ? `<tr class="group"><th colspan="${cols.length}" scope="colgroup">${escapeHtml(g.name ?? w.other)}</th></tr>` : ''}`
        + `${g.entries.map((e) => `<tr>${cols.map((c) => `<td${c.num ? ' class="num"' : ''}>${c.cell(e)}</td>`).join('')}</tr>`).join('')}</tbody>`).join('')}</table></div>`;
    }
    out.push(`<section class="site-list"><h2>${escapeHtml(list.name)}</h2>${list.description ? `<p class="muted">${escapeHtml(list.description)}</p>` : ''}${parts}</section>`);
  }
  return `<div class="lists">${out.join('')}</div>`;
}

/** Whether a picture is shown by `[[lists]]`: an entry's first photo, of a shared list on the website showing photos, the entry neither expired nor checked off. */
export async function isWebsiteListPhoto(db: Db, orgId: string, documentId: string): Promise<boolean> {
  return (await db.execute(sql`
    SELECT 1 FROM documents d JOIN list_entries e ON e.id = d.source_table_id JOIN lists l ON l.id = e.list_id
    WHERE d.id = ${documentId}::uuid AND d.organization_id = ${orgId}::uuid AND d.source_table = 'list_entries'
      AND l.organization_id = ${orgId}::uuid AND l.owner_user_id IS NULL AND (l.functions ->> 'website') = 'true'
      AND (l.functions -> 'websiteShows') ? 'photo' AND NOT e.done AND (e.expires_at IS NULL OR e.expires_at > ${sqlNow()})
      AND d.id = (SELECT d2.id FROM documents d2 WHERE d2.organization_id = d.organization_id AND d2.source_table = 'list_entries'
                  AND d2.source_table_id = e.id ORDER BY d2.id LIMIT 1)`)).rows.length > 0;
}
