import { Injectable } from '@nestjs/common';
import type {
  AccountType, Chart, ChartAccount, CostCentre, DatedLine, LedgerAccount, LedgerCause, LedgerEntry, LedgerGroup, LedgerLanguage, LedgerLine, LedgerParty, LedgerRole, VatClass, VatCode, VatReturn, VatSettings,
} from '@apensum/shared/ledger';
import type { Db } from './db.service';
import { can, permissionIdsOf } from './access';
import { modulesOf } from './modules-of';

/** An account as a module adds it. `sort` left out: after the organization's last. */
export interface LedgerAccountInput {
  number: string | null; name: string; type: AccountType; role?: LedgerRole | null; donations?: boolean; openingOn?: string | null; sort?: number; active?: boolean; vat?: VatClass | null; vatCode?: VatCode | null;
}

/** What an entry says besides its lines. */
export interface LedgerEntryFields {
  bookedOn: string; text: string; documentId?: string | null; cause?: LedgerCause | null; party?: LedgerParty | null; importRef?: string | null;
}

/**
 * Which entries: by id, in a span of days (`from`, `to`, both included), of a cause (its kind, optionally its rows), only
 * opening balances or none of them (`opening`), with a line on one of these accounts or cost centres, with a party.
 */
export interface LedgerEntryFilter {
  ids?: readonly string[]; from?: string; to?: string; cause?: { kind: string; ids?: readonly string[] }; causes?: boolean;
  opening?: 'only' | 'none'; accountIds?: readonly string[]; costCentreIds?: readonly string[]; party?: boolean; importRefs?: readonly string[];
}

export type LedgerResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/**
 * The organization's double-entry books, kept by the one module that provides them (a plugin's `ledger`, e.g.
 * accounting; docs/PLUGINS.md "Ledger"). A module books into them only through here, in its own transaction (`db`),
 * never through the provider's tables. The provider keeps what makes the books: an entry balances (checked at commit),
 * gets the next number of its year, an account's number and name are unique; what a module's rules ask (a closed year,
 * an automatic entry kept as it is) is the module's to check first.
 */
export interface LedgerProvider {
  // ---------------------------------------------------------------- accounts and groups
  /** The organization's accounts, by number (those without after), then by type, sort and name. */
  accounts(db: Db, orgId: string): Promise<LedgerAccount[]>;
  /** A new account; `number-exists`, `name-exists` (of its type), `role-exists` (an `opening` or `fees` account twice). */
  createAccount(db: Db, orgId: string, a: LedgerAccountInput): Promise<LedgerResult<{ id: string }>>;
  /** An account's fields given; `not-found`, `number-exists`, `name-exists`. */
  updateAccount(db: Db, orgId: string, id: string, a: Partial<LedgerAccountInput>): Promise<LedgerResult>;
  /** An account with nothing booked on it but its opening balance, and named by no module's row; `not-found`, `in-use`. */
  deleteAccount(db: Db, orgId: string, id: string): Promise<LedgerResult>;
  /** Whether anything but its own opening balance is booked on an account (before a day, when given). */
  accountUsed(db: Db, orgId: string, id: string, before?: string): Promise<boolean>;
  /** Numbers set at once (null: none), so one may move from an account to another. */
  setNumbers(db: Db, orgId: string, numbers: ReadonlyMap<string, string | null>): Promise<void>;
  /** A chart template's groups and these of its accounts, in a language: those whose number, name or role the organization has are left out; money accounts kept from `openingOn`. The number added. */
  applyChart(db: Db, orgId: string, chart: Chart, accounts: readonly ChartAccount[], lang: LedgerLanguage, openingOn: string): Promise<number>;
  groups(db: Db, orgId: string): Promise<LedgerGroup[]>;
  createGroup(db: Db, orgId: string, g: { number: string; name: string }): Promise<LedgerResult<{ id: string }>>;
  updateGroup(db: Db, orgId: string, id: string, g: { number: string; name: string }): Promise<LedgerResult>;
  deleteGroup(db: Db, orgId: string, id: string): Promise<LedgerResult>;

