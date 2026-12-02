import { createHash, randomBytes } from 'node:crypto';

/** Pure SCIM 2.0 (RFC 7643 / 7644) parsing, formatting, PATCH application, and token hashing helpers. */

export const SCIM_CORE_USER_SCHEMA = 'urn:ietf:params:scim:schemas:core:2.0:User';
export const SCIM_ENTERPRISE_USER_SCHEMA = 'urn:ietf:params:scim:schemas:extension:enterprise:2.0:User';
export const SCIM_LIST_SCHEMA = 'urn:ietf:params:scim:api:messages:2.0:ListResponse';
export const SCIM_ERROR_SCHEMA = 'urn:ietf:params:scim:api:messages:2.0:Error';
export const SCIM_PATCH_SCHEMA = 'urn:ietf:params:scim:api:messages:2.0:PatchOp';
export const SCIM_CONTENT_TYPE = 'application/scim+json; charset=utf-8';
export const MEMBER_ROLE_ID = '00000000-0000-0000-0000-000000000003';

export function hashScimToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

export function generateScimToken(): { token: string; hash: string; prefix: string } {
  const token = `aps_scim_${randomBytes(32).toString('base64url')}`;
  return { token, hash: hashScimToken(token), prefix: token.slice(0, 16) };
}

export interface ScimUserRecord {
  userId: string;
  email: string;
  displayName: string;
  firstName: string | null;
  lastName: string | null;
  active: boolean;
  externalId: string | null;
  departmentName: string | null;
  managerUserId: string | null;
  managerDisplayName: string | null;
}

export interface ParsedScimUserInput {
  email?: string;
  firstName?: string | null;
  lastName?: string | null;
  displayName?: string;
  active?: boolean;
  externalId?: string | null;
  department?: string | null;
  managerValue?: string | null;
}

function cleanStr(v: unknown, max = 200): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s ? s.slice(0, max) : null;
}

/** Formats a member record as an RFC 7643 SCIM 2.0 User resource. */
export function toScimUser(u: ScimUserRecord, baseUrl: string) {
  const givenName = u.firstName ?? (u.displayName.split(/\s+/)[0] || '');
  const familyName = u.lastName ?? (u.displayName.split(/\s+/).slice(1).join(' ') || '');
  const res: Record<string, unknown> = {
    schemas: [SCIM_CORE_USER_SCHEMA, ...(u.departmentName || u.managerUserId ? [SCIM_ENTERPRISE_USER_SCHEMA] : [])],
    id: u.userId,
    ...(u.externalId ? { externalId: u.externalId } : {}),
    userName: u.email,
    name: {
      givenName,
      familyName,
      formatted: u.displayName,
    },
    displayName: u.displayName,
    emails: [{ value: u.email, type: 'work', primary: true }],
    active: u.active,
    meta: {
      resourceType: 'User',
      location: `${baseUrl.replace(/\/+$/, '')}/Users/${u.userId}`,
    },
  };
  if (u.departmentName || u.managerUserId) {
    res[SCIM_ENTERPRISE_USER_SCHEMA] = {
      ...(u.departmentName ? { department: u.departmentName } : {}),
      ...(u.managerUserId ? { manager: { value: u.managerUserId, ...(u.managerDisplayName ? { displayName: u.managerDisplayName } : {}) } } : {}),
    };
  }
  return res;
}

/** Parses a SCIM 2.0 User body (POST or PUT). */
export function parseScimUserBody(raw: unknown): ParsedScimUserInput | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const b = raw as Record<string, unknown>;
  const out: ParsedScimUserInput = {};

  const emails = Array.isArray(b.emails) ? (b.emails as Record<string, unknown>[]) : [];
  const primaryEmail = emails.find((e) => e?.primary === true && typeof e?.value === 'string')?.value ?? emails.find((e) => typeof e?.value === 'string')?.value;
  const userName = cleanStr(b.userName, 255);
  const emailCandidate = cleanStr(primaryEmail, 255) ?? (userName && userName.includes('@') ? userName : null);
  if (emailCandidate) out.email = emailCandidate.toLowerCase();

  if (b.name && typeof b.name === 'object') {
    const n = b.name as Record<string, unknown>;
    if ('givenName' in n) out.firstName = cleanStr(n.givenName, 100);
    if ('familyName' in n) out.lastName = cleanStr(n.familyName, 100);
    const formatted = cleanStr(n.formatted, 150);
    if (formatted && !('displayName' in b)) out.displayName = formatted;
  }
  if ('displayName' in b) {
    const dn = cleanStr(b.displayName, 150);
    if (dn) out.displayName = dn;
  }
  if (!out.displayName && (out.firstName || out.lastName)) {
    out.displayName = [out.firstName, out.lastName].filter(Boolean).join(' ').trim();
  }
  if (typeof b.active === 'boolean') out.active = b.active;
  if ('externalId' in b) out.externalId = cleanStr(b.externalId, 255);

  const ent = b[SCIM_ENTERPRISE_USER_SCHEMA];
  if (ent && typeof ent === 'object' && !Array.isArray(ent)) {
    const e = ent as Record<string, unknown>;
    if ('department' in e) out.department = cleanStr(e.department, 120);
    if ('manager' in e) {
      if (e.manager === null) out.managerValue = null;
      else if (typeof e.manager === 'object') out.managerValue = cleanStr((e.manager as Record<string, unknown>).value, 255);
      else out.managerValue = cleanStr(e.manager, 255);
    }
  }
  return out;
}

