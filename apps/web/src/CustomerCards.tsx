import { Fragment } from 'react';
import type { CustomerCardContext, PluginCustomerCard } from './plugin';

// The plugins' cards on a customer's overview (WebPlugin.customerCards), handed over by plugins.ts once it has
// collected them (as ProjectActions: this file does not import plugins.ts).
let cards: readonly PluginCustomerCard[] = [];
export function registerCustomerCards(list: readonly PluginCustomerCard[]) {
  cards = list;
}

/** The plugins' cards on a customer's overview (e.g. Billing's invoices, the cases for it); each renders nothing where it does not apply. */
export function CustomerCards(ctx: CustomerCardContext) {
  return <>{cards.map((c) => <Fragment key={c.id}>{c.render(ctx)}</Fragment>)}</>;
}
