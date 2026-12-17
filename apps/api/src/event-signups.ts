import { createHash, randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { escapeHtml } from '@apensum/shared/markdown';
import { MAX_CONTACT_MESSAGE, type ContactField } from '@apensum/shared/website';
import { SIGNUP_PENDING_MS, seatsLeft, signupFields, signupPlace, signupTakes, type SignupStatus } from '@apensum/shared/eventSignup';
import type { Db } from './db.service';
import { clock } from './clock';
import type { MailOptions } from './mailer';
import { CONTACT_TEXTS, contactFieldHtml, dayText, eventWhen } from './website';
import { websiteAddress } from './own-domain';

/*
 * Sign-ups to a date from the website (module "events", changeset 200, docs/dev/FEATURES.md "Events", "Sign-ups").
 * Anyone signs up on the date's page (`<site>/signup/<id>`, public-site.controller.ts); a link by mail confirms it,
 * and only then it takes a seat, or a place on the waiting list when the seats are gone. The link's secret also
 * cancels; when a seat comes free the first waiting moves up and gets a new link by mail. The secret is never
 * stored, only its hash; it carries when it was made, so an unconfirmed sign-up's link ends after
 * SIGNUP_PENDING_MS.
 */

/** A link's secret: when it was made (real time, base 36) and 24 random bytes. */
export function newSignupSecret(now = Date.now()): string { // real time: the link's age
  return `${now.toString(36)}.${randomBytes(24).toString('base64url')}`;
}

/** What is stored of a secret. */
export function signupHash(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

/** How old a secret is (ms); null when it is not one. */
export function signupSecretAge(secret: unknown, now = Date.now()): number | null { // real time: the link's age
  const m = typeof secret === 'string' ? /^([0-9a-z]{6,12})\.([A-Za-z0-9_-]{32})$/.exec(secret) : null;
  if (!m) return null;
  const at = Number.parseInt(m[1], 36);
  return Number.isFinite(at) && at <= now ? now - at : null;
}

/** A date with what its sign-up needs. */
export interface SignupEvent {
  id: string;
  orgId: string;
  title: string;
  description: string;
  location: string;
  startsAt: string;
  endsAt: string | null;
  allDay: boolean;
  open: boolean;
  onWebsite: boolean;
  cancelled: boolean;
  capacity: number | null;
  /** The end of the last day to sign up (ISO), null: until it starts. */
  deadline: string | null;
  fields: ContactField[];
  confirmed: number;
  waiting: number;
}

const iso = (v: string | null) => (v ? new Date(v).toISOString() : null);

/** A date of the organization with its sign-up and how many have a seat or wait; null when there is none. */
export async function signupEvent(db: Db, orgId: string, id: string): Promise<SignupEvent | null> {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return null;
  const [e] = (await db.execute(sql`
    SELECT e.id, e.organization_id, e.title, e.description, e.location, e.starts_at, e.ends_at, e.all_day, e.signup_open, e.on_website,
      e.cancelled_at IS NOT NULL AS cancelled, e.signup_capacity, e.signup_deadline, e.signup_spec,
      (SELECT count(*)::int FROM event_signups s WHERE s.event_id = e.id AND s.status = 'confirmed') AS confirmed,
      (SELECT count(*)::int FROM event_signups s WHERE s.event_id = e.id AND s.status = 'waiting') AS waiting
    FROM events e WHERE e.id = ${id}::uuid AND e.organization_id = ${orgId}::uuid`)).rows as Record<string, any>[];
  if (!e) return null;
  return {
    id: e.id, orgId: e.organization_id, title: e.title, description: e.description, location: e.location,
    startsAt: iso(e.starts_at)!, endsAt: iso(e.ends_at), allDay: e.all_day, open: e.signup_open, onWebsite: e.on_website,
    cancelled: e.cancelled, capacity: e.signup_capacity, deadline: iso(e.signup_deadline),
    fields: signupFields((e.signup_spec as { fields?: unknown } | null)?.fields), confirmed: e.confirmed, waiting: e.waiting,
  };
}

/** Whether the date takes sign-ups now (business time). */
export function takesSignups(e: SignupEvent): boolean {
  return signupTakes(e, clock.now().toISOString());
}

/** What a person sends. */
export interface SignupInput { name: string; email: string; phone: string; answers: { label: string; answer: string }[]; message: string }

/**
 * Stores a sign-up as unconfirmed and gives the link's secret. Unconfirmed ones of the date whose link has ended are
 * removed on the way (nothing else needs them).
 */
export async function addSignup(db: Db, e: SignupEvent, input: SignupInput, now = Date.now()): Promise<string> { // real time: the link's age
  const secret = newSignupSecret(now);
  await db.execute(sql`DELETE FROM event_signups WHERE event_id = ${e.id}::uuid AND status = 'pending' AND signed_up_at < ${new Date(clock.now().getTime() - SIGNUP_PENDING_MS).toISOString()}::timestamptz`);
  await db.execute(sql`
    INSERT INTO event_signups (organization_id, event_id, name, email, phone, answers, message, status, token_hash, signed_up_at)
    VALUES (${e.orgId}::uuid, ${e.id}::uuid, ${input.name}, ${input.email}, ${input.phone}, ${JSON.stringify(input.answers)}::jsonb, ${input.message},
      'pending', ${signupHash(secret)}, ${clock.now().toISOString()}::timestamptz)`);
  return secret;
}

/** A sign-up as its links find it. */
export interface SignupRow { id: string; name: string; email: string; status: SignupStatus }

/** Someone who moved up from the waiting list, with their new link's secret. */
export interface MovedUp { id: string; name: string; email: string; secret: string }

async function signupBySecret(db: Db, eventId: string, secret: string): Promise<SignupRow | null> {
  const [row] = (await db.execute(sql`SELECT id, name, email, status FROM event_signups WHERE token_hash = ${signupHash(secret)} AND event_id = ${eventId}::uuid`)).rows as unknown as SignupRow[];
  return row ?? null;
}

/**
 * Seats that are free go to the waiting, first come first served (as they confirmed), each with a new link (their
 * old one ends): run inside a transaction that holds the date's row.
 */
async function fillSeats(tx: Db, eventId: string, now: number): Promise<MovedUp[]> { // real time: the new links' age
  const [e] = (await tx.execute(sql`SELECT signup_capacity FROM events WHERE id = ${eventId}::uuid`)).rows as { signup_capacity: number | null }[];
  const [{ n }] = (await tx.execute(sql`SELECT count(*)::int AS n FROM event_signups WHERE event_id = ${eventId}::uuid AND status = 'confirmed'`)).rows as { n: number }[];
  const free = e?.signup_capacity === null || e?.signup_capacity === undefined ? 1_000_000 : e.signup_capacity - n;
  if (free <= 0) return [];
  const waiting = (await tx.execute(sql`
    SELECT id, name, email FROM event_signups WHERE event_id = ${eventId}::uuid AND status = 'waiting'
    ORDER BY confirmed_at, signed_up_at, id LIMIT ${free}`)).rows as { id: string; name: string; email: string }[];
  const moved: MovedUp[] = [];
  for (const w of waiting) {
    const secret = newSignupSecret(now);
    await tx.execute(sql`UPDATE event_signups SET status = 'confirmed', token_hash = ${signupHash(secret)} WHERE id = ${w.id}::uuid`);
    moved.push({ ...w, secret });
  }
  return moved;
}

/** The date's row held until the transaction ends, so two at once never take the last seat. */
const holdEvent = (tx: Db, eventId: string) => tx.execute(sql`SELECT id FROM events WHERE id = ${eventId}::uuid FOR UPDATE`);

export type ConfirmState = 'confirmed' | 'waiting' | 'cancelled' | 'expired' | 'invalid';

/**
 * Confirms a sign-up by its link: a seat while there is one, else the waiting list. Confirming again says where it
 * stands; a link that is not one, or an unconfirmed one's that ended, says so. `place`: on the waiting list, which;
 * `fresh`: confirmed just now (not again).
 */
export async function confirmSignup(db: Db, e: SignupEvent, secret: unknown, now = Date.now()): Promise<{ state: ConfirmState; row: SignupRow | null; place: number; fresh: boolean }> { // real time: the link's age
  const age = signupSecretAge(secret, now);
  const row = age === null ? null : await signupBySecret(db, e.id, secret as string);
  if (!row) return { state: 'invalid', row: null, place: 0, fresh: false };
  if (row.status === 'pending' && (age! > SIGNUP_PENDING_MS || e.cancelled || Date.parse(e.startsAt) <= clock.now().getTime())) return { state: 'expired', row, place: 0, fresh: false };
  let state: ConfirmState = row.status === 'pending' ? 'confirmed' : row.status;
  if (row.status === 'pending') {
    state = await db.transaction(async (tx) => {
      await holdEvent(tx as unknown as Db, e.id);
      const [{ n }] = (await tx.execute(sql`SELECT count(*)::int AS n FROM event_signups WHERE event_id = ${e.id}::uuid AND status = 'confirmed'`)).rows as { n: number }[];
      const [cap] = (await tx.execute(sql`SELECT signup_capacity FROM events WHERE id = ${e.id}::uuid`)).rows as { signup_capacity: number | null }[];
      const place = signupPlace(cap?.signup_capacity ?? null, n);
      await tx.execute(sql`UPDATE event_signups SET status = ${place}, confirmed_at = ${clock.now().toISOString()}::timestamptz WHERE id = ${row.id}::uuid AND status = 'pending'`);
      return place;
    });
  }
  const fresh = row.status === 'pending';
  return { state, row: { ...row, status: state as SignupStatus }, place: state === 'waiting' ? await waitingPlace(db, e.id, row.id) : 0, fresh };
}

/** Which on the waiting list a sign-up is (1 the next to move up). */
export async function waitingPlace(db: Db, eventId: string, signupId: string): Promise<number> {
  const rows = (await db.execute(sql`SELECT id FROM event_signups WHERE event_id = ${eventId}::uuid AND status = 'waiting' ORDER BY confirmed_at, signed_up_at, id`)).rows as { id: string }[];
  return rows.findIndex((r) => r.id === signupId) + 1;
}

export type CancelState = 'cancelled' | 'closed' | 'invalid';

/**
 * Cancels a sign-up by its link (until the date begins): its seat goes to the first waiting. A link that is not one,
 * or one already cancelled, says `invalid`.
 */
export async function cancelSignup(db: Db, e: SignupEvent, secret: unknown, now = Date.now()): Promise<{ state: CancelState; row: SignupRow | null; movedUp: MovedUp[] }> { // real time: new links' age
  const row = signupSecretAge(secret, now) === null ? null : await signupBySecret(db, e.id, secret as string);
  if (!row || row.status === 'cancelled') return { state: 'invalid', row, movedUp: [] };
  if (Date.parse(e.startsAt) <= clock.now().getTime()) return { state: 'closed', row, movedUp: [] };
  const movedUp = await db.transaction(async (tx) => {
    await holdEvent(tx as unknown as Db, e.id);
    await tx.execute(sql`UPDATE event_signups SET status = 'cancelled' WHERE id = ${row.id}::uuid`);
    return e.cancelled ? [] : fillSeats(tx as unknown as Db, e.id, now);
  });
  return { state: 'cancelled', row, movedUp };
}

/** Removes a sign-up (its organizer, from the app): its seat goes to the first waiting. Null when it is not the date's. */
export async function removeSignup(db: Db, e: SignupEvent, signupId: string, now = Date.now()): Promise<MovedUp[] | null> { // real time: new links' age
  return db.transaction(async (tx) => {
    await holdEvent(tx as unknown as Db, e.id);
    const gone = (await tx.execute(sql`DELETE FROM event_signups WHERE id = ${signupId}::uuid AND event_id = ${e.id}::uuid RETURNING id`)).rows;
    if (!gone.length) return null;
    return e.cancelled || Date.parse(e.startsAt) <= clock.now().getTime() ? [] : fillSeats(tx as unknown as Db, e.id, now);
  });
}

/** After the seats changed (more of them, or none): the waiting who now have one. */
export async function seatsChanged(db: Db, e: SignupEvent, now = Date.now()): Promise<MovedUp[]> { // real time: new links' age
  if (e.cancelled || Date.parse(e.startsAt) <= clock.now().getTime()) return [];
  return db.transaction(async (tx) => {
    await holdEvent(tx as unknown as Db, e.id);
    return fillSeats(tx as unknown as Db, e.id, now);
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Texts, mails and the site's pages (in the website's language; the site's own texts say "Sie").

export const SIGNUP_TEXTS: Record<string, Record<string, string>> = {
  de: {
    signUp: 'Anmelden', heading: 'Anmeldung', phone: 'Telefon (freiwillig)', seats: 'Noch {{n}} Plätze frei', seat: 'Noch 1 Platz frei',
    full: 'Ausgebucht: Sie können sich auf die Warteliste setzen.', closed: 'Für diesen Anlass ist keine Anmeldung (mehr) möglich.', deadline: 'Anmeldeschluss: {{day}}',
    sent: 'Fast geschafft: Wir haben Ihnen eine E-Mail geschickt. Bitte bestätigen Sie die Anmeldung mit dem Link darin, innert 48 Stunden.',
    confirmTitle: 'Anmeldung bestätigen', confirmText: 'Bitte bestätigen Sie Ihre Anmeldung zu «{{title}}».', confirmButton: 'Anmeldung bestätigen',
    confirmed: 'Ihre Anmeldung ist bestätigt. Sie erhalten eine E-Mail mit den Angaben.', waiting: 'Der Anlass ist ausgebucht: Sie stehen auf der Warteliste (Platz {{n}}). Wird ein Platz frei, erhalten Sie eine E-Mail.',
    invalid: 'Dieser Link gilt nicht (mehr). Bitte melden Sie sich bei Bedarf noch einmal an.', expired: 'Dieser Link ist abgelaufen. Bitte melden Sie sich noch einmal an.',
    cancelTitle: 'Abmelden', cancelText: 'Möchten Sie Ihre Anmeldung zu «{{title}}» zurückziehen?', cancelButton: 'Abmelden', cancelled: 'Sie sind abgemeldet.',
    cancelClosed: 'Der Anlass hat schon begonnen; eine Abmeldung ist hier nicht mehr möglich.', cancelLink: 'Abmelden', back: 'Zur Website',
    mailConfirmSubject: 'Bitte bestätigen: Anmeldung zu {{title}}',
    mailConfirm: 'Guten Tag {{name}}\n\nSie haben sich zu «{{title}}» angemeldet ({{when}}). Bitte bestätigen Sie die Anmeldung innert 48 Stunden:\n\n{{link}}\n\nHaben Sie sich nicht angemeldet, können Sie diese E-Mail einfach löschen.',
    mailConfirmedSubject: 'Anmeldung bestätigt: {{title}}', mailConfirmed: 'Guten Tag {{name}}\n\nIhre Anmeldung zu «{{title}}» ist bestätigt.\n\n{{details}}\n\nFalls Sie nicht kommen können, melden Sie sich bitte hier ab:\n{{cancel}}',
    mailWaitingSubject: 'Warteliste: {{title}}', mailWaiting: 'Guten Tag {{name}}\n\n«{{title}}» ist ausgebucht. Sie stehen auf der Warteliste; wird ein Platz frei, erhalten Sie eine E-Mail.\n\n{{details}}\n\nAbmelden von der Warteliste:\n{{cancel}}',
    mailMovedSubject: 'Ein Platz ist frei: {{title}}', mailMoved: 'Guten Tag {{name}}\n\nEin Platz ist frei geworden: Sie sind jetzt für «{{title}}» angemeldet.\n\n{{details}}\n\nFalls Sie nicht kommen können, melden Sie sich bitte hier ab:\n{{cancel}}',
    when: 'Wann', where: 'Wo',
  },
  fr: {
    signUp: 'S’inscrire', heading: 'Inscription', phone: 'Téléphone (facultatif)', seats: 'Encore {{n}} places libres', seat: 'Encore 1 place libre',
    full: 'Complet : vous pouvez vous inscrire sur la liste d’attente.', closed: 'Les inscriptions ne sont pas (plus) possibles pour cet événement.', deadline: 'Délai d’inscription : {{day}}',
    sent: 'Presque terminé : nous vous avons envoyé un e-mail. Veuillez confirmer l’inscription avec le lien qu’il contient, dans les 48 heures.',
    confirmTitle: 'Confirmer l’inscription', confirmText: 'Veuillez confirmer votre inscription à « {{title}} ».', confirmButton: 'Confirmer l’inscription',
    confirmed: 'Votre inscription est confirmée. Vous recevrez un e-mail avec les détails.', waiting: 'L’événement est complet : vous êtes sur la liste d’attente (place {{n}}). Si une place se libère, vous recevrez un e-mail.',
    invalid: 'Ce lien n’est pas (plus) valable. Si nécessaire, veuillez vous inscrire à nouveau.', expired: 'Ce lien a expiré. Veuillez vous inscrire à nouveau.',
    cancelTitle: 'Se désinscrire', cancelText: 'Voulez-vous retirer votre inscription à « {{title}} » ?', cancelButton: 'Se désinscrire', cancelled: 'Vous êtes désinscrit·e.',
    cancelClosed: 'L’événement a déjà commencé ; il n’est plus possible de se désinscrire ici.', cancelLink: 'Se désinscrire', back: 'Vers le site',
    mailConfirmSubject: 'À confirmer : inscription à {{title}}',
    mailConfirm: 'Bonjour {{name}}\n\nVous vous êtes inscrit·e à « {{title}} » ({{when}}). Veuillez confirmer l’inscription dans les 48 heures :\n\n{{link}}\n\nSi vous ne vous êtes pas inscrit·e, vous pouvez simplement supprimer cet e-mail.',
    mailConfirmedSubject: 'Inscription confirmée : {{title}}', mailConfirmed: 'Bonjour {{name}}\n\nVotre inscription à « {{title}} » est confirmée.\n\n{{details}}\n\nSi vous ne pouvez pas venir, veuillez vous désinscrire ici :\n{{cancel}}',
    mailWaitingSubject: 'Liste d’attente : {{title}}', mailWaiting: 'Bonjour {{name}}\n\n« {{title}} » est complet. Vous êtes sur la liste d’attente ; si une place se libère, vous recevrez un e-mail.\n\n{{details}}\n\nSe retirer de la liste d’attente :\n{{cancel}}',
    mailMovedSubject: 'Une place s’est libérée : {{title}}', mailMoved: 'Bonjour {{name}}\n\nUne place s’est libérée : vous êtes maintenant inscrit·e à « {{title}} ».\n\n{{details}}\n\nSi vous ne pouvez pas venir, veuillez vous désinscrire ici :\n{{cancel}}',
    when: 'Quand', where: 'Où',
  },
  it: {
    signUp: 'Iscriversi', heading: 'Iscrizione', phone: 'Telefono (facoltativo)', seats: 'Ancora {{n}} posti liberi', seat: 'Ancora 1 posto libero',
    full: 'Al completo: può iscriversi alla lista d’attesa.', closed: 'Per questo evento l’iscrizione non è (più) possibile.', deadline: 'Termine d’iscrizione: {{day}}',
    sent: 'Quasi fatto: le abbiamo inviato un’e-mail. Confermi l’iscrizione con il link contenuto, entro 48 ore.',
    confirmTitle: 'Confermare l’iscrizione', confirmText: 'Confermi la sua iscrizione a «{{title}}».', confirmButton: 'Confermare l’iscrizione',
    confirmed: 'La sua iscrizione è confermata. Riceverà un’e-mail con i dettagli.', waiting: 'L’evento è al completo: è sulla lista d’attesa (posto {{n}}). Se si libera un posto, riceverà un’e-mail.',
    invalid: 'Questo link non è (più) valido. Se necessario, si iscriva di nuovo.', expired: 'Questo link è scaduto. Si iscriva di nuovo.',
    cancelTitle: 'Annullare l’iscrizione', cancelText: 'Vuole ritirare la sua iscrizione a «{{title}}»?', cancelButton: 'Annullare l’iscrizione', cancelled: 'La sua iscrizione è annullata.',
    cancelClosed: 'L’evento è già iniziato; qui non è più possibile annullare l’iscrizione.', cancelLink: 'Annullare l’iscrizione', back: 'Al sito',
    mailConfirmSubject: 'Da confermare: iscrizione a {{title}}',
    mailConfirm: 'Buongiorno {{name}}\n\nSi è iscritto/a a «{{title}}» ({{when}}). Confermi l’iscrizione entro 48 ore:\n\n{{link}}\n\nSe non si è iscritto/a, può semplicemente eliminare questa e-mail.',
    mailConfirmedSubject: 'Iscrizione confermata: {{title}}', mailConfirmed: 'Buongiorno {{name}}\n\nLa sua iscrizione a «{{title}}» è confermata.\n\n{{details}}\n\nSe non può venire, annulli l’iscrizione qui:\n{{cancel}}',
    mailWaitingSubject: 'Lista d’attesa: {{title}}', mailWaiting: 'Buongiorno {{name}}\n\n«{{title}}» è al completo. È sulla lista d’attesa; se si libera un posto, riceverà un’e-mail.\n\n{{details}}\n\nTogliersi dalla lista d’attesa:\n{{cancel}}',
    mailMovedSubject: 'Si è liberato un posto: {{title}}', mailMoved: 'Buongiorno {{name}}\n\nSi è liberato un posto: ora è iscritto/a a «{{title}}».\n\n{{details}}\n\nSe non può venire, annulli l’iscrizione qui:\n{{cancel}}',
    when: 'Quando', where: 'Dove',
  },
  en: {
    signUp: 'Sign up', heading: 'Sign-up', phone: 'Phone (optional)', seats: '{{n}} places left', seat: '1 place left',
    full: 'Fully booked: you can join the waiting list.', closed: 'Signing up for this event is not (or no longer) possible.', deadline: 'Sign up by: {{day}}',
    sent: 'Almost done: we have sent you an e-mail. Please confirm your sign-up with the link in it within 48 hours.',
    confirmTitle: 'Confirm your sign-up', confirmText: 'Please confirm your sign-up for “{{title}}”.', confirmButton: 'Confirm sign-up',
    confirmed: 'Your sign-up is confirmed. You will receive an e-mail with the details.', waiting: 'The event is fully booked: you are on the waiting list (place {{n}}). If a place comes free, you will receive an e-mail.',
    invalid: 'This link is not (or no longer) valid. If needed, please sign up again.', expired: 'This link has expired. Please sign up again.',
    cancelTitle: 'Cancel sign-up', cancelText: 'Do you want to withdraw your sign-up for “{{title}}”?', cancelButton: 'Cancel sign-up', cancelled: 'Your sign-up is cancelled.',
    cancelClosed: 'The event has already begun; cancelling here is no longer possible.', cancelLink: 'Cancel sign-up', back: 'To the website',
    mailConfirmSubject: 'Please confirm: sign-up for {{title}}',
    mailConfirm: 'Hello {{name}}\n\nYou signed up for “{{title}}” ({{when}}). Please confirm within 48 hours:\n\n{{link}}\n\nIf you did not sign up, simply delete this e-mail.',
    mailConfirmedSubject: 'Sign-up confirmed: {{title}}', mailConfirmed: 'Hello {{name}}\n\nYour sign-up for “{{title}}” is confirmed.\n\n{{details}}\n\nIf you cannot come, please cancel here:\n{{cancel}}',
    mailWaitingSubject: 'Waiting list: {{title}}', mailWaiting: 'Hello {{name}}\n\n“{{title}}” is fully booked. You are on the waiting list; if a place comes free, you will receive an e-mail.\n\n{{details}}\n\nLeave the waiting list:\n{{cancel}}',
    mailMovedSubject: 'A place came free: {{title}}', mailMoved: 'Hello {{name}}\n\nA place came free: you are now signed up for “{{title}}”.\n\n{{details}}\n\nIf you cannot come, please cancel here:\n{{cancel}}',
    when: 'When', where: 'Where',
  },
};

const textsOf = (lang: string) => SIGNUP_TEXTS[lang] ?? SIGNUP_TEXTS.en;
const fill = (s: string, vars: Record<string, string | number>) => s.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(vars[k] ?? ''));

/** The website of the organization that sign-up mails speak for: its address, language, name, contact address. */
export interface SignupSite { address: string; lang: string; title: string; replyTo: string | null; membersOnly?: boolean }

/** The organization's published website, as sign-up mails need it; null without one. */
export async function signupSiteOf(db: Db, orgId: string): Promise<SignupSite | null> {
  const [w] = (await db.execute(sql`
    SELECT w.name, w.language, coalesce(nullif(w.title, ''), o.name) AS title, w.contact_email, w.members_only,
      CASE WHEN w.own_domain_verified_at IS NOT NULL THEN w.own_domain END AS own_domain FROM websites w JOIN organizations o ON o.id = w.organization_id
    WHERE w.organization_id = ${orgId}::uuid AND w.published`)).rows as { name: string; language: string; title: string; contact_email: string | null; members_only: boolean; own_domain: string | null }[];
  const address = w ? websiteAddress(w.name, w.own_domain) : null;
  return w && address ? { address: address.replace(/\/+$/, ''), lang: w.language, title: w.title, replyTo: w.contact_email || null, membersOnly: w.members_only } : null;
}

/** A sign-up link on the site: `confirm` or `cancel`, with its secret. */
export function signupLink(site: SignupSite, eventId: string, kind: 'confirm' | 'cancel', secret: string): string {
  return `${site.address}/signup/${eventId}/${kind}?s=${encodeURIComponent(secret)}`;
}

/** The date's when and where, as a mail lists them. */
function details(e: SignupEvent, lang: string, timeZone: string): string {
  const x = textsOf(lang);
  return [`${x.when}: ${eventWhen(e.startsAt, e.endsAt, e.allDay, lang, timeZone)}`, ...(e.location ? [`${x.where}: ${e.location}`] : [])].join('\n');
}

export type SignupMailKind = 'confirm' | 'confirmed' | 'waiting' | 'moved';

/** A sign-up's mail: to confirm, confirmed, on the waiting list, moved up; from the site's name, answers to its contact address. */
export function signupMail(kind: SignupMailKind, site: SignupSite, e: SignupEvent, to: { name: string; email: string }, secret: string, timeZone: string): MailOptions {
  const x = textsOf(site.lang);
  const key = { confirm: 'mailConfirm', confirmed: 'mailConfirmed', waiting: 'mailWaiting', moved: 'mailMoved' }[kind];
  const vars = {
    name: to.name, title: e.title, when: eventWhen(e.startsAt, e.endsAt, e.allDay, site.lang, timeZone), details: details(e, site.lang, timeZone),
    link: signupLink(site, e.id, 'confirm', secret), cancel: signupLink(site, e.id, 'cancel', secret),
  };
  return {
    to: to.email, fromName: site.title, ...(site.replyTo ? { replyTo: site.replyTo } : {}),
    // Its confirm and cancel links are the person's: hidden in a test mailbox unless the address is a test one.
    personalLink: true,
    subject: `[${site.title}] ${fill(x[`${key}Subject`], vars)}`,
    text: `${fill(x[key], vars)}\n\n-- \n${site.title} · ${site.address}`,
  };
}

/** The line about seats and the deadline under a date that takes sign-ups. */
export function seatsLine(e: Pick<SignupEvent, 'capacity' | 'confirmed' | 'deadline'>, lang: string, timeZone: string): string {
  const x = textsOf(lang);
  const left = seatsLeft(e.capacity, e.confirmed);
  const parts = [left === null ? '' : left === 0 ? x.full : left === 1 ? x.seat : fill(x.seats, { n: left })];
  if (e.deadline) parts.push(fill(x.deadline, { day: dayText(e.deadline, lang, timeZone) }));
  return parts.filter(Boolean).join(' · ');
}

/** What was sent back into the form when it is drawn again. */
export interface SignupFormValues { name?: string; email?: string; phone?: string; message?: string }

/**
 * A date's page on the site: what, when, where, its text and, while it takes sign-ups, the form (no script: the
 * hidden field only bots fill in, a signed time; the questions as the contact form draws them). `state`: after
 * sending (`sent`, `failed`, `expired`).
 */
export function signupPageHtml(e: SignupEvent, o: { lang: string; base: string; timeZone: string; token: string; takes: boolean; state: string; form?: SignupFormValues }): string {
  const x = textsOf(o.lang);
  const c = CONTACT_TEXTS[o.lang] ?? CONTACT_TEXTS.en;
  const head = `<p class="when">${escapeHtml(eventWhen(e.startsAt, e.endsAt, e.allDay, o.lang, o.timeZone))}</p>${e.location ? `<p class="where">${escapeHtml(e.location)}</p>` : ''}`
    + `${e.description ? `<p>${escapeHtml(e.description).replace(/\n/g, '<br>')}</p>` : ''}`;
  if (o.state === 'sent') return `<div class="signup">${head}<p class="notice" role="status">${escapeHtml(x.sent)}</p></div>`;
  if (!o.takes) return `<div class="signup">${head}<p class="notice">${escapeHtml(x.closed)}</p></div>`;
  const notice = o.state === 'failed' || o.state === 'expired' ? `<p class="notice error" role="alert">${escapeHtml(c[o.state])}</p>` : '';
  const seats = seatsLine(e, o.lang, o.timeZone);
  const v = (k: keyof SignupFormValues) => escapeHtml(o.form?.[k] ?? '');
  return `<div class="signup">${head}${seats ? `<p class="hint">${escapeHtml(seats)}</p>` : ''}
<form class="contact" id="signup" method="post" action="${escapeHtml(`${o.base}/signup/${e.id}`)}"><h2>${escapeHtml(x.heading)}</h2>${notice}
<input type="hidden" name="t" value="${escapeHtml(o.token)}">
<p class="hp" aria-hidden="true"><label>Website <input name="website" tabindex="-1" autocomplete="off"></label></p>
<div class="row"><label>${escapeHtml(c.name)} *<input name="name" required maxlength="120" autocomplete="name" value="${v('name')}"></label>
<label>${escapeHtml(c.email)} *<input type="email" name="email" required maxlength="200" autocomplete="email" value="${v('email')}"></label></div>
<label>${escapeHtml(x.phone)}<input type="tel" name="phone" maxlength="40" autocomplete="tel" value="${v('phone')}"></label>
${e.fields.map((f, i) => contactFieldHtml(f, i + 1, c)).join('\n')}
<label>${escapeHtml(c.remarks)}<textarea name="message" rows="3" maxlength="${MAX_CONTACT_MESSAGE}">${v('message')}</textarea></label>
<button class="button" type="submit">${escapeHtml(x.signUp)}</button></form></div>`;
}

/**
 * The page a link leads to: a button that confirms or cancels (a POST, so a mail program opening links to check them
 * changes nothing), or how it went.
 */
export function signupLinkPageHtml(kind: 'confirm' | 'cancel', e: SignupEvent, o: { lang: string; base: string; timeZone: string; secret: string; done?: string; place?: number }): string {
  const x = textsOf(o.lang);
  const head = `<p class="when">${escapeHtml(eventWhen(e.startsAt, e.endsAt, e.allDay, o.lang, o.timeZone))}</p>${e.location ? `<p class="where">${escapeHtml(e.location)}</p>` : ''}`;
  const back = `<p><a href="${escapeHtml(`${o.base}/`)}">${escapeHtml(x.back)}</a></p>`;
  if (o.done) {
    const line = o.done === 'waiting' ? fill(x.waiting, { n: o.place ?? 0 }) : o.done === 'closed' ? x.cancelClosed : x[o.done] ?? x.invalid;
    const error = o.done === 'invalid' || o.done === 'expired' || o.done === 'closed';
    const cancel = kind === 'confirm' && (o.done === 'confirmed' || o.done === 'waiting')
      ? `<p><a href="${escapeHtml(`${o.base}/signup/${e.id}/cancel?s=${encodeURIComponent(o.secret)}`)}">${escapeHtml(x.cancelLink)}</a></p>` : '';
    return `<div class="signup">${head}<p class="notice${error ? ' error' : ''}" role="${error ? 'alert' : 'status'}">${escapeHtml(line)}</p>${cancel}${back}</div>`;
  }
  const ask = fill(kind === 'confirm' ? x.confirmText : x.cancelText, { title: e.title });
  return `<div class="signup">${head}<form class="contact" method="post" action="${escapeHtml(`${o.base}/signup/${e.id}/${kind}`)}"><p>${escapeHtml(ask)}</p>
<input type="hidden" name="s" value="${escapeHtml(o.secret)}">
<button class="button" type="submit">${escapeHtml(kind === 'confirm' ? x.confirmButton : x.cancelButton)}</button></form>${back}</div>`;
}

/** The title of the page a link leads to. */
export function signupLinkTitle(kind: 'confirm' | 'cancel', lang: string): string {
  const x = textsOf(lang);
  return kind === 'confirm' ? x.confirmTitle : x.cancelTitle;
}

/** The button under a date on the site that takes sign-ups. */
export function signUpLabel(lang: string): string {
  return textsOf(lang).signUp;
}
