import type { ReactNode } from 'react';
import type { ListIcon } from '@apensum/shared/lists';
import { ChecklistIcon, MenuBookIcon, ShoppingCartIcon, StorefrontIcon, InventoryIcon, KeyIcon, StarIcon, PlaceIcon, ImageIcon, AssignmentIcon } from './icons';

/** A list's icon (LIST_ICONS), for the Lists page and its links in the navbar (corePages.tsx). */
const ICONS: Record<ListIcon, (props: { fontSize?: 'small' | 'medium' }) => ReactNode> = {
  checklist: (p) => <ChecklistIcon {...p} />,
  book: (p) => <MenuBookIcon {...p} />,
  cart: (p) => <ShoppingCartIcon {...p} />,
  store: (p) => <StorefrontIcon {...p} />,
  inventory: (p) => <InventoryIcon {...p} />,
  key: (p) => <KeyIcon {...p} />,
  star: (p) => <StarIcon {...p} />,
  place: (p) => <PlaceIcon {...p} />,
  image: (p) => <ImageIcon {...p} />,
  assignment: (p) => <AssignmentIcon {...p} />,
};

export function ListIconOf({ icon, fontSize = 'small' }: { icon: ListIcon; fontSize?: 'small' | 'medium' }) {
  return <>{(ICONS[icon] ?? ICONS.checklist)({ fontSize })}</>;
}

