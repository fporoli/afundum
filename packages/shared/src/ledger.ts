/**
 * The ledger's contract (docs/PLUGINS.md "Ledger"): what a module that keeps an organization's double-entry books (the
 * ledger provider, apps/api/src/ledger.service.ts) and the modules that book into it share. Accounts of five types;
 * an entry's lines each debit or credit one account, and its debits equal its credits. An entry made by something of
 * a module names it as its cause (`cause`, e.g. `club.payment`, on the row `causeTable`/`causeId`); one about a person
 * names them as its party. Pure, so the API, the web and the tests share it. Keep it erasable TypeScript.
 */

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
 * An account. `donations`: an income account whose entries name a donor (their party); `openingOn`: the day a money
 * account is kept from.
 */
export interface LedgerAccount {
  id: string; number: string | null; name: string; type: AccountType; role: LedgerRole | null; donations: boolean; openingOn: string | null; sort: number; active: boolean;
}
export interface LedgerGroup { id: string; number: string; name: string }

/**
 * A line: a debit or a credit on an account; on an income or expense account it may name a cost centre. When
 * `costCentreId` is left out (undefined) on a line written anew, the line keeps the one it had (`keepCostCentres`).
 */
export interface LedgerLine { accountId: string; debit: number; credit: number; costCentreId?: string | null }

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
export interface ChartAccount { number: string; type: AccountType; role?: LedgerRole; donations?: boolean; names: Record<LedgerLanguage, string> }
/** A chart of accounts as a template: groups by number and accounts, named in the four languages. */
export interface Chart { groups: ChartGroup[]; accounts: ChartAccount[] }

export const cents = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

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
