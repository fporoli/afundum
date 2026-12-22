import type { ComponentType, ReactNode } from 'react';
import type { LedgerAccount } from '@apensum/shared/ledger';

/**
 * The organization's books as the ledger provider's web part shows them (docs/PLUGINS.md "Ledger"), for its own page
 * and for the modules that book (the club's cash book shows them in its full view): they come only from here, never
 * from the provider's code.
 */
export interface LedgerViewProps {
  orgId: string;
  authHeaders: () => Promise<Record<string, string>>;
  year: number;
  /** After a change: the caller reloads what it shows of the books. */
  onChanged: () => void;
}

export type LedgerTab = 'journal' | 'chart' | 'sheet' | 'centres';

/** What a module adds to the journal's and the chart's toolbar (the club's import from another club program). */
export type LedgerActions = (ctx: { reload: () => void; accounts: readonly LedgerAccount[]; today: string }) => ReactNode;

export interface LedgerViews {
  /** The journal, the chart of accounts, an account's sheet and the cost centres (`tab`). */
  Books: ComponentType<LedgerViewProps & { tab: LedgerTab; setTab: (t: LedgerTab) => void; journalActions?: LedgerActions; chartActions?: LedgerActions }>;
  /** The year's reports: balance sheet, income statement, trial balance, journal, cost centres. */
  Reports: ComponentType<LedgerViewProps>;
  /** VAT at flat rates: the periods' returns and the income accounts' classes (shown while it is switched on). */
  Vat: ComponentType<LedgerViewProps>;
  /** Switching VAT on and its settings. */
  VatSettings: ComponentType<Omit<LedgerViewProps, 'year'>>;
}

let VIEWS: LedgerViews | null = null;

export function registerLedgerViews(views: LedgerViews, by: string): void {
  if (VIEWS) throw new Error(`a second ledger provider's views (${by})`);
  VIEWS = views;
}

/** The provider's views, or null on an installation without one. */
export function ledgerViews(): LedgerViews | null {
  return VIEWS;
}
