import { Fragment } from 'react';
import type { CustomerCardContext, PluginCustomerCard, PluginCustomerFiles, PluginCustomerTab } from './plugin';

// The plugins' cards, tabs and file sections on a customer's overview (WebPlugin.customerCards, customerTabs,
// customerFiles), handed over by plugins.ts once it has collected them (as ProjectActions: this file does not import
// plugins.ts).
let cards: readonly PluginCustomerCard[] = [];
let tabs: readonly PluginCustomerTab[] = [];
let files: readonly PluginCustomerFiles[] = [];
export function registerCustomerCards(list: readonly PluginCustomerCard[]) {
  cards = list;
}
export function registerCustomerTabs(tabList: readonly PluginCustomerTab[], fileList: readonly PluginCustomerFiles[]) {
  tabs = tabList;
  files = fileList;
}

/** The plugins' tabs on a customer's overview (e.g. Billing's invoices); the page shows those whose object the person sees. */
export function getCustomerTabs(): readonly PluginCustomerTab[] {
  return tabs;
}

/** The plugins' sections on a customer's Files tab (e.g. Billing's invoice PDFs). */
export function getCustomerFiles(): readonly PluginCustomerFiles[] {
  return files;
}

/** The plugins' cards on a customer's overview (e.g. Billing's invoices, the cases for it); each renders nothing where it does not apply. */
export function CustomerCards(ctx: CustomerCardContext) {
  return <>{cards.map((c) => <Fragment key={c.id}>{c.render(ctx)}</Fragment>)}</>;
}
