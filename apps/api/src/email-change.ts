import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { PRODUCT } from '@apensum/shared/product';
import { parseLogin } from './logins';

/**
 * A person's address changed by their organization (admin or HR, docs/dev/ACCESS.md "Logins"): the address is the
 * row's login, so it changes only when the new address confirms it through a link mailed there, and the old address
 * is told. The link carries a signed token (the row, a stamp of its present address, the new address, an expiry):
 * nothing is stored, and the change makes the token void (the stamp no longer matches).
 */

export const EMAIL_CHANGE_TTL_SEC = 3 * 24 * 60 * 60;

const b64url = (buf: Buffer) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s: string) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');

/** Binds a token to the address the row has now. */
export function addressStamp(email: string): string {
  return createHash('sha256').update(email.trim().toLowerCase()).digest('hex').slice(0, 16);
}

export function mintEmailChangeToken(key: Buffer, userId: string, oldEmail: string, newEmail: string, nowSec: number, ttlSec = EMAIL_CHANGE_TTL_SEC): string {
  const payload = b64url(Buffer.from(JSON.stringify({ u: userId, o: addressStamp(oldEmail), n: newEmail, e: nowSec + ttlSec })));
  return `${payload}.${b64url(createHmac('sha256', key).update(payload).digest())}`;
}

/** The token's row, stamp of the old address and new address, or null when it is malformed, forged or expired. */
export function readEmailChangeToken(key: Buffer, token: unknown, nowSec: number): { userId: string; stamp: string; email: string } | null {
  if (typeof token !== 'string' || token.length > 1024) return null;
  const [payload, sig, extra] = token.split('.');
  if (!payload || !sig || extra !== undefined) return null;
  const expected = createHmac('sha256', key).update(payload).digest();
  const given = fromB64url(sig);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const body = JSON.parse(fromB64url(payload).toString('utf8')) as { u?: unknown; o?: unknown; n?: unknown; e?: unknown };
    if (typeof body.u !== 'string' || typeof body.o !== 'string' || typeof body.n !== 'string' || typeof body.e !== 'number') return null;
    if (body.e < nowSec) return null;
    return { userId: body.u, stamp: body.o, email: body.n };
  } catch {
    return null;
  }
}

/** The page that confirms the new address: the web app renders it without signing in (main.tsx). */
export function emailChangeLink(appBaseUrl: string, token: string, locale: string): string {
  return `${appBaseUrl.replace(/\/+$/, '')}/#/email-change/${token}?lang=${encodeURIComponent(locale)}`;
}

/**
 * The row's login once it has the new address (logins.ts: the password and the second step are the address's).
 * - The new address has a password elsewhere: the row takes it.
 * - Its other rows sign in by SSO only: the row has no password (the person signs in by SSO, which proves the address).
 * - No other rows and the row has a password: the person keeps theirs.
 * - Else the person sets one on the confirmation page (`needsPassword`), for every row of the address.
 * The row's own SSO logins go (they are the old address's, and would open the new address's other rows); linked
 * ones stay. Its second step goes when the new address has one already.
 */
export function planEmailChange(rowLogin: unknown, otherLogins: unknown[]): { login: Record<string, unknown>; needsPassword: boolean } {
  const raw = rowLogin && typeof rowLogin === 'object' && !Array.isArray(rowLogin) ? { ...(rowLogin as Record<string, unknown>) } : {};
  const own = parseLogin(raw);
  const others = otherLogins.map((l) => ({ raw: l && typeof l === 'object' && !Array.isArray(l) ? (l as Record<string, unknown>) : {}, parsed: parseLogin(l) }));
  const login: Record<string, unknown> = { ...raw };
  const linked = (own.sso ?? []).filter((s) => s.linked === true);
  if (linked.length) login.sso = linked;
  else delete login.sso;
  if (others.some((o) => o.raw.twoFactor)) delete login.twoFactor;
  const otherHash = others.map((o) => o.parsed.password?.hash).find((h): h is string => typeof h === 'string' && !!h);
  if (otherHash) {
    login.password = { hash: otherHash };
    return { login, needsPassword: false };
  }
  delete login.password;
  if (others.some((o) => o.parsed.sso?.length)) return { login, needsPassword: false };
  if (others.length === 0 && own.password?.hash) {
    login.password = { hash: own.password.hash };
    return { login, needsPassword: false };
  }
  return { login, needsPassword: true };
}

const clean = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();