  // ---------------------------------------------------------------- entries
  /** Entries with their lines (debits first), by day and number. */
  entries(db: Db, orgId: string, filter?: LedgerEntryFilter): Promise<LedgerEntry[]>;
  /** The lines of the entries up to a day, with their entry's day. */
  datedLines(db: Db, orgId: string, upTo: string): Promise<DatedLine[]>;
  /** The years with entries (opening balances counted only when `opening`). */
  entryYears(db: Db, orgId: string, opening?: boolean): Promise<number[]>;
  /** A new entry with its lines (they must balance); its id. */
  insertEntry(db: Db, orgId: string, f: LedgerEntryFields, lines: readonly LedgerLine[]): Promise<string>;
  /** An entry's day, text and party, its lines replaced; a line that leaves its cost centre out keeps the one it had. */
  rewriteEntry(db: Db, orgId: string, id: string, f: Pick<LedgerEntryFields, 'bookedOn' | 'text' | 'party'>, lines: readonly LedgerLine[]): Promise<void>;
  setEntryDocument(db: Db, orgId: string, id: string, documentId: string | null): Promise<void>;
  /** Entries gone; the number deleted. */
  deleteEntries(db: Db, orgId: string, filter: Pick<LedgerEntryFilter, 'ids' | 'cause'>): Promise<number>;
  /** An account's opening balance on a day, against the equity account (`role` opening); replaces the one it had. */
  setOpening(db: Db, orgId: string, accountId: string, day: string, balance: number, text: string): Promise<void>;
  /** Each account's opening balance (its opening entry's line on it). */
  openingBalances(db: Db, orgId: string): Promise<Map<string, number>>;

  // ---------------------------------------------------------------- cost centres and budgets
  costCentres(db: Db, orgId: string): Promise<CostCentre[]>;
  /** `number-exists`, `name-exists`. */
  createCostCentre(db: Db, orgId: string, c: { number: string | null; name: string; active: boolean }): Promise<LedgerResult<{ id: string }>>;
  updateCostCentre(db: Db, orgId: string, id: string, c: { number: string | null; name: string; active: boolean }): Promise<LedgerResult>;
  /** With its budgets; `in-use` while a line names it, `not-found`. */
  deleteCostCentre(db: Db, orgId: string, id: string): Promise<LedgerResult>;
  /** Each cost centre's budget per account in a year. */
  costBudgets(db: Db, orgId: string, year: number): Promise<Map<string, Map<string, number>>>;
  /** A cost centre's budget per account in a year (null: none). */
  setCostBudgets(db: Db, orgId: string, centreId: string, year: number, amounts: ReadonlyMap<string, number | null>): Promise<void>;
  /** The accounts' budgets in a year. */
  budgets(db: Db, orgId: string, year: number): Promise<Map<string, number>>;
  budgetYears(db: Db, orgId: string): Promise<number[]>;
  setBudget(db: Db, orgId: string, accountId: string, year: number, amount: number | null): Promise<void>;

  // ---------------------------------------------------------------- closed years
  /** The closed years with the day each was closed. */
  closedYears(db: Db, orgId: string): Promise<Map<number, string>>;
  closeYear(db: Db, orgId: string, year: number, day: string): Promise<void>;
  reopenYear(db: Db, orgId: string, year: number): Promise<void>;

  // ---------------------------------------------------------------- VAT at flat rates (optional per organization)
  /** Whether and how the organization reports VAT; null when it never switched it on. */
  vatSettings(db: Db, orgId: string): Promise<VatSettings | null>;
  /** The settings as given (the module checks that the accounts are the organization's). */
  setVatSettings(db: Db, orgId: string, s: VatSettings): Promise<void>;
  /** The periods booked, by their first day. */
  vatReturns(db: Db, orgId: string): Promise<VatReturn[]>;
  /**
   * A period's VAT booked: the return and, with tax, its entry (cause `accounting.vat` on the return, `lines`
   * balanced); `period-booked` when the period is booked already.
   */
  bookVatReturn(db: Db, orgId: string, r: { from: string; to: string; tax: number }, entry: { bookedOn: string; text: string }, lines: readonly LedgerLine[]): Promise<LedgerResult<{ id: string }>>;
  /** A return and its entry gone; `not-found`. */
  unbookVatReturn(db: Db, orgId: string, id: string): Promise<LedgerResult>;
}

