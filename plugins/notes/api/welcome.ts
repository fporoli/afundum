import { sql } from 'drizzle-orm';
import { orgAddressForm, sqlNow, type CoreEventHandler } from '@apensum/api/plugin';
import type { AddressForm } from '@apensum/shared/addressForm';

// The plugin's example of a core event (docs/PLUGINS.md "Events"): whoever joins an organization finds a first note
// there, in their language, telling what notes are. A plain note of their own, which they change or delete as any.

export const WELCOME_TEXT: Record<'en' | 'de' | 'fr' | 'it', string> = {
  en: 'Welcome! Your notes in this organization are yours alone: write down what you want to keep, share a note with colleagues, or make it private (end to end). You can delete this one.',
  de: 'Willkommen! Ihre Notizen in dieser Organisation sehen nur Sie: Halten Sie fest, was Sie behalten wollen, teilen Sie eine Notiz mit Kolleginnen und Kollegen oder machen Sie sie privat (Ende-zu-Ende). Diese hier können Sie löschen.',
  fr: 'Bienvenue ! Vos notes dans cette organisation ne sont visibles que par vous : notez ce que vous voulez garder, partagez une note avec des collègues ou rendez-la privée (de bout en bout). Vous pouvez supprimer celle-ci.',
  it: 'Benvenuti! Le vostre note in questa organizzazione le vedete solo voi: annotate ciò che volete conservare, condividete una nota con i colleghi o rendetela privata (end-to-end). Questa potete eliminarla.',
};

/** The welcome note in the informal form of address (the organization's `addressForm`), where the language has one. */
export const WELCOME_INFORMAL: Partial<Record<keyof typeof WELCOME_TEXT, string>> = {
  de: 'Willkommen! Deine Notizen in dieser Organisation siehst nur du: Halte fest, was du behalten willst, teile eine Notiz mit Kolleginnen und Kollegen oder mach sie privat (Ende-zu-Ende). Diese hier kannst du löschen.',
};

/** The welcome note's text in a language (English for any other). */
export function welcomeText(locale: string | null | undefined, form: AddressForm = 'formal'): string {
  const lang = (locale ?? '').slice(0, 2) as keyof typeof WELCOME_TEXT;
  return (form === 'informal' && WELCOME_INFORMAL[lang]) || WELCOME_TEXT[lang] || WELCOME_TEXT.en;
}

/**
 * member.joined: the welcome note. Its id is the event's, so a delivery that comes again writes nothing twice; the
 * core calls it only while the notes module is on in the organization.
 */
export const welcomeNewMember: CoreEventHandler = async (db, event, core) => {
  if (!event.userId) return;
  const profile = (await core.people?.profiles(db, event.organizationId, [event.userId]))?.get(event.userId);
  if (!profile) return;
  const text = welcomeText(profile.locale, await orgAddressForm(db, event.organizationId));
  const made = (await db.execute(sql`
    INSERT INTO notes.notes (id, organization_id, user_id, text, created_at)
    VALUES (${event.id}::uuid, ${event.organizationId}::uuid, ${event.userId}::uuid, ${text}, ${sqlNow()})
    ON CONFLICT (id) DO NOTHING RETURNING id`)).rows;
  if (made.length) void core.versions.record('notes.notes', event.id, 'insert', null, { text }).catch(() => {});
};
