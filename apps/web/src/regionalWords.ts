// The words a language has per country: the dictionaries' German is Switzerland's, and an organization in Germany or
// Austria reads its own word for the value added tax (USt. for MWST) in every text, the plugins' too (`t`, i18n.tsx).
// Erasable TypeScript without JSX, so Node's tests import it.

const GERMAN_VAT = new Set(['DE', 'AT']);

/** In this order: the compounds first, then the word alone (its own full stop ends a sentence too). */
const VAT_WORDS: readonly [RegExp, string][] = [
  [/MWST-pflichtig/g, 'umsatzsteuerpflichtig'],
  [/MWST-(?:Nummer|Nr)\b\.?/g, 'USt-IdNr.'],
  [/MWST-/g, 'USt-'],
  [/MWST\b\.?/g, 'USt.'],
];

/** `text` with the country's own words for a language's; unchanged where there are none. */
export function regionalWords(text: string, locale: string, country: string): string {
  if (locale !== 'de' || !GERMAN_VAT.has(country) || !text.includes('MWST')) return text;
  return VAT_WORDS.reduce((s, [word, own]) => s.replace(word, own), text);
}
