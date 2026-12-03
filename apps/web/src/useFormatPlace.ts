import { useSyncExternalStore } from 'react';
import { formatPlace, subscribeFormatPlace, type FormatPlace } from './localeFormat';

/** The current organization's country and time zone (localeFormat.ts), re-rendering when the organization changes. */
export function useFormatPlace(): FormatPlace {
  return useSyncExternalStore(subscribeFormatPlace, formatPlace, formatPlace);
}
