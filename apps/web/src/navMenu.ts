import { createContext, useContext, type ReactNode } from 'react';
import type { NavLayout } from '@apensum/shared/navLayout';

/** An entry of the default menu as the caller sees it (its label translated). */
export interface NavMenuEntry {
  section: string;
  label: string;
  icon?: ReactNode;
  /** The caller may not open it (the editor shows it marked; the menu leaves it out for them). */
  disabled?: boolean;
}

/** A group (area) of the default menu as the caller sees it: only those with an entry for them. */
export interface NavMenuGroup {
  id: string;
  /** Its default title, translated. */
  header: string;
  items: NavMenuEntry[];
}

/**
 * The menu for the editor of the organization's own menu (NavLayoutSettings): the default one as the caller sees it,
 * the organization's layout (null: the default), and how to show a saved one at once. App.tsx provides it.
 */
export interface NavMenuValue {
  defaults: NavMenuGroup[];
  layout: NavLayout | null;
  setLayout: (layout: NavLayout | null) => void;
}

export const NavMenuContext = createContext<NavMenuValue>({ defaults: [], layout: null, setLayout: () => {} });

export function useNavMenu(): NavMenuValue {
  return useContext(NavMenuContext);
}
