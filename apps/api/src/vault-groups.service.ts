import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { isWrappedKey, type DocumentLock } from '@apensum/shared/vault';
import type { Db } from './db.service';
import { reachesAll } from './access';
import { sqlToday } from './clock';

/** The personnel file's permission object (personnel-documents.controller.ts; not imported, which imports this file). */
const PERSONNEL_OBJECT = 'section.people.documents';
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The object kind of a confidential document in the vault's tables (its id is the `documents` row's). */
export const DOCUMENT_KIND = 'core.document';
/**
 * `documents.key_id` of a confidential document: `e2e:<orgId>:<personId>`, the person when it is encrypted for them
 * too (they get its key once they set up encryption, `pending`), else empty; `encrypted_key` is then `e2e`.
 */
export const CONFIDENTIAL_PREFIX = 'e2e:';
export const isConfidentialKeyId = (keyId: string | null | undefined): boolean => !!keyId && keyId.startsWith(CONFIDENTIAL_PREFIX);
export const confidentialKeyId = (orgId: string, personId: string | null) => `${CONFIDENTIAL_PREFIX}${orgId}:${personId ?? ''}`;
/** The person a confidential document is about, from its `key_id`. */
export function confidentialPerson(keyId: string): string | null {
  const person = keyId.slice(CONFIDENTIAL_PREFIX.length).split(':')[1];
  return person && UUID.test(person) ? person : null;
}

/** Who a confidential document is encrypted for: the person (when they may see it), and a group: their department's or the organization's. */
export interface ConfidentialFor {
  forPerson: boolean;
  group: 'department' | 'org';
}

export interface Recipients {
  users: { userId: string; publicKey: string }[];
  groups: { groupId: string; publicKey: string }[];
}

/** What the browser sends with a confidential upload: the document's key wrapped for each recipient. */
export interface ConfidentialKeys {
  users: Record<string, string>;
  groups: Record<string, string>;
}

/** Parses the `vault` field of a confidential upload (multipart: a JSON string); null when it is not one. */
export function parseConfidentialKeys(value: unknown): ConfidentialKeys | null {
  let v = value;
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch { return null; }
  }
  if (!v || typeof v !== 'object') return null;
  const { users, groups } = v as { users?: unknown; groups?: unknown };
  const map = (m: unknown): Record<string, string> | null => {
    if (!m || typeof m !== 'object' || Array.isArray(m)) return null;
    const out: Record<string, string> = {};
    for (const [k, w] of Object.entries(m)) {
      if (!UUID.test(k) || !isWrappedKey(w)) return null;
      out[k.toLowerCase()] = w;
    }
    return out;
  };
  const u = map(users ?? {});
  const g = map(groups ?? {});
  return u && g && Object.keys(u).length + Object.keys(g).length > 0 ? { users: u, groups: g } : null;
}

/** Whether the sent keys are exactly for the recipients (no one left out, no one added). */
export function keysMatch(recipients: Recipients, keys: ConfidentialKeys): boolean {
  const want = (ids: string[], got: Record<string, string>) => ids.length === Object.keys(got).length && ids.every((id) => id.toLowerCase() in got);
  return want(recipients.users.map((u) => u.userId), keys.users) && want(recipients.groups.map((g) => g.groupId), keys.groups);
}

interface GroupRow { id: string; department_id: string | null; public_key: string; sealed_private_key: string }

/**
 * Group keys for confidential documents (docs/VAULT.md "Confidential documents"): a department's key is held by its
 * leader and HR (whoever sees every person's personnel file), the organization's by HR. The server keeps public keys
 * and wrapped copies; who may hold one is decided here, the keys themselves are made and handed on in the browser.
 */
@Injectable()
export class VaultGroupsService {
  /** HR: sees every person's personnel file. */
  async isHr(db: Db, orgId: string, userId: string): Promise<boolean> {
    return reachesAll(db, orgId, userId, PERSONNEL_OBJECT, 'see');
  }

  /** Whether the person may hold the group's key: HR for every group, a department's leader for theirs. */
  async eligible(db: Db, orgId: string, userId: string, departmentId: string | null): Promise<boolean> {
    if (await this.isHr(db, orgId, userId)) return true;
    if (!departmentId) return false;
    const rows = await db.execute(sql`SELECT 1 FROM departments WHERE id = ${departmentId}::uuid AND organization_id = ${orgId}::uuid AND leader_user_id = ${userId}::uuid`);
    return rows.rows.length > 0;
  }

