/**
 * The ledger's contract (docs/PLUGINS.md "Ledger"): what a module that keeps an organization's double-entry books (the
 * ledger provider, apps/api/src/ledger.service.ts) and the modules that book into it share. Accounts of five types;
 * an entry's lines each debit or credit one account, and its debits equal its credits. An entry made by something of
 * a module names it as its cause (`cause`, e.g. `club.payment`, on the row `causeTable`/`causeId`); one about a person
 * names them as its party. Pure, so the API, the web and the tests share it. Keep it erasable TypeScript.
 */
import { cents } from './money.ts';
import { euVatId } from './vat.ts';

export type AccountType = 'asset' | 'liability' | 'equity' | 'income' | 'expense';
export const ACCOUNT_TYPES: readonly AccountType[] = ['asset', 'liability', 'equity', 'income', 'expense'];

/**
 * What an account is to the modules, at most one account of the organization each for `opening` and `fees`: the
 * money accounts (`bank`, the `cash` box), the equity opening balances are booked against (`opening`), the income
 * members' fees go to (`fees`), the receivables (`debtors`), the payables (`creditors`), the income from reminders'
 * fees (`reminders`).
 */
export type LedgerRole = 'bank' | 'cash' | 'fees' | 'opening' | 'debtors' | 'creditors' | 'reminders';
export const LEDGER_ROLES: readonly LedgerRole[] = ['bank', 'cash', 'fees', 'opening', 'debtors', 'creditors', 'reminders'];

/** The languages a chart template names its accounts in. */
export type LedgerLanguage = 'de' | 'fr' | 'it' | 'en';

/**
 * What an income account's credits are to VAT, for an organization that reports VAT (optional, `VatSettings`): its
 * first or second flat rate (`rate1`, `rate2`), exempt (`exempt`, part of the turnover, deducted), or no consideration
 * at all (`subsidy`, `donation`: shown apart, never taxed). Null: not marked.
 */
export type VatClass = 'rate1' | 'rate2' | 'exempt' | 'subsidy' | 'donation';
export const VAT_CLASSES: readonly VatClass[] = ['rate1', 'rate2', 'exempt', 'subsidy', 'donation'];

/**
 * A line's VAT under the effective method (`VatSettings.method`; the organization's country's form): output tax at a
 * rate's kind (`out-standard`, `out-reduced`, `out-accommodation`; Austria's 13 % `out-reduced2` and 4.9 %
 * `out-superReduced`), a sale without tax (`out-exempt`: exempt,
 * `out-export`: exports and services abroad; in the EU `out-eu`: a supply of goods to a business in another member
 * state, `out-eu-service`: a service to one, its tax owed by the recipient; `out-abroad`: another one taxed abroad, not at home;
 * `out-rc`: a sale at home whose tax the recipient owes; `out-triangular`: the middle business's supply in a triangular deal in the EU), input tax on material and services
 * (`in-*`) or on investments and other operating costs (`inv-*`), each at a kind's rate; and the tax the organization
 * owes as the recipient and deducts again at once (entered net): on a service from abroad or another case of reverse
 * charge (`rc-*`, Switzerland's acquisition tax, in Germany § 13b Abs. 1 UStG: a service of a business in another member state; `rcother-*` Germany's
 * other cases of § 13b, a business outside the EU or Bauleistungen; `rc-construction` Austria's Bauleistungen) and on goods acquired from another member state
 * (`acq-*`, the innergemeinschaftlicher Erwerb). Switzerland's acquisition tax is deducted as input tax on material and
 * services (`rc-*`), on investments and other operating costs (`rcinv-*`), or not at all (`rcnone-*`: a cost).
 */
export type VatCode =
  | 'out-standard' | 'out-reduced' | 'out-accommodation' | 'out-exempt' | 'out-export' | 'out-eu' | 'out-eu-service'
  | 'in-standard' | 'in-reduced' | 'in-accommodation' | 'inv-standard' | 'inv-reduced' | 'inv-accommodation'
  | 'rc-standard' | 'rc-reduced' | 'acq-standard' | 'acq-reduced'
  | 'out-reduced2' | 'out-superReduced' | 'out-rc' | 'in-reduced2' | 'in-superReduced' | 'inv-reduced2' | 'inv-superReduced'
  | 'rc-reduced2' | 'rc-construction' | 'acq-reduced2' | 'acq-superReduced' | 'out-abroad'
  | 'rcinv-standard' | 'rcinv-reduced' | 'rcnone-standard' | 'rcnone-reduced' | 'rcother-standard' | 'rcother-reduced'
  | 'out-triangular';
