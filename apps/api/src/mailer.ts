import nodemailer from 'nodemailer';

/**
 * SMTP sender: works unauthenticated against a local catcher (Mailpit/MailHog,
 * the `local`/`dev` compose profiles) and — once SMTP_USER/SMTP_PASSWORD are
 * set — against a real relay too (nodemailer negotiates STARTTLS/AUTH itself;
 * set SMTP_SECURE=true for implicit-TLS relays, typically port 465).
 * All sends should stay fire-and-forget from request handlers so a
 * misconfigured or unreachable relay never breaks the API.
 */

export interface MailOptions {
  /** One address, or several who see each other (a written e-mail with Cc). */
  to: string | string[];
  /** Copies, seen by everyone (a written e-mail's Cc). */
  cc?: string[];
  subject: string;
  text: string;
  from?: string;
  /** A name shown as the sender with the app's own address (a club's name on its mails to members); ignored with `from`. */
  fromName?: string;
  /** Where answers go, e.g. the colleague who forwarded something (the sender stays the app). */
  replyTo?: string;
  /** An HTML part next to the text (news mails). */
  html?: string;
  /** Extra headers, e.g. List-Unsubscribe. */
  headers?: Record<string, string>;
  /** Files sent with it (e.g. a customer invoice's PDF). */
  attachments?: { filename: string; content: Buffer; contentType?: string }[];
  /** A calendar invitation, cancellation or answer (iTIP), as the text/calendar part calendars act on (Termine). */
  icalEvent?: { method: 'REQUEST' | 'CANCEL' | 'REPLY'; content: string };
  /**
   * An organization's bulk mail (a club mailing, bills, news to everyone, Termine invitations): it waits in the outbox
   * and goes out within the limits (mail-outbox.service.ts, docs/dev/FEATURES.md "Mail sending"); `sendMail` then
   * resolves once it is queued. `shared`: always over the instance's sender, never the organization's own account
   * (Termine invitations, whose answers come back to the instance's address).
   */
  bulk?: { organizationId: string; shared?: boolean };
  /**
   * The organization a mail (not `bulk`, which names its own) is about: an invitation, a Flow's mail, a reminder. Its
   * mails to test addresses, and all of them in its test mode, are held in its test mailbox instead of sent
   * (test-mailbox.ts). Sign-in mails (verification, password, linked logins) and the operator's name none: they belong
   * to a person or to the instance, not to an organization.
   */
  organizationId?: string;
  /** It carries a link only its recipient may follow (an invitation, a helper's link): hidden in the test mailbox for a real address. */
  personalLink?: boolean;
  /** Sent as it is, never held (the test mailbox's "send for real"). */
  release?: boolean;
}

/**
 * Where an organization's mails are held (the test mailbox, registered at the API's start): it keeps what it holds
 * and gives back the mail for the recipients left, or null when none is left.
 */
type HeldMailHandler = (organizationId: string, options: MailOptions) => Promise<MailOptions | null>;
let heldMailHandler: HeldMailHandler | null = null;
export function setHeldMailHandler(handler: HeldMailHandler | null): void {
  heldMailHandler = handler;
}

/** What takes the organizations' bulk mail (the outbox, registered at the API's start); none: sent at once. */
type BulkHandler = (options: MailOptions & { bulk: NonNullable<MailOptions['bulk']> }) => Promise<void>;
let bulkHandler: BulkHandler | null = null;
export function setBulkMailHandler(handler: BulkHandler | null): void {
  bulkHandler = handler;
}

/** How a mail of an organization ended: sent, or failed for good with its short code (mailErrorCode). */
export type SentOutcome = { ok: true } | { ok: false; error: string };

/**
 * What keeps the record of an organization's sent mails (sent-mail.service.ts, registered at the API's start): told of
 * every mail that went out or failed for good, sent at once (`bulk` false) or through the outbox (`bulk` true).
 */
type SentMailHandler = (organizationId: string, options: MailOptions, outcome: SentOutcome, bulk: boolean) => Promise<void>;
let sentMailHandler: SentMailHandler | null = null;
export function setSentMailHandler(handler: SentMailHandler | null): void {
  sentMailHandler = handler;
}

/** Tells the record of a sent mail; best effort, never fails the sending. */
export function recordSent(organizationId: string, options: MailOptions, outcome: SentOutcome, bulk: boolean): void {
  if (sentMailHandler) void sentMailHandler(organizationId, options, outcome, bulk).catch(() => {});
}

export interface SmtpConfig {
  host: string;
  port: number;
  from: string;
  secure: boolean;
  auth?: { user: string; pass: string };
}