  /** The person's department today (their newest assignment), or null. */
  async departmentOf(db: Db, orgId: string, userId: string): Promise<string | null> {
    const rows = await db.execute(sql`
      SELECT department_id FROM employee_assignments
      WHERE organization_id = ${orgId}::uuid AND user_id = ${userId}::uuid AND valid_from <= ${sqlToday(orgId)}
      ORDER BY valid_from DESC LIMIT 1`);
    return ((rows.rows[0] as { department_id?: string | null } | undefined)?.department_id) ?? null;
  }

  /** Whether the department is the organization's (null: the organization's own group). */
  async departmentInOrg(db: Db, orgId: string, departmentId: string | null): Promise<boolean> {
    if (!departmentId) return true;
    return (await db.execute(sql`SELECT 1 FROM departments WHERE id = ${departmentId}::uuid AND organization_id = ${orgId}::uuid`)).rows.length > 0;
  }

  async group(db: Db, orgId: string, departmentId: string | null): Promise<GroupRow | null> {
    const rows = await db.execute(sql`
      SELECT id, department_id, public_key, sealed_private_key FROM vault_groups
      WHERE organization_id = ${orgId}::uuid AND department_id IS NOT DISTINCT FROM ${departmentId}::uuid`);
    return (rows.rows[0] as unknown as GroupRow | undefined) ?? null;
  }

  /**
   * Whom a confidential document about `personId` is encrypted for: the person when `forPerson` and they have set up
   * encryption, and the group (their department's, or the organization's when they have none or `group` is `org`)
   * when it exists. Empty: nobody could open it yet (no keys set up).
   */
  async recipients(db: Db, orgId: string, personId: string, rule: ConfidentialFor): Promise<Recipients & { departmentId: string | null }> {
    const departmentId = rule.group === 'department' ? await this.departmentOf(db, orgId, personId) : null;
    const users: Recipients['users'] = [];
    if (rule.forPerson) {
      const rows = await db.execute(sql`SELECT public_key FROM vault_user_keys WHERE user_id = ${personId}::uuid`);
      const pk = (rows.rows[0] as { public_key?: string } | undefined)?.public_key;
      if (pk) users.push({ userId: personId, publicKey: pk });
    }
    const g = await this.group(db, orgId, departmentId);
    return { users, groups: g ? [{ groupId: g.id, publicKey: g.public_key }] : [], departmentId };
  }

  /** Stores a confidential document's wrapped keys (in the upload's transaction). */
  async storeKeys(db: Db, orgId: string, documentId: string, keys: ConfidentialKeys, grantedBy: string): Promise<void> {
    for (const [userId, wrapped] of Object.entries(keys.users)) {
      await db.execute(sql`
        INSERT INTO vault_object_keys (organization_id, object_kind, object_id, user_id, wrapped_key, granted_by)
        VALUES (${orgId}::uuid, ${DOCUMENT_KIND}, ${documentId}::uuid, ${userId}::uuid, ${wrapped}, ${grantedBy}::uuid)`);
    }
    for (const [groupId, wrapped] of Object.entries(keys.groups)) {
      await db.execute(sql`
        INSERT INTO vault_object_group_keys (organization_id, object_kind, object_id, group_id, wrapped_key)
        VALUES (${orgId}::uuid, ${DOCUMENT_KIND}, ${documentId}::uuid, ${groupId}::uuid, ${wrapped})`);
    }
  }

  /** The groups the person holds a key of and still belongs to, with their copy of the access key. */
  private async myGroups(db: Db, orgId: string, userId: string): Promise<(GroupRow & { wrapped_key: string })[]> {
    const rows = (await db.execute(sql`
      SELECT g.id, g.department_id, g.public_key, g.sealed_private_key, m.wrapped_key
      FROM vault_groups g JOIN vault_group_members m ON m.group_id = g.id AND m.user_id = ${userId}::uuid
      WHERE g.organization_id = ${orgId}::uuid`)).rows as unknown as (GroupRow & { wrapped_key: string })[];
    const hr = await this.isHr(db, orgId, userId);
    const out = [];
    for (const g of rows) if (hr || (g.department_id && (await this.eligible(db, orgId, userId, g.department_id)))) out.push(g);
    return out;
  }

