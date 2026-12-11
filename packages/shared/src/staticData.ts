/**
 * Static data (Admin settings -> static data): a list maps keys either to labels (`{"travel": "Travel"}`) or to
 * properties (`{"sick": {"approval": false}}`, labels then in the list's translations).
 * Which properties a list's values carry is itself static data: the list static_data/properties (core changeset 101)
 * maps "<entity>.<list>.<property>" to its description (type: checkbox, radio = one value of the list, select = a
 * choice from another list, text; the list a choice is from, a pattern, a checkbox's default, the order), its labels are that list's translations. It describes its own fields as well, so one editor
 * edits every list, the description included. The core's and the plugins' properties come from migrations (global
 * rows); an organization adds its own in its copy, and the global ones always win.
 * Keep it erasable TypeScript (Node tests import it).
 */

/** A static data row as the API returns it. */
export interface StaticDataRowLike {
  organization_id?: string | null;
  entity: string;
  enum_name: string;
  values: Record<string, unknown>;
  translation?: Record<string, Record<string, string>> | null;
  /** What the list is for, per language (core changeset 112). */
  description?: Record<string, string> | null;
  /** Its edit dialog's width in pixels, null = the dialog's own (core changeset 156). */
  dialog_width?: number | null;
}

/** The languages a list's description is written in, and how long it may be. */
export const DESCRIPTION_LOCALES = ['de', 'fr', 'it', 'en'] as const;
export const DESCRIPTION_MAX = 500;

/**
 * A list's description as the API stores it: a text per language (de, fr, it, en), trimmed, empty ones dropped;
 * null when it is not such an object or a text is too long.
 */
export function cleanDescription(value: unknown): Record<string, string> | null {
  if (value === null || value === undefined) return {};
  if (!isObject(value)) return null;
  const out: Record<string, string> = {};
  for (const [locale, text] of Object.entries(value)) {
    if (!(DESCRIPTION_LOCALES as readonly string[]).includes(locale) || typeof text !== 'string') return null;
    const t = text.trim();
    if (t.length > DESCRIPTION_MAX) return null;
    if (t) out[locale] = t;
  }
  return out;
}

/**
 * What a list is for in `locale`: its own description, else the one of the list for all organizations it copies
 * (`fallback`), each in `locale`, else in English, else German; '' when there is none.
 */
export function listDescription(row: Pick<StaticDataRowLike, 'description'> | null | undefined, locale: string, fallback?: Pick<StaticDataRowLike, 'description'> | null): string {
  for (const r of [row, fallback]) {
    const d = r?.description;
    if (!d) continue;
    const text = d[locale] || d.en || d.de;
    if (text) return text;
  }
  return '';
}

/** The list that describes the properties of every list. */
export const PROPERTIES_LIST = { entity: 'static_data', enumName: 'properties' } as const;

/** `radio`: at most one value of the list has it (e.g. the default language), stored as `true` on that value only. */
export type StaticAttributeType = 'checkbox' | 'radio' | 'select' | 'text';

