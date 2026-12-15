/**
 * Moving an organization to another installation (docs/dev/FEATURES.md "Moving an organization"): the pure parts.
 * The package is one file: a header line naming the key derivation, then a ZIP (stored, not deflated) encrypted with
 * AES-256-GCM under a key derived from the passphrase the owner chose (scrypt), its tag at the end.
 * The ZIP holds `manifest.json`, the core's part (`core/users.json`, `core/roles.json`, `core/teams.json`), each module's
 * tables (`modules/<id>/<table>.json`, rows as Postgres gives them as JSON), the documents (`documents.json`, the files
 * under `documents/<id>`) and a `README.txt` saying all this. org-move.service.ts reads and writes the database.
 */
import { createCipheriv, createDecipheriv, randomBytes, randomUUID, scryptSync, type CipherGCM, type DecipherGCM } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { open, stat } from 'node:fs/promises';
import { crc32 } from 'node:zlib';

export const MOVE_FORMAT = 'org-move';
export const MOVE_VERSION = 1;
/** The shortest passphrase taken: the file holds people's data and leaves the server. */
export const MIN_PASSPHRASE = 12;
/** The largest package the import takes (and the export makes: a ZIP without ZIP64 ends at 4 GiB). */
export const MAX_MOVE_BYTES = 2 * 1024 * 1024 * 1024;

const KDF = { name: 'scrypt', N: 32768, r: 8, p: 1 } as const;
const TAG_BYTES = 16;

export interface MoveHeader {
  format: typeof MOVE_FORMAT;
  v: number;
  kdf: { name: 'scrypt'; N: number; r: number; p: number };
  salt: string;
  iv: string;
}

export function passphraseError(passphrase: unknown): string | null {
  if (typeof passphrase !== 'string' || passphrase.length < MIN_PASSPHRASE) return 'move-passphrase-short';
  if (passphrase.length > 1000) return 'move-passphrase-long';
  return null;
}

function deriveKey(passphrase: string, salt: Buffer, kdf: MoveHeader['kdf']): Buffer {
  return scryptSync(passphrase.normalize('NFC'), salt, 32, { N: kdf.N, r: kdf.r, p: kdf.p, maxmem: 256 * kdf.N * kdf.r });
}

/** A new package's header line and the cipher its ZIP goes through; `final()` then `getAuthTag()` end it. */
export function moveCipher(passphrase: string): { header: Buffer; cipher: CipherGCM } {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const header: MoveHeader = { format: MOVE_FORMAT, v: MOVE_VERSION, kdf: { ...KDF }, salt: salt.toString('base64'), iv: iv.toString('base64') };
  const cipher = createCipheriv('aes-256-gcm', deriveKey(passphrase, salt, header.kdf), iv);
  cipher.setAAD(Buffer.from(MOVE_FORMAT));
  return { header: Buffer.from(`${JSON.stringify(header)}\n`), cipher };
}

/** The header of a package: null when the bytes are no package of this kind. */
export function parseMoveHeader(line: string): MoveHeader | null {
  try {
    const h = JSON.parse(line) as Partial<MoveHeader>;
    if (h.format !== MOVE_FORMAT || h.v !== MOVE_VERSION || typeof h.salt !== 'string' || typeof h.iv !== 'string') return null;
    const k = h.kdf;
    if (!k || k.name !== 'scrypt' || ![16384, 32768, 65536].includes(k.N) || k.r !== 8 || k.p !== 1) return null;
    return h as MoveHeader;
  } catch {
    return null;
  }
}

/**
 * Decrypts a package file into `outPath` (the ZIP). Answers an error code: `move-not-a-package`, or
 * `move-passphrase-wrong` when the tag does not match (a wrong passphrase or a damaged file; nothing of it is used then).
 */