  /**
   * The caller's way to a confidential document's key: their own wrapped copy, else a group's they belong to (with
   * what opens the group). Null when they hold neither. The download route has checked that they may see the document.
   */
  async keyFor(db: Db, orgId: string, documentId: string, userId: string) {
    if (!UUID.test(documentId)) return null;
    const own = await db.execute(sql`
      SELECT wrapped_key FROM vault_object_keys WHERE object_kind = ${DOCUMENT_KIND} AND object_id = ${documentId}::uuid
        AND user_id = ${userId}::uuid AND organization_id = ${orgId}::uuid`);
    const mine = (own.rows[0] as { wrapped_key?: string } | undefined)?.wrapped_key;
    if (mine) return { wrappedKey: mine };
    const groups = await this.myGroups(db, orgId, userId);
    if (!groups.length) return null;
    const viaGroup = (await db.execute(sql`
      SELECT group_id, wrapped_key FROM vault_object_group_keys
      WHERE object_kind = ${DOCUMENT_KIND} AND object_id = ${documentId}::uuid AND organization_id = ${orgId}::uuid
        AND group_id = ANY(${`{${groups.map((g) => g.id).join(',')}}`}::uuid[])`)).rows as { group_id: string; wrapped_key: string }[];
    const hit = viaGroup[0];
    if (!hit) return null;
    const g = groups.find((x) => x.id === hit.group_id)!;
    return { group: { groupId: g.id, departmentId: g.department_id, sealedPrivateKey: g.sealed_private_key, accessKey: g.wrapped_key, wrappedKey: hit.wrapped_key } };
  }

  /** Makes a group (its first member is the caller). False when it exists already. */
  async createGroup(db: Db, orgId: string, departmentId: string | null, rec: { publicKey: string; sealedPrivateKey: string; wrappedKey: string }, userId: string): Promise<boolean> {
    return db.transaction(async (tx) => {
      const made = await tx.execute(sql`
        INSERT INTO vault_groups (organization_id, department_id, public_key, sealed_private_key, created_by)
        VALUES (${orgId}::uuid, ${departmentId}::uuid, ${rec.publicKey}, ${rec.sealedPrivateKey}, ${userId}::uuid)
        ON CONFLICT DO NOTHING RETURNING id`);
      const id = (made.rows[0] as { id?: string } | undefined)?.id;
      if (!id) return false;
      await tx.execute(sql`INSERT INTO vault_group_members (group_id, user_id, wrapped_key, granted_by) VALUES (${id}::uuid, ${userId}::uuid, ${rec.wrappedKey}, ${userId}::uuid)`);
      return true;
    });
  }

  async addMember(db: Db, groupId: string, userId: string, wrappedKey: string, grantedBy: string): Promise<void> {
    await db.execute(sql`
      INSERT INTO vault_group_members (group_id, user_id, wrapped_key, granted_by) VALUES (${groupId}::uuid, ${userId}::uuid, ${wrappedKey}, ${grantedBy}::uuid)
      ON CONFLICT (group_id, user_id) DO NOTHING`);
  }

  async groupById(db: Db, orgId: string, groupId: string): Promise<GroupRow | null> {
    if (!UUID.test(groupId)) return null;
    const rows = await db.execute(sql`SELECT id, department_id, public_key, sealed_private_key FROM vault_groups WHERE id = ${groupId}::uuid AND organization_id = ${orgId}::uuid`);
    return (rows.rows[0] as unknown as GroupRow | undefined) ?? null;
  }

  async isMember(db: Db, groupId: string, userId: string): Promise<boolean> {
    return (await db.execute(sql`SELECT 1 FROM vault_group_members WHERE group_id = ${groupId}::uuid AND user_id = ${userId}::uuid`)).rows.length > 0;
  }

  /** A confidential document's row: whom it is about (null: nobody, or not confidential). */
  async documentPerson(db: Db, orgId: string, documentId: string): Promise<{ confidential: boolean; personId: string | null }> {
    if (!UUID.test(documentId)) return { confidential: false, personId: null };
    const rows = await db.execute(sql`SELECT key_id FROM documents WHERE id = ${documentId}::uuid AND organization_id = ${orgId}::uuid`);
    const keyId = (rows.rows[0] as { key_id?: string | null } | undefined)?.key_id ?? null;
    return isConfidentialKeyId(keyId) ? { confidential: true, personId: confidentialPerson(keyId!) } : { confidential: false, personId: null };
  }

