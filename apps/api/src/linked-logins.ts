import { sql } from 'drizzle-orm';
import { OPERATOR_ORG_ID } from '@apensum/shared/operator';
import type { Db } from './db.service';
import { PRODUCT } from '@apensum/shared/product';

/**
 * Linked logins (Security, docs/dev/ACCESS.md "Linked logins"): a Google or Microsoft login of another address that
 * opens an account, e.g. a private fporoli@gmail.com for ueli@acme.com. Linked by the account's own person, signed in
 * and with their password (and second step) again; one login may open the accounts of several addresses (e.g.
 * fporoli+crm@gmail.com and fporoli+club@gmail.com beside fporoli@gmail.com), each linked this way. An SSO login of the row's
 * `users.login` (logins.ts) with `linked` true; a login of the account's own address is no linked login.
 *
 * An organization decides whether its members may use them (`organizations.settings.linkedLogins` `on` / `off`, unset =
 * on for a club, off for a company; the Admin organization never): the row's organization decides, a row being one
 * organization's (users.organization_id). Switching it off removes its members' linked logins, which ends their
 * sessions through them (session token `lk`).
 */

export type LinkedLoginsPolicy = 'on' | 'off';

/** An organization's rule from its settings: set, else by its kind (a club yes, a company no). */
export function linkedLoginsOf(settings: { linkedLogins?: unknown; kind?: unknown } | null | undefined): LinkedLoginsPolicy {
  const set = settings?.linkedLogins;
  if (set === 'on' || set === 'off') return set;
  return settings?.kind === 'club' ? 'on' : 'off';
}

/** Whether every organization the person is an active member of allows linked logins (none: yes). */
export async function linkedLoginsAllowed(db: Db, userId: string): Promise<boolean> {
  const rows = (await db.execute(sql`
    SELECT o.id, o.settings->>'linkedLogins' AS "linkedLogins", o.settings->>'kind' AS kind
    FROM organization_memberships m JOIN organizations o ON o.id = m.organization_id
    WHERE m.user_id = ${userId}::uuid AND m.status = 'active' AND o.is_active`)).rows as { id: string; linkedLogins: string | null; kind: string | null }[];
  return rows.every((r) => r.id !== OPERATOR_ORG_ID && linkedLoginsOf(r) === 'on');
}

/**
 * The connector a Dex subject came through (`google`, `microsoft`, ...): Dex's `sub` is its IDTokenSubject protobuf
 * (1: the upstream user id, 2: the connector id), base64url without padding. Null for anything else (Keycloak).
 */
export function dexConnectorOf(sub: string): string | null {
  let bytes: Buffer;
  try {
    bytes = Buffer.from(sub.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  } catch {
    return null;
  }
  let i = 0;
  let connector: string | null = null;
  while (i < bytes.length) {
    const tag = bytes[i++];
    if ((tag & 7) !== 2) return null; // only length-delimited strings
    let len = 0;
    let shift = 0;
    for (;;) {
      if (i >= bytes.length || shift > 28) return null;
      const b = bytes[i++];
      len |= (b & 0x7f) << shift;
      if (!(b & 0x80)) break;
      shift += 7;
    }
    if (i + len > bytes.length) return null;
    if (tag >> 3 === 2) connector = bytes.subarray(i, i + len).toString('utf8');
    i += len;
  }
  return connector && /^[a-z0-9_-]{1,40}$/i.test(connector) ? connector : null;
}

const LINKED_MAIL: Record<string, { subject: string; text: (name: string, provider: string) => string }> = {
  en: {
    subject: `${PRODUCT.name}: a login was linked to your account`,
    text: (name, provider) => `Hello ${name}\n\nA ${provider} login was just linked to your ${PRODUCT.name} account; from now on it opens your account too.\n\nIf that was you, there is nothing to do. If not, sign in, remove it under Security and change your password.\n`,
  },
  de: {
    subject: `${PRODUCT.name}: Eine Anmeldung wurde mit Ihrem Konto verknüpft`,
    text: (name, provider) => `Grüezi ${name}\n\nSoeben wurde eine Anmeldung mit ${provider} mit Ihrem ${PRODUCT.name}-Konto verknüpft; ab jetzt öffnet sie auch Ihr Konto.\n\nWenn Sie das waren, ist nichts zu tun. Wenn nicht, melden Sie sich an, entfernen Sie sie unter Sicherheit und ändern Sie Ihr Passwort.\n`,
  },
  fr: {
    subject: `${PRODUCT.name} : une connexion a été liée à votre compte`,
    text: (name, provider) => `Bonjour ${name}\n\nUne connexion ${provider} vient d’être liée à votre compte ${PRODUCT.name} ; elle ouvre désormais aussi votre compte.\n\nSi c’était vous, il n’y a rien à faire. Sinon, connectez-vous, retirez-la sous Sécurité et changez votre mot de passe.\n`,
  },
  it: {
    subject: `${PRODUCT.name}: un accesso è stato collegato al suo account`,
    text: (name, provider) => `Buongiorno ${name}\n\nUn accesso ${provider} è appena stato collegato al suo account ${PRODUCT.name}; d’ora in poi apre anche il suo account.\n\nSe è stato lei, non c’è nulla da fare. Altrimenti acceda, lo rimuova sotto Sicurezza e cambi la password.\n`,
  },
};

/** The mail to an account's own address when a login is linked to it (never the linked login's address). */
export function linkedMail(locale: string | null, name: string, connector: string | null): { subject: string; text: string } {
  const m = LINKED_MAIL[locale ?? ''] ?? LINKED_MAIL.de;
  const provider = connector === 'google' ? 'Google' : connector === 'microsoft' ? 'Microsoft' : 'SSO';
  return { subject: m.subject, text: m.text(name.replace(/[\r\n]+/g, ' ').trim(), provider) };
}