export async function openMoveFile(path: string, passphrase: string, outPath: string): Promise<string | null> {
  const size = (await stat(path)).size;
  const fh = await open(path, 'r');
  let headerLength = 0;
  let header: MoveHeader | null = null;
  let tag: Buffer;
  try {
    const start = Buffer.alloc(Math.min(1024, size));
    await fh.read(start, 0, start.length, 0);
    const nl = start.indexOf(0x0a);
    if (nl < 0) return 'move-not-a-package';
    header = parseMoveHeader(start.subarray(0, nl).toString('utf8'));
    headerLength = nl + 1;
    if (!header || size < headerLength + TAG_BYTES) return 'move-not-a-package';
    tag = Buffer.alloc(TAG_BYTES);
    await fh.read(tag, 0, TAG_BYTES, size - TAG_BYTES);
  } finally {
    await fh.close();
  }
  const decipher: DecipherGCM = createDecipheriv('aes-256-gcm', deriveKey(passphrase, Buffer.from(header.salt, 'base64'), header.kdf), Buffer.from(header.iv, 'base64'));
  decipher.setAAD(Buffer.from(MOVE_FORMAT));
  decipher.setAuthTag(tag);
  const end = size - TAG_BYTES - 1;
  const out = createWriteStream(outPath, { mode: 0o600 });
  try {
    await new Promise<void>((resolve, reject) => {
      const input = end >= headerLength ? createReadStream(path, { start: headerLength, end }) : null;
      const finish = () => {
        try {
          out.write(decipher.final());
        } catch {
          out.end();
          reject(new WrongPassphrase());
          return;
        }
        out.end(resolve);
      };
      out.on('error', reject);
      if (!input) return finish();
      input.on('error', reject);
      input.on('data', (chunk) => {
        if (!out.write(decipher.update(chunk as Buffer))) {
          input.pause();
          out.once('drain', () => input.resume());
        }
      });
      input.on('end', finish);
    });
  } catch (err) {
    if (err instanceof WrongPassphrase) return 'move-passphrase-wrong';
    throw err;
  }
  return null;
}

class WrongPassphrase extends Error {}

// ZIP, stored entries only (the documents are compressed or encrypted already; the JSON stays readable)

/** Writes a ZIP entry by entry: each `add` gives the bytes to append, `finish` the central directory. */
export class ZipWriter {
  private offset = 0;
  private readonly entries: { name: Buffer; crc: number; size: number; offset: number }[] = [];

  add(name: string, data: Buffer): Buffer[] {
    const nameBytes = Buffer.from(name, 'utf8');
    const crc = crc32(data);
    if (this.offset + 30 + nameBytes.length + data.length > 0xffffffff - 1024 * 1024) throw new Error('move-too-large');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt32LE(0x00210000, 10); // 1980-01-01, no time
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    this.entries.push({ name: nameBytes, crc, size: data.length, offset: this.offset });
    this.offset += local.length + nameBytes.length + data.length;
    return [local, nameBytes, data];
  }

  finish(): Buffer {
    const parts: Buffer[] = [];
    let dirSize = 0;
    for (const e of this.entries) {
      const dir = Buffer.alloc(46);
      dir.writeUInt32LE(0x02014b50, 0);
      dir.writeUInt16LE(20, 4);
      dir.writeUInt16LE(20, 6);
      dir.writeUInt16LE(0x0800, 8);
      dir.writeUInt16LE(0, 10);
      dir.writeUInt32LE(0x00210000, 12);
      dir.writeUInt32LE(e.crc, 16);
      dir.writeUInt32LE(e.size, 20);
      dir.writeUInt32LE(e.size, 24);
      dir.writeUInt16LE(e.name.length, 28);
      dir.writeUInt32LE(e.offset, 42);
      parts.push(dir, e.name);
      dirSize += dir.length + e.name.length;
    }
    if (this.entries.length > 0xffff) throw new Error('move-too-large');
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(this.entries.length, 8);
    end.writeUInt16LE(this.entries.length, 10);
    end.writeUInt32LE(dirSize, 12);
    end.writeUInt32LE(this.offset, 16);
    parts.push(end);
    return Buffer.concat(parts);
  }
}

/** A ZIP file's entries, read one at a time (`read` checks each one's checksum). */
export interface ZipFile {
  names: string[];
  read(name: string): Promise<Buffer | null>;
  close(): Promise<void>;
}