/**
 * The account the organizations' bulk mail goes out through over the instance's sender: `BULK_SMTP_*` (e.g. Amazon SES
 * in Zurich), else the instance's own (`SMTP_*`). Its own sender address (`BULK_SMTP_FROM`), else the instance's.
 */
export function bulkSmtpConfig(): SmtpConfig {
  const host = process.env.BULK_SMTP_HOST || '';
  if (!host) return smtpConfig();
  const user = process.env.BULK_SMTP_USER || undefined;
  const pass = process.env.BULK_SMTP_PASSWORD || undefined;
  return {
    host,
    port: Number(process.env.BULK_SMTP_PORT) || 587,
    from: process.env.BULK_SMTP_FROM || smtpConfig().from,
    secure: process.env.BULK_SMTP_SECURE === 'true',
    auth: user && pass ? { user, pass } : undefined,
  };
}

export function smtpConfig(): SmtpConfig {
  // `||`, not `??`: compose passes unset vars through as empty strings
  // (`${SMTP_HOST:-}`), which are defined-but-falsy, not null/undefined.
  const user = process.env.SMTP_USER || undefined;
  const pass = process.env.SMTP_PASSWORD || undefined;
  return {
    host: process.env.SMTP_HOST || 'localhost',
    port: Number(process.env.SMTP_PORT) || 1025,
    from: process.env.SMTP_FROM || 'worktime@localhost',
    secure: process.env.SMTP_SECURE === 'true',
    auth: user && pass ? { user, pass } : undefined,
  };
}

/**
 * The relay as last seen: by the startup check (verifySmtp) and every send since. Public in
 * GET health without any detail; the reason is only logged.
 */
export type SmtpStatus = 'unknown' | 'ok' | 'failed';
let smtpStatus: SmtpStatus = 'unknown';
export const lastSmtpStatus = (): SmtpStatus => smtpStatus;

/** The relay's error without anything secret: nodemailer messages name the response, not the password. */
function describe(err: unknown): string {
  const e = err as { code?: string; responseCode?: number; message?: string };
  return [e?.code, e?.responseCode, String(e?.message ?? err).replace(/\s+/g, ' ').slice(0, 300)].filter(Boolean).join(' ');
}

function transportFor(config: SmtpConfig, timeoutMs: number) {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: config.auth,
    connectionTimeout: timeoutMs,
    greetingTimeout: timeoutMs,
    socketTimeout: timeoutMs,
    // Local catchers rarely present a real cert; only demand one once real credentials are in play.
    tls: { rejectUnauthorized: !!config.auth },
  });
}

/** Startup check: connects and logs in (no mail sent), logs the outcome once. */
export async function verifySmtp(timeoutMs = 10_000): Promise<SmtpStatus> {
  const config = smtpConfig();
  const transport = transportFor(config, timeoutMs);
  try {
    await transport.verify();
    smtpStatus = 'ok';
    // eslint-disable-next-line no-console
    console.log(`SMTP ok: ${config.host}:${config.port}${config.auth ? ` as ${config.auth.user}` : ' (no login)'}`);
  } catch (err) {
    smtpStatus = 'failed';
    // eslint-disable-next-line no-console
    console.warn(`WARNING: SMTP ${config.host}:${config.port} not usable, mails will fail: ${describe(err)}`);
  } finally {
    transport.close();
  }
  return smtpStatus;
}

/** Checks that an account takes its credentials (connects and logs in, sends nothing); null when it does, else the error's code. */
export async function verifyAccount(config: SmtpConfig, timeoutMs = 10_000): Promise<string | null> {
  const transport = transportFor(config, timeoutMs);
  try {
    await transport.verify();
    return null;
  } catch (err) {
    return mailErrorCode(err);
  } finally {
    transport.close();
  }
}

/**
 * The sender: `from` as given, else the configured address with `fromName` as its name (the address alone taken out of
 * a configured `"Name" <address>`), else the configured one.
 */
