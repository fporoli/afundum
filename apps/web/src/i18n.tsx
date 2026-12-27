import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

import { DICTIONARIES, type Locale } from './dictionaries';
import { INFORMAL } from './dictionariesInformal';
import { useAddressForm } from './orgAddress';
import { regionalWords } from './regionalWords';
import { useFormatPlace } from './useFormatPlace';
import { withProduct } from '@apensum/shared/product';

export type { Locale };

export const LOCALES: { code: Locale; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'de', label: 'Deutsch' },
  { code: 'fr', label: 'Français' },
  { code: 'it', label: 'Italiano' },
];

const LOCALE_STORAGE_KEY = 'worktime.locale';

function isLocale(value: string | undefined | null): value is Locale {
  return !!value && LOCALES.some((l) => l.code === value);
}

/** Best-effort starting locale, before we know the signed-in user's saved preference (if any). */
function detectInitialLocale(): Locale {
  try {
    const stored = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (isLocale(stored)) return stored;
  } catch { /* private-browsing etc. */ }
  const browser = typeof navigator !== 'undefined' ? navigator.language?.slice(0, 2) : undefined;
  return isLocale(browser) ? browser : 'en';
}

type Vars = Record<string, string | number>;

/** The translator returned by `useT()`; pass it to plain helper functions that build UI text. */
export type TFunction = (key: string, vars?: Vars) => string;


interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: TFunction;
}

const I18nContext = createContext<I18nContextValue | null>(null);

/** `initial`: the language to start in instead of the stored or the browser's (the members' page takes its path's). */
export function I18nProvider({ children, initial }: { children: ReactNode; initial?: Locale | null }) {
  const [locale, setLocaleState] = useState<Locale>(() => initial ?? detectInitialLocale());

  function setLocale(next: Locale) {
    setLocaleState(next);
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch { /* private-browsing etc. */ }
  }

  const form = useAddressForm();
  const { country } = useFormatPlace();
  const t = useMemo(() => {
    // The organization's informal form of address (orgAddress.ts): its texts where the language has them.
    const informal = form === 'informal' ? INFORMAL[locale] : undefined;
    return (key: string, vars?: Vars) => {
      // {{product}} / {{productSite}}: the product's name and site (packages/shared/src/product.ts), in every text.
      const template = regionalWords(withProduct(informal?.[key] ?? DICTIONARIES[locale]?.[key] ?? DICTIONARIES.en[key] ?? key), locale, country);
      if (!vars) return template;
      return template.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(vars[name] ?? ''));
    };
  }, [locale, form, country]);

  const value = useMemo(() => ({ locale, setLocale, t }), [locale, t]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used within an I18nProvider');
  return ctx;
}

/** Convenience for components that only need the translator function. */
export function useT() {
  return useI18n().t;
}