/** Applies RFC 7644 PATCH `Operations` to produce a ParsedScimUserInput delta. */
export function parseScimPatchBody(raw: unknown): ParsedScimUserInput | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const ops = (raw as { Operations?: unknown; operations?: unknown }).Operations ?? (raw as { operations?: unknown }).operations;
  if (!Array.isArray(ops)) return null;

  const out: ParsedScimUserInput = {};
  for (const opRaw of ops) {
    if (!opRaw || typeof opRaw !== 'object') continue;
    const op = String((opRaw as { op?: unknown }).op ?? 'replace').toLowerCase();
    const path = typeof (opRaw as { path?: unknown }).path === 'string' ? String((opRaw as { path?: string }).path).trim() : '';
    const value = (opRaw as { value?: unknown }).value;
    if (op !== 'replace' && op !== 'add' && op !== 'remove') continue;

    if (!path && value && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(out, parseScimUserBody(value));
      continue;
    }

    const p = path.toLowerCase();
    if (p === 'active') {
      if (typeof value === 'boolean') out.active = value;
      else if (typeof value === 'string') out.active = value.toLowerCase() === 'true';
    } else if (p === 'externalid') {
      out.externalId = op === 'remove' ? null : cleanStr(value, 255);
    } else if (p === 'username' || p.startsWith('emails[')) {
      const val = Array.isArray(value) ? (value[0] as { value?: unknown })?.value : value && typeof value === 'object' ? (value as { value?: unknown }).value : value;
      const e = cleanStr(val, 255);
      if (e && e.includes('@')) out.email = e.toLowerCase();
    } else if (p === 'displayname') {
      const dn = cleanStr(value, 150);
      if (dn) out.displayName = dn;
    } else if (p === 'name.givenname') {
      out.firstName = op === 'remove' ? null : cleanStr(value, 100);
    } else if (p === 'name.familyname') {
      out.lastName = op === 'remove' ? null : cleanStr(value, 100);
    } else if (p === 'name' && value && typeof value === 'object') {
      const n = value as Record<string, unknown>;
      if ('givenName' in n) out.firstName = cleanStr(n.givenName, 100);
      if ('familyName' in n) out.lastName = cleanStr(n.familyName, 100);
    } else if (p === `${SCIM_ENTERPRISE_USER_SCHEMA.toLowerCase()}:department` || p === 'department') {
      out.department = op === 'remove' ? null : cleanStr(value, 120);
    } else if (p === `${SCIM_ENTERPRISE_USER_SCHEMA.toLowerCase()}:manager` || p === `${SCIM_ENTERPRISE_USER_SCHEMA.toLowerCase()}:manager.value` || p === 'manager.value') {
      if (op === 'remove' || value === null) out.managerValue = null;
      else if (typeof value === 'object') out.managerValue = cleanStr((value as Record<string, unknown>).value, 255);
      else out.managerValue = cleanStr(value, 255);
    }
  }
  return out;
}

/** Parses common Entra ID / Okta SCIM equality filter (`userName eq "..."`, `externalId eq "..."`, `emails.value eq "..."`). */
export function parseScimFilter(raw: string | undefined): { field: 'email' | 'externalId'; value: string } | null {
  if (!raw || typeof raw !== 'string') return null;
  const m = /^\s*(userName|externalId|emails\.value|emails\[[^\]]+\]\.value)\s+eq\s+"([^"]{1,255})"\s*$/i.exec(raw);
  if (!m) return null;
  const attr = m[1].toLowerCase();
  const val = m[2].trim();
  if (!val) return null;
  return attr === 'externalid' ? { field: 'externalId', value: val } : { field: 'email', value: val.toLowerCase() };
}

export function scimError(status: number, detail: string, scimType?: string) {
  return {
    schemas: [SCIM_ERROR_SCHEMA],
    status: String(status),
    ...(scimType ? { scimType } : {}),
    detail,
  };
}
