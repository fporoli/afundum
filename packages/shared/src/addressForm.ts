/**
 * How the app addresses an organization's people (docs/dev/FEATURES.md "Form of address"): formally or informally,
 * chosen per organization (`organizations.settings.addressForm`, Organization settings); a club says "du" unless it
 * chose otherwise. Only a language with informal texts changes (German for now): the formal texts are the
 * dictionaries' own, the informal ones an overlay of the keys that differ (the web's `INFORMAL`, a plugin's
 * `informalTexts`, the server's own variants). Texts to people outside the organization (a customer, an applicant)
 * keep the formal form whatever the setting.
 */

export type AddressForm = 'formal' | 'informal';
export const ADDRESS_FORMS: readonly AddressForm[] = ['formal', 'informal'];

/** The stored choice, else the kind's default: informal for a club, formal for a company. */
export function parseAddressForm(settings: unknown): AddressForm {
  const s = (settings ?? {}) as Record<string, unknown>;
  if (s.addressForm === 'formal' || s.addressForm === 'informal') return s.addressForm;
  return s.kind === 'club' ? 'informal' : 'formal';
}

/** German words of the formal address (and of "they"/"their" written the same at a sentence's start). */
export const FORMAL_GERMAN = /\b(Sie|Ihnen|Ihr|Ihre|Ihrem|Ihren|Ihrer|Ihres)\b/;

const placeholders = (text: string) => [...text.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort().join();

/**
 * What is wrong with an informal overlay of German texts: a key the formal texts lack, other {{placeholders}}, a
 * formal text with no informal one (it would show "Sie" to an organization that chose "du"), an informal text that
 * still reads formal. An informal text equal to the formal one marks a text kept formal on purpose (it addresses an
 * outsider).
 */
export function informalProblems(formal: Readonly<Record<string, string>>, informal: Readonly<Record<string, string>>): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(informal)) {
    if (!(k in formal)) out.push(`${k}: not a formal key`);
    else if (placeholders(v) !== placeholders(formal[k])) out.push(`${k}: other placeholders`);
    else if (v !== formal[k] && FORMAL_GERMAN.test(v)) out.push(`${k}: still formal`);
  }
  for (const [k, v] of Object.entries(formal)) if (FORMAL_GERMAN.test(v) && !(k in informal)) out.push(`${k}: no informal text`);
  return out;
}