  /**
   * The lock of each confidential document among `documentIds` for the caller (`DocumentLock`; others are left out):
   * their own key first, then a group's they hold and may still use (`myGroups`), a department's before the organization's.
   */
  async documentLocks(db: Db, orgId: string, documentIds: (string | null | undefined)[], userId: string): Promise<Record<string, DocumentLock>> {
    const ids = [...new Set(documentIds.filter((id): id is string => !!id && UUID.test(id)).map((id) => id.toLowerCase()))];
    if (!ids.length) return {};
    const list = `{${ids.join(',')}}`;
    const confidential = (await db.execute(sql`
      SELECT id FROM documents WHERE id = ANY(${list}::uuid[]) AND organization_id = ${orgId}::uuid AND key_id LIKE ${`${CONFIDENTIAL_PREFIX}%`}`)).rows as { id: string }[];
    if (!confidential.length) return {};
    const docs = `{${confidential.map((r) => r.id).join(',')}}`;
    const own = new Set(((await db.execute(sql`
      SELECT object_id FROM vault_object_keys WHERE object_kind = ${DOCUMENT_KIND} AND object_id = ANY(${docs}::uuid[])
        AND user_id = ${userId}::uuid AND organization_id = ${orgId}::uuid`)).rows as { object_id: string }[]).map((r) => r.object_id));
    const groups = own.size < confidential.length ? await this.myGroups(db, orgId, userId) : [];
    const viaGroup = new Map<string, DocumentLock>();
    if (groups.length) {
      const byId = new Map(groups.map((g) => [g.id, g.department_id ? 'department' as const : 'org' as const]));
      const rows = (await db.execute(sql`
        SELECT object_id, group_id FROM vault_object_group_keys
        WHERE object_kind = ${DOCUMENT_KIND} AND object_id = ANY(${docs}::uuid[]) AND organization_id = ${orgId}::uuid
          AND group_id = ANY(${`{${groups.map((g) => g.id).join(',')}}`}::uuid[])`)).rows as { object_id: string; group_id: string }[];
      for (const r of rows) {
        const lock = byId.get(r.group_id)!;
        if (viaGroup.get(r.object_id) !== 'department') viaGroup.set(r.object_id, lock);
      }
    }
    const out: Record<string, DocumentLock> = {};
    for (const { id } of confidential) out[id] = own.has(id) ? 'own' : viaGroup.get(id) ?? 'none';
    return out;
  }

  async hasDocumentKey(db: Db, documentId: string, userId: string): Promise<boolean> {
    return (await db.execute(sql`SELECT 1 FROM vault_object_keys WHERE object_kind = ${DOCUMENT_KIND} AND object_id = ${documentId}::uuid AND user_id = ${userId}::uuid`)).rows.length > 0;
  }

  async grantDocument(db: Db, orgId: string, documentId: string, userId: string, wrappedKey: string, grantedBy: string): Promise<void> {
    await db.execute(sql`
      INSERT INTO vault_object_keys (organization_id, object_kind, object_id, user_id, wrapped_key, granted_by)
      VALUES (${orgId}::uuid, ${DOCUMENT_KIND}, ${documentId}::uuid, ${userId}::uuid, ${wrappedKey}, ${grantedBy}::uuid)
      ON CONFLICT (object_kind, object_id, user_id) DO NOTHING`);
  }

