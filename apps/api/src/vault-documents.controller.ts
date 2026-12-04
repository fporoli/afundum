import { Body, Controller, Get, Param, Post, Put, Query, Req } from '@nestjs/common';
import { isWrappedKey } from '@apensum/shared/vault';
import { DbService, type Db } from './db.service';
import { callerUserId, canSeeUserData, isOrgMember } from './access';
import type { AuthenticatedRequest } from './jwt.guard';
import { AuditService } from './audit.service';
import { VaultGroupsService } from './vault-groups.service';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const b64 = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max && /^[A-Za-z0-9+/]+={0,2}$/.test(v);

/**
 * Confidential documents' keys (docs/VAULT.md "Confidential documents"): whom a new one is encrypted for, the caller's
 * way to a document's key, and what the caller's unlocked browser hands on (new groups, new group members, a document
 * to the person it is about). Only public keys and wrapped copies pass here. Every route checks the caller.
 */
@Controller('organizations/:orgId/vault/confidential')
export class VaultDocumentsController {
  constructor(
    private readonly dbService: DbService,
    private readonly groups: VaultGroupsService = new VaultGroupsService(),
    private readonly audit?: AuditService,
  ) {}

  private async member(orgId: string, req: AuthenticatedRequest): Promise<{ db: Db; userId: string } | null> {
    const db = this.dbService.getDb();
    if (!db || !UUID.test(orgId)) return null;
    const userId = req.user ? await callerUserId(db, req.user) : null;
    if (!userId || !(await isOrgMember(db, orgId, userId))) return null;
    return { db, userId };
  }

  /**
   * The public keys a confidential document about `person` is encrypted for (`forPerson`: they may see it; `group`:
   * `department` = their department's key, `org` = HR's). For whoever may upload for that person: themselves, or
   * someone who sees their absences or personnel file.
   */
  @Get('recipients')
  async recipients(@Param('orgId') orgId: string, @Query('person') personParam: string, @Query('forPerson') forPerson: string, @Query('group') group: string, @Req() req: AuthenticatedRequest) {
    const a = await this.member(orgId, req);
    // `me`: the caller (their own absence).
    const person = a && personParam === 'me' ? a.userId : personParam;
    if (!a || !UUID.test(person ?? '') || !(await isOrgMember(a.db, orgId, person))) return { ok: false, error: 'forbidden' };
    if (person !== a.userId && !(await canSeeUserData(a.db, orgId, a.userId, 'nav.absences', person)) && !(await canSeeUserData(a.db, orgId, a.userId, 'section.people.documents', person))) {
      return { ok: false, error: 'forbidden' };
    }
    const r = await this.groups.recipients(a.db, orgId, person, { forPerson: forPerson !== '0', group: group === 'org' ? 'org' : 'department' });
    if (!r.groups.length) return { ok: false, error: 'confidential-unavailable' };
    return { ok: true, users: r.users, groups: r.groups };
  }

  /** The caller's way to a confidential document's key (their copy, or a group's); none when they hold neither. */
  @Get('documents/:documentId/key')
  async key(@Param('orgId') orgId: string, @Param('documentId') documentId: string, @Req() req: AuthenticatedRequest) {
    const a = await this.member(orgId, req);
    if (!a) return { ok: false, error: 'forbidden' };
    const key = await this.groups.keyFor(a.db, orgId, documentId, a.userId);
    return key ? { ok: true, ...key } : { ok: false, error: 'no-object-key' };
  }

  /** What the caller's unlocked browser can do for others (groups to make, keys to hand on). */
  @Get('pending')
  async pending(@Param('orgId') orgId: string, @Req() req: AuthenticatedRequest) {
    const a = await this.member(orgId, req);
    if (!a) return { ok: true, create: [], members: [], documents: [] };
    return { ok: true, ...(await this.groups.pending(a.db, orgId, a.userId)) };
  }