export const VAT_CODES: readonly VatCode[] = [
  'out-standard', 'out-reduced', 'out-accommodation', 'out-exempt', 'out-export', 'out-eu', 'out-eu-service',
  'in-standard', 'in-reduced', 'in-accommodation', 'inv-standard', 'inv-reduced', 'inv-accommodation',
  'rc-standard', 'rc-reduced', 'acq-standard', 'acq-reduced',
  'out-reduced2', 'out-superReduced', 'out-rc', 'in-reduced2', 'in-superReduced', 'inv-reduced2', 'inv-superReduced',
  'rc-reduced2', 'rc-construction', 'acq-reduced2', 'acq-superReduced', 'out-abroad',
  'rcinv-standard', 'rcinv-reduced', 'rcnone-standard', 'rcnone-reduced', 'rcother-standard', 'rcother-reduced',
  'out-triangular',
];

/** The codes of a sale to a business in another member state, whose line names the customer's VAT number (the recapitulative statement). */
export const EU_SALE_CODES: ReadonlySet<VatCode> = new Set<VatCode>(['out-eu', 'out-eu-service', 'out-triangular']);

/**
 * The VAT of a line booked net: its code, the rate in percent on the entry's day, the tax (on its own line, `vatTax`);
 * `partner`: the customer's VAT number on a sale to another member state (`EU_SALE_CODES`).
 */
export interface LineVat { code: VatCode; rate: number; amount: number; partner?: string }

/**
 * An account. `donations`: an income account whose entries name a donor (their party); `openingOn`: the day a money
 * account is kept from; `vat`: what its credits are to VAT at flat rates (income only); `vatCode`: the code its lines
 * get under the effective method unless one is chosen.
 */
export interface LedgerAccount {
  id: string; number: string | null; name: string; type: AccountType; role: LedgerRole | null; donations: boolean; openingOn: string | null; sort: number; active: boolean;
  vat: VatClass | null; vatCode?: VatCode | null;
}
export interface LedgerGroup { id: string; number: string; name: string }

/**
 * A line: a debit or a credit on an account; on an income or expense account it may name a cost centre. When
 * `costCentreId` is left out (undefined) on a line written anew, the line keeps the one it had (`keepCostCentres`).
 * Under the effective method a line booked net names its VAT (`vat`), and the tax of the entry's lines lies on lines
 * of their own (`vatTax`: on the output or input tax account, made by the books).
 */
export interface LedgerLine { accountId: string; debit: number; credit: number; costCentreId?: string | null; vat?: LineVat | null; vatTax?: boolean }

/** A cost centre: the organization's own split of its income and expenses besides the accounts. */
export interface CostCentre { id: string; number: string | null; name: string; active: boolean }

/** What made an automatic entry: a module's kind (`club.payment`) and the row it is about (`club.payments`, its id). */
export interface LedgerCause { kind: string; table: string; id: string }

/**
 * Who an entry is about (a donor): a module's person (`table`, `id`), else a name and address; all empty for nobody.
 */
export interface LedgerParty { table: string | null; id: string | null; name: string | null; address: string | null }

export const NO_PARTY: LedgerParty = { table: null, id: null, name: null, address: null };

/** An entry with its lines (debits first). `openingFor`: the account whose opening balance it is. */
export interface LedgerEntry {
  id: string; number: number | null; bookedOn: string; text: string; documentId: string | null; cause: LedgerCause | null;
  openingFor: string | null; party: LedgerParty; importRef: string | null; lines: LedgerLine[];
}

/** A line with its entry's day; `opening` for an account's opening balance. */
export interface DatedLine extends LedgerLine { entryId: string; bookedOn: string; opening: boolean }