export async function readZip(path: string): Promise<ZipFile> {
  const fh = await open(path, 'r');
  const size = (await fh.stat()).size;
  const at = async (position: number, length: number) => {
    const b = Buffer.alloc(length);
    const { bytesRead } = await fh.read(b, 0, length, position);
    return b.subarray(0, bytesRead);
  };
  const tail = await at(Math.max(0, size - 22 - 0xffff), Math.min(size, 22 + 0xffff));
  const endAt = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (endAt < 0) {
    await fh.close();
    throw new Error('move-not-a-package');
  }
  const count = tail.readUInt16LE(endAt + 10);
  const dirSize = tail.readUInt32LE(endAt + 12);
  const dirOffset = tail.readUInt32LE(endAt + 16);
  const dir = await at(dirOffset, dirSize);
  const entries = new Map<string, { offset: number; size: number; crc: number; method: number }>();
  let p = 0;
  for (let i = 0; i < count && p + 46 <= dir.length; i++) {
    if (dir.readUInt32LE(p) !== 0x02014b50) break;
    const method = dir.readUInt16LE(p + 10);
    const crc = dir.readUInt32LE(p + 16);
    const compressed = dir.readUInt32LE(p + 20);
    const nameLength = dir.readUInt16LE(p + 28);
    const extra = dir.readUInt16LE(p + 30);
    const comment = dir.readUInt16LE(p + 32);
    const offset = dir.readUInt32LE(p + 42);
    entries.set(dir.subarray(p + 46, p + 46 + nameLength).toString('utf8'), { offset, size: compressed, crc, method });
    p += 46 + nameLength + extra + comment;
  }
  return {
    names: [...entries.keys()],
    async read(name) {
      const e = entries.get(name);
      if (!e) return null;
      if (e.method !== 0) throw new Error('move-not-a-package');
      const local = await at(e.offset, 30);
      const start = e.offset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28);
      const data = await at(start, e.size);
      if (data.length !== e.size || crc32(data) !== e.crc) throw new Error('move-not-a-package');
      return data;
    },
    close: () => fh.close(),
  };
}

// The tables: their order and their ids

/** A table to move, as the database describes it (org-move.service.ts `describeSchema`). */
export interface MoveTable {
  name: string;
  columns: { name: string; type: string; nullable: boolean; hasDefault: boolean }[];
  /** Its id column when the primary key is one `uuid` column (else its rows keep their keys, remapped). */
  idColumn: string | null;
  /** Its columns that name a row of another table: `schema.table` (or `public.users`, ...). */
  refs: Record<string, string>;
}

/**
 * The order to insert the tables in (`schema.table`, across every moving part): each after the tables it refers to. A
 * table referring to itself is fine (its column is set after its rows are in); a cycle between tables is refused
 * (`move-cycle`), as nothing sets it later.
 */
export function moveOrder(tables: readonly { name: string; refs: readonly string[] }[]): string[] {
  const names = new Set(tables.map((t) => t.name));
  const deps = new Map(tables.map((t) => [t.name, new Set(t.refs.filter((r) => r !== t.name && names.has(r)))]));
  const order: string[] = [];
  while (deps.size) {
    const ready = [...deps.entries()].filter(([, d]) => [...d].every((n) => order.includes(n))).map(([n]) => n).sort();
    if (!ready.length) throw new Error(`move-cycle: ${[...deps.keys()].join(', ')}`);
    for (const n of ready) {
      order.push(n);
      deps.delete(n);
    }
  }
  return order;
}

/** The order of one schema's tables (names without the schema). */
export function tableOrder(tables: readonly MoveTable[], schema: string): string[] {
  return moveOrder(tables.map((t) => ({ name: `${schema}.${t.name}`, refs: Object.values(t.refs) })))
    .map((n) => n.slice(schema.length + 1));
}

/** A refusal with its code and what it is about (the answer's other fields). */
export class MoveRefusal extends Error {
  constructor(readonly code: string, readonly details: Record<string, unknown> = {}) {
    super(code);
  }
}

/** What a column refers to, as the import maps it. */
export type RefTarget =
  | { kind: 'org' }
  | { kind: 'user' }
  | { kind: 'document' }
  | { kind: 'role' }
  | { kind: 'team' }
  | { kind: 'membership' }
  /** A row of a moving part's table (`schema.table`: the module's own, or another part's). */
  | { kind: 'own'; table: string };