/**
 * What a module that books tells the books (ApiPlugin.ledgerBooker, docs/PLUGINS.md "Ledger"), while it is on in an
 * organization: who may see (`see`) and keep (`edit`) the books there besides the holders of the provider's own module
 * (the club's board through `nav.club`), the people an entry may name as its party (the club's register, for donors),
 * whether one of its rows names an account (an outlay's item: its type then stays), and the chart of accounts the
 * organization starts with (the club's), else the provider's own.
 */
export interface LedgerBooker {
  objects: readonly string[];
  parties?: { table: string; list: (db: Db, orgId: string) => Promise<{ id: string; name: string; address: string | null }[]> };
  accountUsed?: (db: Db, orgId: string, accountId: string) => Promise<boolean>;
  /** The chart its books start on in a country (the organization's, `orgCountry`). */
  chart?: (country: string) => { id: string; chart: Chart };
}

let PROVIDER: LedgerProvider | null = null;
/** The objects of the provider's own module (e.g. `nav.accounting`), when it has one. */
let PROVIDER_OBJECTS: readonly string[] = [];
const BOOKERS: { module: string; booker: LedgerBooker }[] = [];

export function registerLedgerProvider(provider: LedgerProvider, by: string, objects: readonly string[] = []): void {
  if (PROVIDER) throw new Error(`a second ledger provider (${by}): only one module keeps the books`);
  PROVIDER = provider;
  PROVIDER_OBJECTS = objects;
}

export function registerLedgerBooker(module: string, booker: LedgerBooker): void {
  BOOKERS.push({ module, booker });
}

/** For tests. */
export function clearLedgerRegistry(): void {
  PROVIDER = null;
  PROVIDER_OBJECTS = [];
  BOOKERS.length = 0;
}

/** The bookers of the modules on in the organization. */
export async function ledgerBookers(db: Db, orgId: string): Promise<LedgerBooker[]> {
  if (!BOOKERS.length) return [];
  const on = await modulesOf(db, orgId);
  return BOOKERS.filter((b) => on[b.module] === true).map((b) => b.booker);
}

/**
 * Whether the caller may see (`see`) or keep (`edit`) the organization's books: through the provider's own module (its
 * objects), or through a module on there that books (its `objects`). The provider's pages and endpoints ask this.
 */
export async function canKeepBooks(db: Db, orgId: string, userId: string, action: 'see' | 'edit'): Promise<boolean> {
  const objects = [...PROVIDER_OBJECTS, ...(await ledgerBookers(db, orgId)).flatMap((b) => b.objects)];
  const held = await permissionIdsOf(db, orgId, userId);
  for (const o of new Set(objects)) if (await can(db, orgId, userId, o, action, undefined, held)) return true;
  return false;
}

/** The people an entry may name as party, of the modules on (their table, id, name and address). */
export async function ledgerParties(db: Db, orgId: string): Promise<{ table: string; id: string; name: string; address: string | null }[]> {
  const out: { table: string; id: string; name: string; address: string | null }[] = [];
  for (const b of await ledgerBookers(db, orgId)) if (b.parties) out.push(...(await b.parties.list(db, orgId)).map((p) => ({ table: b.parties!.table, ...p })));
  return out;
}

/** Whether a row of a module on names the account (so its type stays). */
export async function accountUsedByModules(db: Db, orgId: string, accountId: string): Promise<boolean> {
  for (const b of await ledgerBookers(db, orgId)) if (b.accountUsed && (await b.accountUsed(db, orgId, accountId))) return true;
  return false;
}

/** The chart of accounts of a module on (the club's) for the organization's country, or null for the provider's own. */
export async function bookerChart(db: Db, orgId: string, country: string): Promise<{ id: string; chart: Chart } | null> {
  for (const b of await ledgerBookers(db, orgId)) if (b.chart) return b.chart(country);
  return null;
}

/** Whether a module keeps the books on this installation. */
export const ledgerInstalled = () => PROVIDER !== null;

/**
 * The organization's books (docs/PLUGINS.md "Ledger"): a module books and reads them only through here. Without a
 * module that keeps them every call fails (`ledger-not-installed`): a module that books requires one (`requires`).
 */
@Injectable()
export class LedgerService {
  get books(): LedgerProvider {
    if (!PROVIDER) throw new Error('ledger-not-installed');
    return PROVIDER;
  }
}

/** The books outside dependency injection (a module's helpers that get only a `db`). */
export function ledger(): LedgerProvider {
  return new LedgerService().books;
}
