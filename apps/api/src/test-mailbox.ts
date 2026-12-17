import type { MailOptions } from './mailer';

/**
 * The test mailbox (docs/dev/FEATURES.md "Test mailbox"), its pure part: which mails of an organization are held
 * instead of sent. A mail is an organization's when it names one (`organizationId`, or `bulk.organizationId`).
 * - Its recipients at a reserved test address (RFC 2606 / 6761: `.example`, `.test`, `.invalid`, `.localhost`,
 *   `example.com/.net/.org`) are always held, unless the instance's mail goes to a catcher anyway (dev, demo: there
 *   the Demo-Postfach reads them from Mailpit).
 * - With the organization's test mode on, all its recipients are held: nothing goes out.
 * A mail to both kinds goes to the real ones and is held for the others.
 */

const RESERVED = /(^|\.)(example|test|invalid|localhost)$|(^|\.)example\.(com|net|org)$/i;

/** The address alone, lower case, of `addr` or `Name <addr>`. */
export function addressOf(entry: string): string {
  return (/<([^>]+)>\s*$/.exec(entry)?.[1] ?? entry).trim().toLowerCase();
}

/** Whether an address can never receive mail (a reserved domain): a test person's. */
export function isTestAddress(entry: string): boolean {
  const address = addressOf(entry);
  const at = address.lastIndexOf('@');
  return at > 0 && RESERVED.test(address.slice(at + 1));
}

/** The instance sends to a catcher (no login, no bulk account: dev, demo): its test addresses land there anyway. */
export function sendsToCatcher(env: NodeJS.ProcessEnv = process.env): boolean {
  return !env.SMTP_USER && !env.BULK_SMTP_HOST;
}

/** Every recipient of a mail (To and Cc), as addresses in lower case. */
export function recipientsOf(mail: Pick<MailOptions, 'to' | 'cc'>): string[] {
  return [...(Array.isArray(mail.to) ? mail.to : [mail.to]), ...(mail.cc ?? [])].map(addressOf).filter(Boolean);
}

/**
 * Splits a mail: `held`, the mail as kept for the recipients it holds (null: none), and `send`, the mail for the
 * others (null: none left). Cc stays Cc; a mail whose To is all held but has a Cc left goes to the Cc alone.
 */
export function splitHeld(mail: MailOptions, testMode: boolean, holdTestAddresses: boolean): { held: MailOptions | null; send: MailOptions | null } {
  const holds = (entry: string) => testMode || (holdTestAddresses && isTestAddress(entry));
  const to = Array.isArray(mail.to) ? mail.to : [mail.to];
  const cc = mail.cc ?? [];
  const heldTo = to.filter(holds), heldCc = cc.filter(holds);
  if (!heldTo.length && !heldCc.length) return { held: null, send: mail };
  const held: MailOptions = { ...mail, to: heldTo.length ? heldTo : heldCc, cc: heldTo.length && heldCc.length ? heldCc : undefined };
  const restTo = to.filter((e) => !holds(e)), restCc = cc.filter((e) => !holds(e));
  if (!restTo.length && !restCc.length) return { held, send: null };
  const send: MailOptions = restTo.length
    ? { ...mail, to: Array.isArray(mail.to) ? restTo : restTo[0], cc: restCc.length ? restCc : undefined }
    : { ...mail, to: restCc, cc: undefined };
  return { held, send };
}

/** A link only its recipient may follow is shown only when every recipient is a test address, or to the recipient. */
export function linksShown(recipients: readonly string[], personalLink: boolean, viewerAddress: string | null): boolean {
  if (!personalLink) return true;
  if (recipients.every(isTestAddress)) return true;
  return !!viewerAddress && recipients.length > 0 && recipients.every((r) => r === viewerAddress.toLowerCase());
}

/**
 * The text with what would let another use the link replaced (a personal link of a real person's mail): its web
 * links, and the tokens it also gives to paste (an invitation's id, a long random code).
 */
export function withoutLinks(text: string, placeholder: string): string {
  return text
    .replace(/https?:\/\/[^\s<>"')\]]*[^\s<>"')\].,;:!?]/g, placeholder)
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, placeholder)
    .replace(/(?<![\w-])[A-Za-z0-9_-]{24,}(?![\w-])/g, placeholder);
}