/** How the core maps a reference to `target` (`schema.table`), or null when it cannot move such a reference. */
export function refTarget(target: string, schema: string, movable: ReadonlySet<string> = new Set()): RefTarget | null {
  switch (target) {
    case 'public.organizations': return { kind: 'org' };
    case 'public.users': return { kind: 'user' };
    case 'public.documents': return { kind: 'document' };
    case 'public.roles': return { kind: 'role' };
    case 'public.teams': return { kind: 'team' };
    case 'public.organization_memberships': return { kind: 'membership' };
  }
  // The core's parts (schema public) name only tables that move; a module every table of its own schema.
  return (schema !== 'public' && target.startsWith(`${schema}.`)) || movable.has(target) ? { kind: 'own', table: target } : null;
}

/** The new ids, per kind of thing (users, documents, ...) and per moving table (`own:<schema>.<table>`). */
export class IdMap {
  private readonly maps = new Map<string, Map<string, string>>();

  /** The id a row gets on import: a new one, remembered for what refers to it. */
  fresh(kind: string, old: string): string {
    const id = randomUUID();
    this.set(kind, old, id);
    return id;
  }

  set(kind: string, old: string, id: string): void {
    let m = this.maps.get(kind);
    if (!m) this.maps.set(kind, (m = new Map()));
    m.set(old.toLowerCase(), id);
  }

  get(kind: string, old: string | null | undefined): string | null {
    if (!old) return null;
    return this.maps.get(kind)?.get(String(old).toLowerCase()) ?? null;
  }

  size(kind: string): number {
    return this.maps.get(kind)?.size ?? 0;
  }
}

export function mapKey(ref: RefTarget): string {
  return ref.kind === 'own' ? `own:${ref.table}` : ref.kind;
}

/**
 * A row as the target gets it: a new id, its references mapped (`orgId` for the organization). A reference to a row
 * that did not move becomes null; `missing` lists the columns where that happened to a NOT NULL column (the import
 * then refuses). Arrays of ids keep the ids that moved. `deferred`: the table's references to itself, set afterwards.
 */
export function remapRow(
  row: Record<string, unknown>,
  table: MoveTable,
  refs: Record<string, RefTarget>,
  ids: IdMap,
  orgId: string,
  ownKind: string,
): { row: Record<string, unknown>; deferred: Record<string, unknown>; missing: string[] } {
  const out: Record<string, unknown> = { ...row };
  const deferred: Record<string, unknown> = {};
  const missing: string[] = [];
  if (table.idColumn && row[table.idColumn]) out[table.idColumn] = ids.get(ownKind, String(row[table.idColumn])) ?? ids.fresh(ownKind, String(row[table.idColumn]));
  for (const [column, ref] of Object.entries(refs)) {
    const value = row[column];
    if (value === null || value === undefined) continue;
    const mapOne = (v: unknown): string | null => (ref.kind === 'org' ? orgId : ids.get(mapKey(ref), String(v)));
    if (ref.kind === 'own' && mapKey(ref) === ownKind && !Array.isArray(value)) {
      // To its own table: set after all its rows are in.
      deferred[column] = value;
      out[column] = null;
      continue;
    }
    if (Array.isArray(value)) {
      out[column] = value.map(mapOne).filter((v): v is string => v !== null);
      continue;
    }
    const mapped = mapOne(value);
    out[column] = mapped;
    if (mapped === null && table.columns.find((c) => c.name === column)?.nullable === false) missing.push(column);
  }
  return { row: out, deferred, missing };
}

/**
 * What a module's export needs from the target: every column it holds must be there, and every column the target
 * requires (NOT NULL without a default) must be in it. Answers the mismatching columns.
 */
export function columnMismatch(exported: readonly string[], target: MoveTable): string[] {
  const have = new Set(target.columns.map((c) => c.name));
  const sent = new Set(exported);
  return [
    ...exported.filter((c) => !have.has(c)).map((c) => `${target.name}.${c}`),
    ...target.columns.filter((c) => !c.nullable && !c.hasDefault && !sent.has(c.name)).map((c) => `${target.name}.${c.name}?`),
  ];
}