const CONFIRM: Record<string, { subject: string; text: (name: string, org: string, link: string) => string }> = {
  en: {
    subject: `${PRODUCT.name}: confirm your new e-mail address`,
    text: (name, org, link) => `Hello ${name}\n\n${org} wants to change the e-mail address of your ${PRODUCT.name} account to this address. Confirm it here:\n\n${link}\n\nThe link is valid for 3 days. Until you confirm, your account keeps its old address. If you did not expect this, ignore this e-mail.\n`,
  },
  de: {
    subject: `${PRODUCT.name}: neue E-Mail-Adresse bestätigen`,
    text: (name, org, link) => `Grüezi ${name}\n\n${org} möchte die E-Mail-Adresse Ihres ${PRODUCT.name}-Kontos auf diese Adresse ändern. Bestätigen Sie sie hier:\n\n${link}\n\nDer Link ist 3 Tage gültig. Bis Sie bestätigen, behält Ihr Konto die bisherige Adresse. Falls Sie das nicht erwartet haben, ignorieren Sie diese E-Mail.\n`,
  },
  fr: {
    subject: `${PRODUCT.name} : confirmez votre nouvelle adresse e-mail`,
    text: (name, org, link) => `Bonjour ${name}\n\n${org} souhaite remplacer l’adresse e-mail de votre compte ${PRODUCT.name} par cette adresse. Confirmez-la ici :\n\n${link}\n\nLe lien est valable 3 jours. Tant que vous n’avez pas confirmé, votre compte garde son ancienne adresse. Si vous ne vous y attendiez pas, ignorez cet e-mail.\n`,
  },
  it: {
    subject: `${PRODUCT.name}: confermi il suo nuovo indirizzo e-mail`,
    text: (name, org, link) => `Buongiorno ${name}\n\n${org} desidera cambiare l’indirizzo e-mail del suo account ${PRODUCT.name} con questo indirizzo. Lo confermi qui:\n\n${link}\n\nIl link è valido 3 giorni. Finché non conferma, il suo account mantiene l’indirizzo precedente. Se non se lo aspettava, ignori questa e-mail.\n`,
  },
};

const NOTICE: Record<string, { subject: string; text: (name: string, org: string, email: string) => string }> = {
  en: {
    subject: `${PRODUCT.name}: your e-mail address is being changed`,
    text: (name, org, email) => `Hello ${name}\n\n${org} asked to change the e-mail address of your ${PRODUCT.name} account to ${email}. It changes once that address confirms it through the link sent there.\n\nIf you did not expect this, please contact ${org}.\n`,
  },
  de: {
    subject: `${PRODUCT.name}: Ihre E-Mail-Adresse wird geändert`,
    text: (name, org, email) => `Grüezi ${name}\n\n${org} möchte die E-Mail-Adresse Ihres ${PRODUCT.name}-Kontos auf ${email} ändern. Sie ändert sich, sobald diese Adresse es über den dorthin gesandten Link bestätigt.\n\nFalls Sie das nicht erwartet haben, wenden Sie sich bitte an ${org}.\n`,
  },
  fr: {
    subject: `${PRODUCT.name} : votre adresse e-mail va changer`,
    text: (name, org, email) => `Bonjour ${name}\n\n${org} a demandé de remplacer l’adresse e-mail de votre compte ${PRODUCT.name} par ${email}. Elle change dès que cette adresse le confirme par le lien qui lui a été envoyé.\n\nSi vous ne vous y attendiez pas, veuillez contacter ${org}.\n`,
  },
  it: {
    subject: `${PRODUCT.name}: il suo indirizzo e-mail sta per cambiare`,
    text: (name, org, email) => `Buongiorno ${name}\n\n${org} ha chiesto di cambiare l’indirizzo e-mail del suo account ${PRODUCT.name} in ${email}. Cambia non appena quell’indirizzo lo conferma tramite il link inviato.\n\nSe non se lo aspettava, contatti ${org}.\n`,
  },
};

/** To the new address: the link that confirms it. */
export function emailChangeMail(locale: string, name: string, org: string, link: string): { subject: string; text: string } {
  const m = CONFIRM[locale] ?? CONFIRM.en;
  return { subject: m.subject, text: m.text(clean(name), clean(org), link) };
}

/** To the old address: that the organization asked for the change, and to which address. */
export function emailChangeNotice(locale: string, name: string, org: string, email: string): { subject: string; text: string } {
  const m = NOTICE[locale] ?? NOTICE.en;
  return { subject: m.subject, text: m.text(clean(name), clean(org), clean(email)) };
}