export interface ChartGroup { number: string; names: Record<LedgerLanguage, string> }
/** A template's account; `vat` the VAT class proposed for it when VAT is switched on, `vatCode` the code under the effective method. */
export interface ChartAccount { number: string; type: AccountType; role?: LedgerRole; donations?: boolean; vat?: VatClass; vatCode?: VatCode; names: Record<LedgerLanguage, string> }
/** A chart of accounts as a template: groups by number and accounts, named in the four languages. */
export interface Chart { groups: ChartGroup[]; accounts: ChartAccount[] }

export { cents };

/** Whether a line on an account of this type may name a cost centre: income and expenses only. */
export const takesCostCentre = (type: AccountType) => type === 'income' || type === 'expense';

/** Whether lines make an entry: two at least, each a debit or a credit above zero, and the debits equal the credits. */
export function balanced(lines: readonly LedgerLine[]): boolean {
  if (lines.length < 2) return false;
  if (lines.some((l) => l.debit < 0 || l.credit < 0 || (l.debit > 0) === (l.credit > 0))) return false;
  return cents(lines.reduce((s, l) => s + l.debit - l.credit, 0)) === 0;
}

/**
 * The cost centres of lines written anew that leave theirs out (`costCentreId` undefined: an entry changed in a view
 * that shows none, an automatic entry booked again): the one its account had on the entry, else the one the entry's
 * lines on the same side shared, when the account takes one; none otherwise. Lines that name one (or null) keep that.
 */
export function keepCostCentres(lines: readonly LedgerLine[], old: readonly LedgerLine[], typeOf: (accountId: string) => AccountType | undefined): LedgerLine[] {
  return lines.map((l) => {
    if (l.costCentreId !== undefined) return l;
    const type = typeOf(l.accountId);
    if (!type || !takesCostCentre(type)) return { ...l, costCentreId: null };
    const debit = l.debit > 0;
    const same = old.filter((o) => o.accountId === l.accountId && o.costCentreId);
    const mine = same.find((o) => (o.debit > 0) === debit) ?? same[0];
    if (mine) return { ...l, costCentreId: mine.costCentreId };
    const side = [...new Set(old.filter((o) => (o.debit > 0) === debit && o.costCentreId).map((o) => o.costCentreId))];
    return { ...l, costCentreId: side.length === 1 ? side[0] : null };
  });
}

/** An opening balance's lines: the account debited (a negative balance credited), the equity account the other way. */
export function openingLines(accountId: string, equityId: string, balance: number): LedgerLine[] {
  const b = cents(balance);
  if (b === 0) return [];
  return [
    { accountId, debit: Math.max(b, 0), credit: Math.max(-b, 0) },
    { accountId: equityId, debit: Math.max(-b, 0), credit: Math.max(b, 0) },
  ];
}

// ------------------------------------------------------------------ VAT at flat rates

/**
 * Whether and how an organization reports VAT: off unless switched on (`active`; switched off, the rest is kept). Its
 * VAT number, the period it reports (`half` a year, a `quarter`, a `month`), the liability the tax is owed on, and its method:
 * - `flat`: at flat rates (net tax rates, the Saldosteuersatz or Pauschalsteuersatz in Switzerland), one or two rates
 *   in percent and the account the tax is booked to (an expense or an income account it reduces);
 * - `effective`: from `effectiveFrom` on (a year's first day), lines are booked net with their VAT code (`LineVat`),
 *   the output tax on the liability, the input tax on material and services on `inputAccountId`, on investments and
 *   other operating costs on `investAccountId`.
 * In Germany and Austria also: `smallBusiness`, a Kleinunternehmer (§ 19 UStG; § 6 Abs. 1 Z 27 UStG 1994) who charges no VAT and files no advance return;
 * `cashBasis`, the tax owed on payment received (Ist-Versteuerung) rather than on the supply (Soll).
 * In Austria also, for the authorities' files: `taxNumber` (the Steuernummer, nine digits; `number` is the UID) and `exemptRef`,
 * the number of § 6 Abs. 1 UStG 1994 its tax-free sales without input tax fall under.
 */