// The core's part

export interface MovedUser {
  id: string;
  email: string;
  displayName: string;
  firstName: string | null;
  middleName: string | null;
  lastName: string | null;
  locale: string;
  timezone: string;
  /** The membership in the organization. */
  status: 'active' | 'invited' | 'suspended';
  isActive: boolean;
  joinedAt: string | null;
  startDate: string | null;
  exitAt: string | null;
  /** The roles held (their ids in the package's roles). */
  roles: string[];
  /**
   * An older file's Personalien (birth date, personnel number); a file now has them in `basicdata`.
   */
  personal?: Record<string, string>;
  /**
   * The person's basic data as the organization sees it (`scopeToOrg`), the sections the exporter sees for everyone
   * (`section.basicdata.<group>`); a key of no section only when they see all.
   */
  basicdata?: Record<string, unknown>;
  /** The membership's employment details (`section.people.employment` for everyone): probation, deputy, the permit note opened. */
  employment?: MovedEmployment;
}

export interface MovedRole {
  id: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  settings: Record<string, unknown>;
  translations: Record<string, unknown>;
  permissions: string[];
  adminUserIds: string[];
}

export interface MovedTeam {
  id: string;
  name: string;
  description: string | null;
  code: string | null;
  leadUserId: string | null;
  members: { userId: string; teamRoleId: string | null }[];
}

export interface MovedDocument {
  id: string;
  fileName: string;
  mimeType: string;
  /** The user it is about (its key is theirs), else null. */
  person: string | null;
  sourceTable: string | null;
  sourceTableId: string | null;
  createdAt: string;
}

export interface MoveManifest {
  format: typeof MOVE_FORMAT;
  v: number;
  exportedAt: string;
  organization: { name: string };
  counts: { users: number; roles: number; teams: number; documents: number };
  modules: {
    id: string; module: string; schema: string; tables: { name: string; columns: string[]; rows: number }[];
    /** The organization's settings the part's records are counted by (`MoveSource.settings`), set on the target. */
    settings?: Record<string, unknown>;
    /** The static data lists its rows name by key (`MoveSource.staticData`). */
    staticData?: MovedStaticData[];
  }[];
  /** Modules that were on but do not move (they declare no `move`): their data stays. */
  notMoved: string[];
}

/** What becomes of each exported person on the target (by e-mail address). */
export type UserPlan =
  /** A member of the target already (e.g. the owner importing): their roles are added. */
  | { kind: 'existing'; userId: string }
  /** Nobody on this instance: a new row, with membership and roles; invited unless their membership had ended. */
  | { kind: 'new' }
  /**
   * An account of another organization here: a row here as for a new one, its membership `invited` (it opens nothing)
   * until they accept the invitation; their roles and what is theirs (times, absences) wait in it.
   */
  | { kind: 'elsewhere' };

/** A membership's employment details as they move. */
export interface MovedEmployment {
  probationUntil?: string;
  /** The deputy's id in the package's people. */
  deputy?: string;
  /** The permit note, opened (sealed again for the new membership). */
  permitNote?: unknown;
}

/** A person's basic data the file brings: its `basicdata`, or (an older file) the Personalien in `personal`. */
export function movedBasicdata(u: Pick<MovedUser, 'personal' | 'basicdata'>): Record<string, unknown> {
  const data = u.basicdata && typeof u.basicdata === 'object' && !Array.isArray(u.basicdata) ? u.basicdata : {};
  const { orgs: _orgs, ...rest } = { ...movedPersonal(u.personal), ...data } as Record<string, unknown>;
  return rest;
}

/**
 * Which of a person's moved basic data the target takes: the keys of the sections the importer edits for everyone
 * (`editable(group)`, `editable(null)` for a key of no section), split into the organization's own (`ownKeys`, under
 * `orgs.<orgId>`) and the rest; `left`: some were left out.
 */
