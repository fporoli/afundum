/**
 * The limits the organizations' bulk mail goes out within (mail-outbox.service.ts, docs/dev/FEATURES.md "Mail
 * sending"): pure, so they are tested without a database.
 *
 * - Over the instance's sender (`shared`): per organization and 24 hours `MAIL_BULK_PER_DAY_ORG` (default 100; the
 *   operator sets another for one organization), for the whole instance `MAIL_BULK_PER_DAY` (default 300 when the bulk
 *   mail shares the instance's mailbox, none with its own account `BULK_SMTP_HOST`, whose provider has its own quota).
 * - Over an organization's own account (`own`): its own limit (default 500), nothing of the instance's.
 * - Each turn sends at most `MAIL_BULK_PER_RUN` (default 20), so a mailbox is not flooded in one minute.
 * - An instance whose mail goes to a catcher (no `SMTP_USER`, no bulk account: dev, demo) has no limits.
 * A mail counts once per recipient (To and Cc), as mail providers count it.
 */

export interface MailLimits {
  /** Per organization and 24 hours over the instance's sender; null: none. */
  orgPerDay: number | null;
  /** For the whole instance and 24 hours over its sender; null: none. */
  instancePerDay: number | null;
  /** Mails per turn of the job. */
  perRun: number;
}

export const DEFAULT_ORG_PER_DAY = 100;
export const DEFAULT_INSTANCE_PER_DAY = 300;
export const DEFAULT_OWN_PER_DAY = 500;
export const DEFAULT_PER_RUN = 20;

function count(raw: string | undefined, fallback: number | null): number | null {
  const v = (raw ?? '').trim().toLowerCase();
  if (!v) return fallback;
  if (v === 'off' || v === 'none') return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
}

export function mailLimits(env: NodeJS.ProcessEnv = process.env): MailLimits {
  const bulkAccount = !!env.BULK_SMTP_HOST;
  const catcher = !bulkAccount && !env.SMTP_USER;
  return {
    orgPerDay: catcher ? null : count(env.MAIL_BULK_PER_DAY_ORG, DEFAULT_ORG_PER_DAY),
    instancePerDay: catcher ? null : count(env.MAIL_BULK_PER_DAY, bulkAccount ? null : DEFAULT_INSTANCE_PER_DAY),
    perRun: Math.max(1, count(env.MAIL_BULK_PER_RUN, DEFAULT_PER_RUN) ?? DEFAULT_PER_RUN),
  };
}

/** An organization's settings that bear on its limits (organization_mail). */
export interface OrgMailLimits {
  /** The operator's limit over the instance's sender (null: the instance's default). */
  sharedDailyLimit: number | null;
  /** Its own account is used for its bulk mail. */
  useOwn: boolean;
  /** Its own limit over its own account (null: the default). */
  ownDailyLimit: number | null;
}

/** An organization's limit per 24 hours on a channel (null: none). */
export function dailyLimitOf(channel: 'shared' | 'own', org: OrgMailLimits | undefined, limits: MailLimits): number | null {
  if (channel === 'own') return org?.ownDailyLimit ?? DEFAULT_OWN_PER_DAY;
  if (org?.sharedDailyLimit != null) return limits.orgPerDay === null ? null : org.sharedDailyLimit;
  return limits.orgPerDay;
}

export interface QueuedMail {
  id: string;
  organizationId: string;
  channel: 'shared' | 'own';
  recipients: number;
}

/**
 * Which of the waiting mails (oldest first) go out this turn: each while its organization's limit on its channel, and
 * for the shared sender the instance's, have room for all its recipients; at most `perRun`. A mail with more recipients
 * than a whole day allows goes alone, once nothing of its organization was sent in the last 24 hours (else it would wait
 * for ever). What does not fit waits for the next turn.
 */
export function pickToSend(
  waiting: QueuedMail[],
  used: { byOrg: Map<string, { shared: number; own: number }>; instanceShared: number },
  orgs: Map<string, OrgMailLimits>,
  limits: MailLimits,
): string[] {
  const byOrg = new Map([...used.byOrg].map(([k, v]) => [k, { ...v }]));
  let instance = used.instanceShared;
  const picked: string[] = [];
  for (const m of waiting) {
    if (picked.length >= limits.perRun) break;
    const mine = byOrg.get(m.organizationId) ?? { shared: 0, own: 0 };
    const limit = dailyLimitOf(m.channel, orgs.get(m.organizationId), limits);
    const sentToday = mine[m.channel];
    if (limit !== null && sentToday + m.recipients > limit && !(sentToday === 0 && limit > 0)) continue;
    if (m.channel === 'shared' && limits.instancePerDay !== null && instance + m.recipients > limits.instancePerDay && instance > 0) continue;
    picked.push(m.id);
    mine[m.channel] += m.recipients;
    byOrg.set(m.organizationId, mine);
    if (m.channel === 'shared') instance += m.recipients;
  }
  return picked;
}

/** The pause before the next try of a temporarily refused mail (5 minutes, then longer); null: given up. */
export function retryDelayMs(attempts: number): number | null {
  const steps = [5, 30, 120, 360, 720];
  return attempts >= 1 && attempts <= steps.length ? steps[attempts - 1] * 60_000 : null;
}