  /**
   * What the caller's unlocked browser can do for others (docs/VAULT.md): make the groups they may hold and nobody has
   * made yet; hand a group's access key to members without it; hand a confidential document's key to the person it is
   * about once they have set up encryption. Only public keys and the caller's own wrapped copies.
   */
  async pending(db: Db, orgId: string, userId: string) {
    const hasKeys = (await db.execute(sql`SELECT 1 FROM vault_user_keys WHERE user_id = ${userId}::uuid`)).rows.length > 0;
    if (!hasKeys) return { create: [], members: [], documents: [] };
    const hr = await this.isHr(db, orgId, userId);
    const departments = (await db.execute(sql`
      SELECT id, leader_user_id FROM departments WHERE organization_id = ${orgId}::uuid AND is_active`)).rows as { id: string; leader_user_id: string | null }[];
    const existing = (await db.execute(sql`SELECT id, department_id FROM vault_groups WHERE organization_id = ${orgId}::uuid`)).rows as { id: string; department_id: string | null }[];
    const made = new Set(existing.map((g) => g.department_id ?? 'org'));
    const create: { departmentId: string | null }[] = [];
    if (hr && !made.has('org')) create.push({ departmentId: null });
    for (const d of departments) if (!made.has(d.id) && (hr || d.leader_user_id === userId)) create.push({ departmentId: d.id });

    // Members to hand a group's access key to: eligible, with a key pair, not yet holding it.
    const mine = await this.myGroups(db, orgId, userId);
    const members: { groupId: string; departmentId: string | null; sealedPrivateKey: string; accessKey: string; userId: string; publicKey: string }[] = [];
    if (mine.length) {
      const people = (await db.execute(sql`
        SELECT k.user_id, k.public_key FROM vault_user_keys k
        JOIN organization_memberships m ON m.user_id = k.user_id AND m.organization_id = ${orgId}::uuid AND m.status = 'active'
        WHERE k.user_id <> ${userId}::uuid`)).rows as { user_id: string; public_key: string }[];
      const held = (await db.execute(sql`
        SELECT group_id, user_id FROM vault_group_members WHERE group_id = ANY(${`{${mine.map((g) => g.id).join(',')}}`}::uuid[])`)).rows as { group_id: string; user_id: string }[];
      const has = new Set(held.map((h) => `${h.group_id}:${h.user_id}`));
      const hrOf = new Map<string, boolean>();
      for (const p of people) hrOf.set(p.user_id, await this.isHr(db, orgId, p.user_id));
      for (const g of mine) {
        const leader = departments.find((d) => d.id === g.department_id)?.leader_user_id ?? null;
        for (const p of people) {
          if (has.has(`${g.id}:${p.user_id}`)) continue;
          if (hrOf.get(p.user_id) || (g.department_id && leader === p.user_id)) {
            members.push({ groupId: g.id, departmentId: g.department_id, sealedPrivateKey: g.sealed_private_key, accessKey: g.wrapped_key, userId: p.user_id, publicKey: p.public_key });
          }
        }
      }
    }

    // Confidential documents the person they are about cannot open yet, which the caller can (through a group).
    const documents: { documentId: string; userId: string; publicKey: string; group: { groupId: string; departmentId: string | null; sealedPrivateKey: string; accessKey: string; wrappedKey: string } }[] = [];
    if (mine.length) {
      const rows = (await db.execute(sql`
        SELECT d.id AS document_id, k.user_id, k.public_key, gk.group_id, gk.wrapped_key
        FROM documents d
        JOIN vault_object_group_keys gk ON gk.object_kind = ${DOCUMENT_KIND} AND gk.object_id = d.id
          AND gk.group_id = ANY(${`{${mine.map((g) => g.id).join(',')}}`}::uuid[])
        JOIN vault_user_keys k ON k.user_id::text = split_part(d.key_id, ':', 3)
        WHERE d.organization_id = ${orgId}::uuid AND d.key_id LIKE ${`${CONFIDENTIAL_PREFIX}%`}
          AND NOT EXISTS (SELECT 1 FROM vault_object_keys o WHERE o.object_kind = ${DOCUMENT_KIND} AND o.object_id = d.id AND o.user_id = k.user_id)
        LIMIT 200`)).rows as { document_id: string; user_id: string; public_key: string; group_id: string; wrapped_key: string }[];
      for (const r of rows) {
        const g = mine.find((x) => x.id === r.group_id)!;
        documents.push({ documentId: r.document_id, userId: r.user_id, publicKey: r.public_key, group: { groupId: g.id, departmentId: g.department_id, sealedPrivateKey: g.sealed_private_key, accessKey: g.wrapped_key, wrappedKey: r.wrapped_key } });
      }
    }
    return { create, members, documents };
  }
}

/** `VaultGroupsService.documentLocks` for lists that do not inject the service. */
export function documentLocks(db: Db, orgId: string, documentIds: (string | null | undefined)[], userId: string): Promise<Record<string, DocumentLock>> {
  return new VaultGroupsService().documentLocks(db, orgId, documentIds, userId);
}