export function splitBasicdata(
  data: Record<string, unknown>,
  groupOf: (key: string) => string | null,
  editable: (group: string | null) => boolean,
  ownKeys: readonly string[],
): { flat: Record<string, unknown>; own: Record<string, unknown>; left: boolean } {
  const flat: Record<string, unknown> = {};
  const own: Record<string, unknown> = {};
  let left = false;
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue;
    if (!editable(groupOf(key))) {
      left = true;
      continue;
    }
    (ownKeys.includes(key) ? own : flat)[key] = value;
  }
  return { flat, own, left };
}

/** A static data list of the organization's as it moves. */
export interface MovedStaticData {
  entity: string;
  enumName: string;
  values: Record<string, unknown>;
  translation: Record<string, unknown>;
  description: Record<string, unknown>;
  dialogWidth: number | null;
}

/** The lists of a part the file brings that the part names (`entity.enum_name`), well-formed. */
export function movedStaticData(lists: unknown, named: readonly string[] | undefined): MovedStaticData[] {
  if (!Array.isArray(lists) || !named?.length) return [];
  const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  return lists.filter((l): l is MovedStaticData => isObject(l) && typeof l.entity === 'string' && typeof l.enumName === 'string'
    && named.includes(`${l.entity}.${l.enumName}`) && isObject(l.values) && isObject(l.translation) && isObject(l.description)
    && (l.dialogWidth === null || (typeof l.dialogWidth === 'number' && l.dialogWidth >= 320 && l.dialogWidth <= 1600)));
}

/**
 * The Personalien of an organization's own that move with its people: the birth date (the vacation rules' age steps
 * count with it) and the personnel number (payroll and expenses name the person by it).
 */
export const MOVED_PERSONAL_KEYS = ['birthDate', 'personnelNumber'] as const;

/** A person's moving Personalien as the file brings them, only well-formed values. */
export function movedPersonal(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const r = raw as Record<string, unknown>;
  if (typeof r.birthDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.birthDate)) out.birthDate = r.birthDate;
  if (typeof r.personnelNumber === 'string' && r.personnelNumber.trim() && r.personnelNumber.trim().length <= 64) out.personnelNumber = r.personnelNumber.trim();
  return out;
}

export function planUsers(
  exported: readonly MovedUser[],
  inTarget: ReadonlyMap<string, string>,
  elsewhere: ReadonlySet<string>,
): Map<string, UserPlan> {
  const plans = new Map<string, UserPlan>();
  for (const u of exported) {
    const email = u.email.trim().toLowerCase();
    const existing = inTarget.get(email);
    plans.set(u.id, existing ? { kind: 'existing', userId: existing } : elsewhere.has(email) ? { kind: 'elsewhere' } : { kind: 'new' });
  }
  return plans;
}

/** Whether an imported person gets an invitation mail: their membership is current. */
export function invitesUser(u: Pick<MovedUser, 'status' | 'isActive' | 'exitAt'>, today: string): boolean {
  return u.status !== 'suspended' && u.isActive && (!u.exitAt || u.exitAt.slice(0, 10) > today);
}

/** The key owner of a stored document (`ks:<store>:<version>:<org>[:<person>]`, document-keys.ts), or null. */
export function documentPerson(keyId: string | null): string | null {
  if (!keyId || !keyId.startsWith('ks:')) return null;
  const parts = keyId.split(':');
  return parts.length >= 5 && parts[4] ? parts[4] : null;
}

export const MOVE_README = `This file is an organization's data as it was exported to move it to another installation.
Its layout (all JSON in UTF-8):
  manifest.json           what it holds: the organization, the counts, the modules and their tables
  core/users.json         the people with their membership and roles (no passwords: they set new ones), their
                          basic data and employment details as far as the exporter sees them for everyone
  core/roles.json         the roles with their permissions
  core/teams.json         the teams and their members
  documents.json          the documents (receipts, attachments), the files under documents/<id>
  modules/<id>/<t>.json   a part's table <t> (a module's, or one of the core's: core.customers,
                          core.projects, core.workTime, core.absences, core.projectTimes, core.lists,
                          core.events): its rows, columns as the database names them
Ids are the source installation's; the import gives every row a new one and maps what refers to it.
`;