export function senderOf(options: Pick<MailOptions, 'from' | 'fromName'>, configured: string): string | { name: string; address: string } {
  if (options.from) return options.from;
  const name = options.fromName?.replace(/[\r\n"<>]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!name) return configured;
  return { name, address: /<([^>]+)>/.exec(configured)?.[1]?.trim() ?? configured.trim() };
}

/** The domains of the demo seeds' addresses (acme.com, social.com, globx.com, example.ch/com and any `*.example`). */
const DEMO_MAIL_DOMAIN = /^(acme\.com|social\.com|globx\.com|example\.(ch|com)|[a-z0-9-]+\.example)$/i;

/**
 * Where a mail to a demo seed's address goes (docs/OPERATIONS.md `MAIL_REDIRECT`): with the rule set, e.g.
 * `info+dev+{local}+{company}@example.org`, an address of a demo domain becomes the rule with `{local}` its part before
 * the @ and `{company}` the domain's first label (`admin@acme.com` -> `info+dev+admin+acme@example.org`); any other
 * address, and every address without the rule, stays. A "Name <address>" keeps its name. Logins are unchanged: only
 * where the mail goes.
 */
export function redirectedAddress(address: string, rule: string | undefined = process.env.MAIL_REDIRECT): string {
  const target = rule?.trim();
  if (!target) return address;
  const swap = (addr: string): string => {
    const at = addr.lastIndexOf('@');
    if (at < 1) return addr;
    const local = addr.slice(0, at).trim(), domain = addr.slice(at + 1).trim().toLowerCase();
    if (!DEMO_MAIL_DOMAIN.test(domain)) return addr;
    return target.replace(/\{local\}/g, local.toLowerCase()).replace(/\{company\}/g, domain.split('.')[0]);
  };
  const named = /^(.*)<([^>]+)>\s*$/.exec(address);
  return named ? `${named[1]}<${swap(named[2])}>` : swap(address);
}

/**
 * For a mail an organization sends some other way (a person's own mailbox, the sales module): what the test mailbox
 * holds of it is kept there; answers the mail for the recipients left, or null when none is left.
 */
export async function holdForTestMailbox(organizationId: string, options: MailOptions): Promise<MailOptions | null> {
  return heldMailHandler ? heldMailHandler(organizationId, options) : options;
}

export async function sendMail(options: MailOptions, timeoutMs = 5000): Promise<void> {
  const orgId = options.bulk?.organizationId ?? options.organizationId;
  if (orgId && heldMailHandler && !options.release) {
    const rest = await heldMailHandler(orgId, options);
    if (!rest) return;
    options = rest;
  }
  if (options.bulk && bulkHandler) return bulkHandler(options as MailOptions & { bulk: NonNullable<MailOptions['bulk']> });
  if (!orgId) return sendMailVia(smtpConfig(), options, timeoutMs);
  try {
    await sendMailVia(smtpConfig(), options, timeoutMs);
  } catch (err) {
    recordSent(orgId, options, { ok: false, error: mailErrorCode(err) }, false);
    throw err;
  }
  recordSent(orgId, options, { ok: true }, false);
}

/**
 * Sends one mail through the account given (the instance's, the bulk one, an organization's own). `reportStatus`:
 * whether the outcome is the instance's relay status in GET health (not for an organization's own account).
 */
export async function sendMailVia(config: SmtpConfig, options: MailOptions, timeoutMs = 5000, reportStatus = true): Promise<void> {
  const transport = transportFor(config, timeoutMs);
  try {
    await transport.sendMail({
      from: senderOf(options, config.from),
      to: Array.isArray(options.to) ? options.to.map((a) => redirectedAddress(a)) : redirectedAddress(options.to),
      ...(options.cc?.length ? { cc: options.cc.map((a) => redirectedAddress(a)) } : {}),
      subject: options.subject,
      text: options.text,
      html: options.html,
      headers: options.headers,
      replyTo: options.replyTo,
      ...(options.attachments?.length ? { attachments: options.attachments } : {}),
      ...(options.icalEvent ? { icalEvent: { method: options.icalEvent.method, filename: 'invite.ics', content: options.icalEvent.content } } : {}),
    });
    if (reportStatus) smtpStatus = 'ok';
  } catch (err) {
    if (reportStatus) smtpStatus = 'failed';
    // eslint-disable-next-line no-console
    console.warn(`Mail "${options.subject.slice(0, 60)}" via ${config.host}:${config.port} failed: ${describe(err)}`);
    throw err;
  } finally {
    transport.close();
  }
}

/** Whether a failed send is worth another try: the server's temporary refusals (4xx, a limit reached) and network trouble. */
export function isTemporaryMailError(err: unknown): boolean {
  const e = err as { responseCode?: number; code?: string };
  if (typeof e?.responseCode === 'number') return e.responseCode >= 400 && e.responseCode < 500;
  return ['ETIMEDOUT', 'ECONNECTION', 'ECONNRESET', 'ECONNREFUSED', 'ESOCKET', 'EDNS', 'ENOTFOUND', 'EAI_AGAIN'].includes(String(e?.code ?? ''));
}

/** A failure's short code for the outbox (no text the server wrote: it may name addresses). */
export function mailErrorCode(err: unknown): string {
  const e = err as { responseCode?: number; code?: string };
  return [e?.code, e?.responseCode].filter(Boolean).join(' ').slice(0, 60) || 'error';
}