  /** Makes a group key (made in the browser); the caller must be allowed to hold it. */
  @Post('groups')
  async createGroup(@Param('orgId') orgId: string, @Body() body: { departmentId?: unknown; publicKey?: unknown; sealedPrivateKey?: unknown; wrappedKey?: unknown }, @Req() req: AuthenticatedRequest) {
    const a = await this.member(orgId, req);
    if (!a) return { ok: false, error: 'forbidden' };
    const departmentId = body?.departmentId == null ? null : String(body.departmentId);
    if (departmentId !== null && !UUID.test(departmentId)) return { ok: false, error: 'not-found' };
    if (!b64(body?.publicKey, 1024) || !b64(body?.sealedPrivateKey, 8192) || !isWrappedKey(body?.wrappedKey)) return { ok: false, error: 'invalid-keys' };
    if (!(await this.groups.eligible(a.db, orgId, a.userId, departmentId))) return { ok: false, error: 'forbidden' };
    if (!(await this.groups.departmentInOrg(a.db, orgId, departmentId))) return { ok: false, error: 'not-found' };
    const made = await this.groups.createGroup(a.db, orgId, departmentId, { publicKey: body.publicKey as string, sealedPrivateKey: body.sealedPrivateKey as string, wrappedKey: body.wrappedKey as string }, a.userId);
    if (made) void this.audit?.record(orgId, a.userId, 'vault.group-created', 'department', departmentId ?? orgId).catch(() => {});
    return made ? { ok: true } : { ok: false, error: 'group-exists' };
  }

  /** Hands a group's access key to someone who may hold it and has set up encryption; the caller holds it. */
  @Put('groups/:groupId/members/:userId')
  async addMember(@Param('orgId') orgId: string, @Param('groupId') groupId: string, @Param('userId') target: string, @Body() body: { wrappedKey?: unknown }, @Req() req: AuthenticatedRequest) {
    const a = await this.member(orgId, req);
    if (!a) return { ok: false, error: 'forbidden' };
    const g = await this.groups.groupById(a.db, orgId, groupId);
    if (!g || !UUID.test(target)) return { ok: false, error: 'not-found' };
    if (!isWrappedKey(body?.wrappedKey)) return { ok: false, error: 'invalid-key' };
    if (!(await this.groups.isMember(a.db, g.id, a.userId)) || !(await this.groups.eligible(a.db, orgId, a.userId, g.department_id))) return { ok: false, error: 'no-object-key' };
    if (!(await isOrgMember(a.db, orgId, target)) || !(await this.groups.eligible(a.db, orgId, target, g.department_id))) return { ok: false, error: 'forbidden' };
    if (await this.groups.isMember(a.db, g.id, target)) return { ok: false, error: 'already-holder' };
    await this.groups.addMember(a.db, g.id, target, body.wrappedKey as string, a.userId);
    return { ok: true };
  }

  /** Hands a confidential document's key to the person it is about (once they have set up encryption); the caller can open it. */
  @Put('documents/:documentId/keys/:userId')
  async grantDocument(@Param('orgId') orgId: string, @Param('documentId') documentId: string, @Param('userId') target: string, @Body() body: { wrappedKey?: unknown }, @Req() req: AuthenticatedRequest) {
    const a = await this.member(orgId, req);
    if (!a) return { ok: false, error: 'forbidden' };
    if (!isWrappedKey(body?.wrappedKey) || !UUID.test(target)) return { ok: false, error: 'invalid-key' };
    const doc = await this.groups.documentPerson(a.db, orgId, documentId);
    if (!doc.confidential || doc.personId !== target.toLowerCase()) return { ok: false, error: 'forbidden' };
    if (!(await this.groups.keyFor(a.db, orgId, documentId, a.userId))) return { ok: false, error: 'no-object-key' };
    if (await this.groups.hasDocumentKey(a.db, documentId, target)) return { ok: false, error: 'already-holder' };
    await this.groups.grantDocument(a.db, orgId, documentId, target, body.wrappedKey as string, a.userId);
    return { ok: true };
  }
}