/** A property of each value of a list, ready to show: its label in the language, a choice's options with theirs. */
export interface StaticAttribute {
  key: string;
  type: StaticAttributeType;
  label: string;
  /** A checkbox's value when the property is not stored. */
  default?: boolean;
  /** A select's choices (the keys of the list it names, with their labels). */
  options?: { value: string; label: string }[];
  /** A text's allowed value (whole value, without ^ $). */
  pattern?: string;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** A list as an organization sees it: its own copy, else the global row. */
export function effectiveRow<T extends StaticDataRowLike>(rows: readonly T[], entity: string, enumName: string): T | undefined {
  const matching = rows.filter((r) => r.entity === entity.trim() && r.enum_name === enumName.trim());
  return matching.find((r) => r.organization_id) ?? matching.find((r) => !r.organization_id);
}

/**
 * The property descriptions an organization sees: the organization's own (its copy of the list) and, over them,
 * the global ones, which an organization can add to but never change.
 */
export function propertyDescriptions(rows: readonly StaticDataRowLike[]): StaticDataRowLike | undefined {
  const matching = rows.filter((r) => r.entity === PROPERTIES_LIST.entity && r.enum_name === PROPERTIES_LIST.enumName);
  const global = matching.find((r) => !r.organization_id);
  const own = matching.find((r) => r.organization_id);
  if (!global && !own) return undefined;
  const translation: Record<string, Record<string, string>> = {};
  for (const r of [global, own]) {
    for (const [locale, labels] of Object.entries(r?.translation ?? {})) translation[locale] = { ...translation[locale], ...labels };
  }
  return { ...PROPERTIES_LIST, enum_name: PROPERTIES_LIST.enumName, values: { ...(own?.values ?? {}), ...(global?.values ?? {}) }, translation };
}

/**
 * The properties of a list's values, in their order, labelled in `locale`; null when nothing describes the list
 * (its values are labels). `rows` are the static data rows the organization sees (its own and the global ones).
 */
export function propertiesOf(rows: readonly StaticDataRowLike[], entity: string, enumName: string, locale: string): StaticAttribute[] | null {
  const descriptions = propertyDescriptions(rows);
  if (!descriptions) return null;
  const prefix = `${entity.trim()}.${enumName.trim()}.`;
  const out: (StaticAttribute & { sort: number })[] = [];
  for (const [id, raw] of Object.entries(descriptions.values)) {
    if (!id.startsWith(prefix) || !isObject(raw)) continue;
    const key = id.slice(prefix.length);
    const type = raw.type;
    if (!key || key.includes('.') || (type !== 'checkbox' && type !== 'radio' && type !== 'select' && type !== 'text')) continue;
    const attribute: StaticAttribute & { sort: number } = {
      key, type, label: staticValueLabel(descriptions, locale, id), sort: Number(raw.sort) || 999,
    };
    if (type === 'checkbox') attribute.default = raw.default === true;
    if (type === 'text' && typeof raw.pattern === 'string' && raw.pattern) attribute.pattern = raw.pattern;
    if (type === 'select') {
      const [listEntity, listName] = typeof raw.list === 'string' ? raw.list.split('.') : [];
      const list = listEntity && listName ? effectiveRow(rows, listEntity, listName) : undefined;
      attribute.options = Object.keys(list?.values ?? {}).map((value) => ({ value, label: staticValueLabel(list, locale, value) }));
    }
    out.push(attribute);
  }
  if (out.length === 0) return null;
  return out.sort((a, b) => a.sort - b.sort || a.key.localeCompare(b.key)).map(({ sort: _sort, ...a }) => a);
}

/**
 * A list's keys in their order: by the values' position (`{"sort": 1}` or `"1"`, the property "sort" a list gets in
 * static_data/properties), those without one after them, then by label in `locale`.
 */
export function orderedKeys(row: { values?: Record<string, unknown> | null; translation?: Record<string, Record<string, string>> | null } | null | undefined, locale: string): string[] {
  const values = row?.values ?? {};
  const position = (key: string) => {
    const v = values[key];
    const n = isObject(v) && v.sort !== '' && v.sort !== null ? Number(v.sort) : NaN;
    return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY;
  };
  return Object.keys(values)
    .map((key) => ({ key, position: position(key), label: staticValueLabel(row, locale, key) }))
    .sort((a, b) => (a.position === b.position ? 0 : a.position < b.position ? -1 : 1) || a.label.localeCompare(b.label, locale))
    .map((k) => k.key);
}

/** The narrowest and widest edit dialog a list may have, in pixels (the database checks the same). */
export const DIALOG_WIDTH_MIN = 320;
export const DIALOG_WIDTH_MAX = 1600;

/**
 * A list's edit dialog width (static_data.dialog_width, Admin settings -> static data) as the API stores it: whole
 * pixels from DIALOG_WIDTH_MIN to DIALOG_WIDTH_MAX (a number or digits as text); null when empty (the dialog keeps its
 * own width), undefined when invalid.
 */
export function cleanDialogWidth(value: unknown): number | null | undefined {
  if (value === null || value === undefined || (typeof value === 'string' && !value.trim())) return null;
  const width = typeof value === 'number' ? value : typeof value === 'string' && /^\s*\d+\s*$/.test(value) ? Number(value) : NaN;
  return Number.isInteger(width) && width >= DIALOG_WIDTH_MIN && width <= DIALOG_WIDTH_MAX ? width : undefined;
}

/**
 * A value's properties with one of them set (removed when it is a checkbox's default, an unset radio or empty).
 * A radio is set on one value and cleared on the others by the caller.
 */
export function withAttribute(attrs: Record<string, unknown> | null | undefined, attribute: StaticAttribute, value: unknown): Record<string, unknown> {
  const { [attribute.key]: _old, ...rest } = attrs ?? {};
  if (attribute.type === 'radio') return value === true ? { ...rest, [attribute.key]: true } : rest;
  if (attribute.type === 'checkbox') return value === (attribute.default ?? false) ? rest : { ...rest, [attribute.key]: value === true };
  const text = typeof value === 'string' ? value.trim() : '';
  return text ? { ...rest, [attribute.key]: text } : rest;
}

/** A property's current value as the editor shows it (a checkbox's default when unset). */
export function attributeValue(attrs: Record<string, unknown> | null | undefined, attribute: StaticAttribute): boolean | string {
  const v = attrs?.[attribute.key];
  if (attribute.type === 'radio') return v === true;
  if (attribute.type === 'checkbox') return typeof v === 'boolean' ? v : attribute.default ?? false;
  return typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';
}

/** Whether a text property's value is allowed (empty is: it is then not stored). A broken pattern allows anything. */
export function attributeTextValid(attribute: StaticAttribute, value: string): boolean {
  if (attribute.type !== 'text' || !value.trim() || !attribute.pattern) return true;
  try {
    return new RegExp(`^(?:${attribute.pattern})$`).test(value.trim());
  } catch {
    return true;
  }
}

/**
 * The label of a key: the translation in `locale`, else the value when it is a label, else the English translation,
 * else the key. Property values (objects) are never a label.
 */
export function staticValueLabel(
  row: { values?: Record<string, unknown> | null; translation?: Record<string, Record<string, string>> | null } | null | undefined,
  locale: string,
  key: string,
): string {
  const value = row?.values?.[key];
  return row?.translation?.[locale]?.[key] ?? (typeof value === 'string' && value ? value : undefined) ?? row?.translation?.en?.[key] ?? key;
}

/**
 * The translations after a list of labels got properties: each label that has no English translation becomes it, so
 * no label is lost when the values turn into property objects.
 */
export function keepLabels(values: Record<string, unknown>, translation: Record<string, Record<string, string>>): Record<string, Record<string, string>> {
  const en = { ...(translation.en ?? {}) };
  for (const [key, value] of Object.entries(values)) if (typeof value === 'string' && value.trim() && !en[key]) en[key] = value;
  return Object.keys(en).length ? { ...translation, en } : translation;
}

/** A value's properties (an empty object for a label value or nothing). */
export function staticAttributes(row: { values?: Record<string, unknown> | null } | null | undefined, key: string): Record<string, unknown> {
  const value = row?.values?.[key];
  return isObject(value) ? value : {};
}

/**
 * The functions a person holds (static data `users`/`job_functions`), offered next to the assignment's free text
 * «Funktion» (EmploymentPanel): one may hold several, written into the text separated by commas.
 */
export const JOB_FUNCTIONS_LIST = { entity: 'users', enumName: 'job_functions' } as const;

type FunctionLabels = Record<'en' | 'de' | 'fr' | 'it', string>;

/** A club's functions (its board and coaches), the list a club starts with while it has no own copy. */
export const CLUB_JOB_FUNCTIONS: Record<string, FunctionLabels> = {
  board: { en: 'Board member', de: 'Vorstand', fr: 'Comité', it: 'Comitato' },
  treasurer: { en: 'Treasurer', de: 'Kassier', fr: 'Caissier', it: 'Cassiere' },
  president: { en: 'President', de: 'Präsident', fr: 'Président', it: 'Presidente' },
  secretary: { en: 'Secretary', de: 'Aktuar', fr: 'Secrétaire', it: 'Attuario' },
  auditor: { en: 'Auditor', de: 'Revisor', fr: 'Vérificateur des comptes', it: 'Revisore' },
  coach: { en: 'Coach', de: 'Trainer', fr: 'Entraîneur', it: 'Allenatore' },
  assessor: { en: 'Committee member', de: 'Beisitzer', fr: 'Membre adjoint', it: 'Membro aggiunto' },
};

/**
 * A company's functions, the list a company starts with while it has no own copy: the levels of a small or
 * medium-sized company and the tasks one takes on beside one's job (first aid, safety, data protection), which make
 * a person's function a combination.
 */
export const COMPANY_JOB_FUNCTIONS: Record<string, FunctionLabels> = {
  ceo: { en: 'Managing director', de: 'Geschäftsführer', fr: 'Directeur général', it: 'Direttore generale' },
  management: { en: 'Member of the management', de: 'Geschäftsleitung', fr: 'Membre de la direction', it: 'Membro della direzione' },
  head: { en: 'Head of department', de: 'Abteilungsleiter', fr: 'Chef de département', it: 'Capo reparto' },
  teamLead: { en: 'Team lead', de: 'Teamleiter', fr: 'Chef d’équipe', it: 'Capo team' },
  projectManager: { en: 'Project manager', de: 'Projektleiter', fr: 'Chef de projet', it: 'Capoprogetto' },
  specialist: { en: 'Specialist', de: 'Fachspezialist', fr: 'Spécialiste', it: 'Specialista' },
  clerk: { en: 'Administrative clerk', de: 'Sachbearbeiter', fr: 'Collaborateur administratif', it: 'Impiegato amministrativo' },
  sales: { en: 'Sales representative', de: 'Verkaufsberater', fr: 'Conseiller de vente', it: 'Consulente di vendita' },
  finance: { en: 'Head of finance', de: 'Leiter Finanzen', fr: 'Responsable des finances', it: 'Responsabile finanze' },
  hr: { en: 'HR manager', de: 'Personalverantwortlicher', fr: 'Responsable RH', it: 'Responsabile del personale' },
  apprentice: { en: 'Apprentice', de: 'Lernender', fr: 'Apprenti', it: 'Apprendista' },
  intern: { en: 'Intern', de: 'Praktikant', fr: 'Stagiaire', it: 'Stagista' },
  firstAid: { en: 'First aider', de: 'Ersthelfer', fr: 'Secouriste', it: 'Soccorritore' },
  safety: { en: 'Safety officer', de: 'Sicherheitsbeauftragter', fr: 'Chargé de sécurité', it: 'Incaricato della sicurezza' },
  privacy: { en: 'Data protection advisor', de: 'Datenschutzberater', fr: 'Conseiller à la protection des données', it: 'Consulente per la protezione dei dati' },
};

/** The functions a kind of organization starts with (`organizations.type`): a club's, else a company's. */
export function jobFunctionsOf(kind: string | null | undefined): Record<string, FunctionLabels> {
  return kind === 'club' ? CLUB_JOB_FUNCTIONS : COMPANY_JOB_FUNCTIONS;
}

/** The parts of a function text: split at commas, trimmed, empty ones dropped. */
export function functionParts(text: string | null | undefined): string[] {
  return (text ?? '').split(',').map((s) => s.trim()).filter(Boolean);
}

/**
 * The function text after picking from the list: the parts not in the list stay first as written, then the chosen
 * labels in the list's order; a part matches a label case aside.
 */
export function withFunctions(text: string | null | undefined, listed: readonly string[], chosen: ReadonlySet<string>): string {
  const lower = new Set(listed.map((l) => l.toLowerCase()));
  const own = functionParts(text).filter((p) => !lower.has(p.toLowerCase()));
  const picked = listed.filter((l) => chosen.has(l));
  return [...own, ...picked].join(', ');
}
