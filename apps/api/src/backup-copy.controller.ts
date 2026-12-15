import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DbService, runInOrg } from './db.service';
import { Public, type AuthenticatedRequest } from './jwt.guard';
import { callerUserId, isOrgOwner } from './access';
import { users } from './db/schema';
import { issueSession } from './auth.controller';
import { AuditService } from './audit.service';
import { copyLoginPrivateKey, copyLoginPublicKey, copyState, mintTicket, parseCopyState, readTicket, UsedTickets, type CopyState } from './backup-copy';

/** The copy instance this one hands tickets for (`COPY_API_URL`, `COPY_WEB_URL`), when it has the key. */
function copyTarget(): { api: string; web: string } | null {
  const api = process.env.COPY_API_URL?.trim().replace(/\/+$/, '');
  const web = process.env.COPY_WEB_URL?.trim().replace(/\/+$/, '');
  if (!api || !web || !/^https?:\/\//.test(api) || !/^https?:\/\//.test(web) || !copyLoginPrivateKey()) return null;
  return { api, web };
}

let remote: { at: number; state: CopyState | null } | null = null;

/** What the copy instance holds now (asked over HTTP, cached a minute; unreachable = nothing). */
async function remoteCopyState(api: string, now = Date.now()): Promise<CopyState | null> { // real time: a cache
  if (remote && now - remote.at < 60_000) return remote.state;
  const state = await fetch(`${api}/copy/info`, { signal: AbortSignal.timeout(5000) })
    .then((r) => (r.ok ? r.json() : null))
    .then((d: { copy?: boolean; organizationId?: unknown; stamp?: unknown; until?: unknown } | null) =>
      d?.copy ? parseCopyState({ organization: d.organizationId, stamp: d.stamp, until: d.until }) : null)
    .catch(() => null);
  remote = { at: now, state };
  return state;
}

/**
 * The copy of one organization (backup-copy.ts): on the instance the backup came from, its owners see whether the
 * copy holds their organization and get a ticket into it; on the copy, `copy/info` says what it holds and
 * `auth/copy-login` turns a ticket into a session.
 */
@Controller()
export class BackupCopyController {
  private readonly used = new UsedTickets();

  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService,
  ) {}

  /** Public, on the copy: what it holds (the organization's id, the backup's stamp, until when), else copy false. */
  @Public()
  @Get('copy/info')
  async info() {
    const state = await copyState(this.db.getDb());
    if (!state) return { copy: false };
    return { copy: true, organizationId: state.organizationId, stamp: state.stamp, until: state.until };
  }

  /** Public, on the copy: a ticket from the source instance opens a session of the same person here. */
  @Public()
  @Post('auth/copy-login')
  async copyLogin(@Body() body: { ticket?: unknown }) {
    const db = this.db.getDb();
    if (!db) return { ok: true, offline: true };
    const state = await copyState(db);
    const key = copyLoginPublicKey();
    if (!state || !key) return { ok: false, error: 'copy-login-off' };
    const nowSec = Math.floor(Date.now() / 1000); // real time: tickets
    if (Date.parse(state.until) <= nowSec * 1000) return { ok: false, error: 'copy-expired' };
    const ticket = readTicket(key, body?.ticket, nowSec);
    if (!ticket || ticket.org !== state.organizationId) return { ok: false, error: 'copy-ticket-invalid' };
    if (!this.used.take(ticket.jti, ticket.exp, nowSec)) return { ok: false, error: 'copy-ticket-invalid' };
    const [user] = await db
      .select({ id: users.id, email: users.email, display_name: users.display_name, status: users.status, organization_id: users.organization_id })
      .from(users)
      .where(eq(users.id, ticket.sub));
    // Not in the backup (a member since), or not active then.
    if (!user || user.organization_id !== state.organizationId || user.status !== 'active') return { ok: false, error: 'copy-not-member' };
    return { ok: true, ...(await issueSession(db, user)) };
  }

  /** On the source instance: whether the copy holds this organization, for its owners. */
  @Get('organizations/:orgId/backup-copy')
  async status(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const target = copyTarget();
    const owner = await runInOrg(this.db, orgId, async (db) => {
      const callerId = req.user ? await callerUserId(db, req.user) : null;
      return !!callerId && (await isOrgOwner(db, orgId, callerId));
    });
    if (!owner) return { owner: false, configured: false, open: false };
    if (!target) return { owner: true, configured: false, open: false };
    const state = await remoteCopyState(target.api);
    if (!state || state.organizationId !== orgId) return { owner: true, configured: true, open: false };
    return { owner: true, configured: true, open: true, stamp: state.stamp, until: state.until };
  }

  /** On the source instance: a ticket into the copy for the calling owner (a minute, once), as a link. */
  @Post('organizations/:orgId/backup-copy/ticket')
  async ticket(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const target = copyTarget();
    const key = copyLoginPrivateKey();
    const result = await runInOrg(this.db, orgId, async (db) => {
      const callerId = req.user ? await callerUserId(db, req.user) : null;
      if (!callerId || !(await isOrgOwner(db, orgId, callerId))) return { ok: false as const, error: 'forbidden' };
      if (!target || !key) return { ok: false as const, error: 'copy-login-off' };
      const state = await remoteCopyState(target.api);
      if (!state || state.organizationId !== orgId) return { ok: false as const, error: 'copy-not-open' };
      const ticket = mintTicket(key, callerId, orgId, Math.floor(Date.now() / 1000)); // real time: tickets
      void this.audit.record(orgId, callerId, 'backup-copy.open', 'organization', orgId).catch(() => {});
      // In the fragment: never sent to a server, so in no log.
      return { ok: true as const, url: `${target.web}/#copy-login=${ticket}` };
    });
    return result ?? { ok: false, error: 'forbidden' };
  }
}
