import { Fragment } from 'react';
import type { HomeCardContext, PluginHomeCard } from './plugin';

// The plugins' cards on Home (WebPlugin.homeCards), handed over by plugins.ts once it has collected them (as
// CustomerCards: this file does not import plugins.ts).
let cards: readonly PluginHomeCard[] = [];
export function registerHomeCards(list: readonly PluginHomeCard[]) {
  cards = list;
}

export function getHomeCards(): readonly PluginHomeCard[] {
  return cards;
}

/** The plugins' cards on Home that the person may see (`sees`: their object, the module on). */
export function HomeCards({ sees, ...ctx }: HomeCardContext & { sees: (object: string) => boolean }) {
  return <>{cards.filter((c) => sees(c.object)).map((c) => <Fragment key={c.id}>{c.render(ctx)}</Fragment>)}</>;
}