export interface VatSettings {
  active: boolean; number: string | null; period: 'half' | 'quarter' | 'month'; rate1: number; rate2: number | null; taxAccountId: string | null; debtAccountId: string | null;
  method: 'flat' | 'effective'; effectiveFrom: string | null; inputAccountId: string | null; investAccountId: string | null;
  smallBusiness?: boolean; cashBasis?: boolean; taxNumber?: string | null; exemptRef?: string | null;
}

/** A period's VAT booked: its days, the tax, and the entry (cause `accounting.vat`, none for no tax). */
export interface VatReturn { id: string; from: string; to: string; tax: number; entryId: string | null }

/** A period's income per VAT class (credits less debits), and what lies on income accounts not marked. */
export type VatTurnover = Record<VatClass | 'unmarked', number>;

/** The periods of a year, each its first and last day. */
export function vatPeriods(year: number, period: VatSettings['period']): { from: string; to: string }[] {
  if (period === 'month') {
    return Array.from({ length: 12 }, (_, i) => {
      const m = String(i + 1).padStart(2, '0');
      const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
      const last = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][i];
      return { from: `${year}-${m}-01`, to: `${year}-${m}-${last}` };
    });
  }
  const ends = period === 'half' ? ['06-30', '12-31'] : ['03-31', '06-30', '09-30', '12-31'];
  const starts = period === 'half' ? ['01-01', '07-01'] : ['01-01', '04-01', '07-01', '10-01'];
  return starts.map((s, i) => ({ from: `${year}-${s}`, to: `${year}-${ends[i]}` }));
}

/** The income of the days `from` to `to` (both included) per VAT class; opening balances left out. */
export function vatTurnover(accounts: readonly Pick<LedgerAccount, 'id' | 'type' | 'vat'>[], lines: readonly DatedLine[], from: string, to: string, skip: ReadonlySet<string> = new Set()): VatTurnover {
  const sums: VatTurnover = { rate1: 0, rate2: 0, exempt: 0, subsidy: 0, donation: 0, unmarked: 0 };
  const byId = new Map(accounts.map((a) => [a.id, a]));
  for (const l of lines) {
    const a = byId.get(l.accountId);
    if (!a || a.type !== 'income' || l.opening || l.bookedOn < from || l.bookedOn > to || skip.has(l.entryId)) continue;
    sums[a.vat ?? 'unmarked'] += l.credit - l.debit;
  }
  for (const k of Object.keys(sums) as (keyof VatTurnover)[]) sums[k] = cents(sums[k]) || 0;
  return sums;
}

/** The tax on a turnover at a rate in percent, to the cent (`round`: as a booked return was rounded, `asSettled`). */
export const vatTax = (turnover: number, rate: number, round: (n: number) => number = cents) => round((turnover * rate) / 100) || 0;

// ------------------------------------------------------------------ entries, accounts and numbers from requests and templates

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_LINES = 100;

/** An amount of a line: empty or 0 is none, else positive (Swiss 1'234.50, a comma) in centimes; NaN when it is not one. */
function lineAmount(v: unknown): number {
  if (v === undefined || v === null || v === '') return 0;
  const n = typeof v === 'string' ? Number(v.replace(/['\s]/g, '').replace(',', '.')) : Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 10_000_000 ? cents(n) : NaN;
}

/** A line as entered: under the effective method gross, with the VAT code it is booked with (the books split it). */
export interface LedgerLineInput extends LedgerLine { vatCode?: VatCode | null; vatPartner?: string | null }

export interface LedgerEntryInput { bookedOn: string; text: string; lines: LedgerLineInput[] }

/**
 * An entry of full accounting from a request, or the error code: `invalid-date`, `text-missing`, `invalid-entry` (text
 * too long, no lines, too many), `invalid-account`, `invalid-amount` (a line with both sides, neither, or not a number),
 * `not-balanced` (debits and credits differ), `invalid-cost-centre`, `invalid-vat-code`, `invalid-vat-id` (the customer's VAT number of
 * a sale to another member state; dropped on another line). The accounts and cost centres
 * are the caller's to check against the organization's, a code against its account.
 */
export function cleanLedgerEntry(body: unknown): LedgerEntryInput | string {
  const b = (body ?? {}) as Record<string, unknown>;
  const bookedOn = isoDay(b.bookedOn);
  if (!bookedOn) return 'invalid-date';
  const text = typeof b.text === 'string' ? b.text.trim() : '';
  if (!text) return 'text-missing';
  if (text.length > 300 || !Array.isArray(b.lines) || b.lines.length > MAX_LINES) return 'invalid-entry';
  const lines: LedgerLineInput[] = [];
  for (const raw of b.lines as unknown[]) {
    const l = (raw ?? {}) as Record<string, unknown>;
    const debit = lineAmount(l.debit), credit = lineAmount(l.credit);
    if (!(typeof l.accountId === 'string' && UUID.test(l.accountId))) {
      if (!debit && !credit && !l.accountId) continue; // an empty row of the form
      return 'invalid-account';
    }
    if (Number.isNaN(debit) || Number.isNaN(credit) || (debit > 0) === (credit > 0)) return 'invalid-amount';
    // A cost centre named, none (null or empty), or left out (undefined: the line keeps what it had).
    const c = l.costCentreId;
    if (c !== undefined && c !== null && c !== '' && !(typeof c === 'string' && UUID.test(c))) return 'invalid-cost-centre';
    const v = l.vatCode;
    if (v !== undefined && v !== null && v !== '' && !VAT_CODES.includes(v as VatCode)) return 'invalid-vat-code';
    const named = EU_SALE_CODES.has(v as VatCode) && typeof l.vatPartner === 'string' ? l.vatPartner.trim() : '';
    const partner = named ? euVatId(named) : null;
    if (named && !partner) return 'invalid-vat-id';
    lines.push({ accountId: l.accountId, debit, credit, ...(c === undefined ? {} : { costCentreId: c ? (c as string) : null }), ...(v ? { vatCode: v as VatCode } : {}), ...(partner ? { vatPartner: partner } : {}) });
  }
  if (lines.length < 2) return 'invalid-entry';
  return balanced(lines) ? { bookedOn, text, lines } : 'not-balanced';
}

/** A cost centre from a request: its number (optional), name and whether it is in use; or the error code. */
export function cleanCostCentre(body: unknown): { number: string | null; name: string; active: boolean } | string {
  const b = (body ?? {}) as Record<string, unknown>;
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (!name || name.length > 100) return 'name-missing';
  const number = numberOf(b.number);
  if (number === undefined) return 'invalid-number';
  return { number, name, active: b.active !== false };
}

/** An account or group number from a request: digits, 1 to 12; '' or null is none; undefined when it is not one. */
export function numberOf(v: unknown): string | null | undefined {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v).trim();
  if (!s) return null;
  return /^\d{1,12}$/.test(s) ? s : undefined;
}

/** The main groups of a Swiss balance sheet (Art. 959a OR, the SME chart) that reach over several two-digit numbers: 10 the current assets to 13, 14 the fixed assets to 19, 20 the short-term liabilities to 23, 24 the long-term ones to 27, 28 the equity to 29. */
const SWISS_REACH: Record<string, string> = { '10': '13', '14': '19', '20': '23', '24': '27', '28': '29' };

/**
 * The groups of a chart that hold a number (an account's, or a deeper group's): those whose number it starts with. In a
 * Swiss chart (it has the groups 10, 20 and 28) a main group of the balance sheet also holds the numbers it reaches to
 * (1100 and 1200 in 10 Umlaufvermögen, 2200 in 20), unless the chart splits that reach with a group of its own (11).
 */
export function groupsHolding<G extends { number: string }>(number: string, groups: readonly G[]): G[] {
  const has = (n: string) => groups.some((g) => g.number === n);
  const swiss = has('10') && has('20') && has('28');
  const reaches = (g: G) => {
    const to = swiss ? SWISS_REACH[g.number] : undefined;
    const main = number.slice(0, 2);
    return to !== undefined && number.length > 2 && main > g.number && main <= to
      && !groups.some((x) => x.number.length === 2 && x.number > g.number && x.number <= to);
  };
  return groups.filter((g) => number !== g.number && (number.startsWith(g.number) || reaches(g)));
}

/** The group an account sits in: the innermost of those that hold its number. */
export function groupOf<G extends { number: string }>(number: string | null, groups: readonly G[]): G | null {
  if (!number) return null;
  return groupsHolding(number, groups).reduce<G | null>((best, g) => (!best || g.number.length > best.number.length ? g : best), null);
}

/** An account as the lists show it: its number before its name when it has one and numbers are shown. */
export const accountLabel = (a: { number?: string | null; name: string }, numbers = true) => (numbers && a.number ? `${a.number} ${a.name}` : a.name);

/** Where a number is looked for when the template has none for an account: from here up, by this step. */
const FREE_FROM: Record<AccountType | LedgerRole, [number, number]> = {
  cash: [1001, 1], bank: [1021, 1], asset: [1010, 1], liability: [2100, 10], equity: [2900, 10], income: [3600, 10], expense: [6900, 10],
  fees: [3400, 1], opening: [2800, 1], debtors: [1101, 1], creditors: [2001, 1], reminders: [3691, 1],
};

/**
 * Numbers for an organization's accounts from a chart template (one that kept a cash book and opens full accounting):
 * an account keeps its number; else by role (the cash box, the bank, the fees, the equity), by being the donations'
 * account, by name in any of the template's languages (of the same type), by its name's first word, else the next
 * number of its type that neither the organization nor the template uses. The
 * treasurer confirms or changes them. Returns each account's number and the template's accounts nothing matched.
 */
export function proposeNumbers(accounts: readonly Pick<LedgerAccount, 'id' | 'number' | 'name' | 'type' | 'role' | 'donations'>[], chart: Chart): { numbers: Map<string, string>; missing: Chart['accounts'] } {
  const taken = new Set(accounts.map((a) => a.number).filter((x): x is string => !!x));
  const used = new Set<string>();
  const numbers = new Map<string, string>();
  // A number of its own: not one of the organization's, nor one the template has for another account.
  const reserved = new Set(chart.accounts.map((c) => c.number));
  const free = (key: AccountType | LedgerRole) => {
    let [n] = FREE_FROM[key];
    const [, step] = FREE_FROM[key];
    while (taken.has(String(n)) || reserved.has(String(n))) n += step;
    taken.add(String(n));
    return String(n);
  };
  const take = (id: string, number: string) => { numbers.set(id, number); taken.add(number); used.add(number); };
  const fits = (c: Chart['accounts'][number], a: { type: AccountType }) => c.type === a.type && !taken.has(c.number) && !used.has(c.number);
  const plain = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
  // The first word's start: "Mieten" and "Miete und Hallen", "Anlässe" and "Anlässe und Startgelder".
  const stem = (s: string) => plain(s).split(/[ ,/-]/)[0].slice(0, 5);
  for (const a of accounts) if (a.number) { numbers.set(a.id, a.number); used.add(a.number); }
  const rest = accounts.filter((a) => !a.number);
  const passes: ((c: Chart['accounts'][number], a: (typeof rest)[number]) => boolean)[] = [
    (c, a) => !!a.role && c.role === a.role,
    (c, a) => a.donations && !!c.donations,
    (c, a) => Object.values(c.names).some((x) => plain(x) === plain(a.name)),
    (c, a) => stem(a.name).length >= 4 && Object.values(c.names).some((x) => stem(x) === stem(a.name)),
  ];
  for (const pass of passes) {
    for (const a of rest) {
      if (numbers.has(a.id)) continue;
      const c = chart.accounts.find((x) => fits(x, a) && pass(x, a));
      if (c) take(a.id, c.number);
    }
  }
  for (const a of rest) if (!numbers.has(a.id)) numbers.set(a.id, free(a.role ?? a.type));
  const missing = chart.accounts.filter((c) => !used.has(c.number) && !taken.has(c.number) && !(c.role && accounts.some((a) => a.role === c.role)));
  return { numbers, missing };
}

/** A day as YYYY-MM-DD that exists; null otherwise. */
function isoDay(v: unknown): string | null {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v) ? v : null;
}
