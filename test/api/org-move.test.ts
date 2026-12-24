import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  IdMap, ZipWriter, columnMismatch, documentPerson, invitesUser, moveCipher, openMoveFile, passphraseError, planUsers, readZip,
  MOVED_PERSONAL_KEYS, MoveRefusal, moveOrder, movedBasicdata, movedPersonal, movedStaticData, splitBasicdata, refTarget, remapRow, tableOrder, type MoveTable, type MovedUser,
} from '../../apps/api/src/org-move';
import { moveFileName } from '../../apps/api/src/org-move.controller';
import { clearMoveSources, moveCountLines, moveEntryStock, moveListDepartments, moveSeriesId, moveSources, moveTeams, registerMoveSource } from '../../apps/api/src/org-move-sources';

async function scratch() {
  return mkdtemp(join(tmpdir(), 'org-move-test-'));
}

async function packageOf(passphrase: string, files: Record<string, Buffer>): Promise<Buffer> {
  const zip = new ZipWriter();
  const { header, cipher } = moveCipher(passphrase);
  const parts: Buffer[] = [header];
  for (const [name, data] of Object.entries(files)) for (const b of zip.add(name, data)) parts.push(cipher.update(b));
  parts.push(cipher.update(zip.finish()), cipher.final(), cipher.getAuthTag());
  return Buffer.concat(parts);
}

test('a package opens with its passphrase and gives back every file', async () => {
  const dir = await scratch();
  try {
    const files = { 'manifest.json': Buffer.from('{"a":1}'), 'documents/x': Buffer.from([0, 1, 2, 255]), 'empty.json': Buffer.alloc(0) };
    await writeFile(join(dir, 'p'), await packageOf('correct horse battery', files));
    assert.equal(await openMoveFile(join(dir, 'p'), 'correct horse battery', join(dir, 'z')), null);
    const zip = await readZip(join(dir, 'z'));
    assert.deepEqual(zip.names.sort(), Object.keys(files).sort());
    for (const [name, data] of Object.entries(files)) assert.deepEqual(await zip.read(name), data);
    assert.equal(await zip.read('nope'), null);
    await zip.close();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a wrong passphrase or a changed byte is refused', async () => {
  const dir = await scratch();
  try {
    const bytes = await packageOf('correct horse battery', { 'a.json': Buffer.from('[1,2,3]') });
    await writeFile(join(dir, 'p'), bytes);
    assert.equal(await openMoveFile(join(dir, 'p'), 'wrong horse battery', join(dir, 'z')), 'move-passphrase-wrong');
    const changed = Buffer.from(bytes);
    changed[changed.length - 30] ^= 1;
    await writeFile(join(dir, 'q'), changed);
    assert.equal(await openMoveFile(join(dir, 'q'), 'correct horse battery', join(dir, 'z2')), 'move-passphrase-wrong');
    await writeFile(join(dir, 'r'), Buffer.from('PK not a package\n'));
    assert.equal(await openMoveFile(join(dir, 'r'), 'correct horse battery', join(dir, 'z3')), 'move-not-a-package');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('the ZIP inside is a plain one (stored entries a common unzip reads)', async () => {
  const zip = new ZipWriter();
  const bytes = Buffer.concat([...zip.add('README.txt', Buffer.from('hi')), zip.finish()]);
  assert.equal(bytes.readUInt32LE(0), 0x04034b50);
  assert.equal(bytes.readUInt16LE(8), 0);
  assert.equal(bytes.readUInt32LE(bytes.length - 22), 0x06054b50);
  const dir = await scratch();
  try {
    await writeFile(join(dir, 'z'), bytes);
    const read = await readZip(join(dir, 'z'));
    assert.equal((await read.read('README.txt'))?.toString(), 'hi');
    await read.close();
    assert.ok((await readFile(join(dir, 'z'))).includes(Buffer.from('README.txt')));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('passphrases are long enough', () => {
  assert.equal(passphraseError('short'), 'move-passphrase-short');
  assert.equal(passphraseError(undefined), 'move-passphrase-short');
  assert.equal(passphraseError('twelve chars'), null);
});

const t = (name: string, refs: Record<string, string> = {}, idColumn: string | null = 'id', nullable: Record<string, boolean> = {}): MoveTable => ({
  name,
  idColumn,
  refs,
  columns: ['id', 'organization_id', ...Object.keys(refs)].map((c) => ({ name: c, type: 'uuid', nullable: nullable[c] ?? true, hasDefault: false })),
});

test('tables come after those they refer to; a cycle is refused', () => {
  const order = tableOrder([
    t('bills', { person_id: 'club.persons', household_id: 'club.households' }),
    t('persons', { household_id: 'club.households', organization_id: 'public.organizations' }),
    t('households'),
    t('notes', { parent_id: 'club.notes' }),
  ], 'club');
  assert.ok(order.indexOf('households') < order.indexOf('persons'));
  assert.ok(order.indexOf('persons') < order.indexOf('bills'));
  assert.ok(order.includes('notes'));
  assert.throws(() => tableOrder([t('a', { b_id: 'club.b' }), t('b', { a_id: 'club.a' })], 'club'), /move-cycle/);
});

test('references are mapped by kind; the core cannot move others', () => {
  assert.deepEqual(refTarget('public.users', 'club'), { kind: 'user' });
  assert.deepEqual(refTarget('public.organizations', 'club'), { kind: 'org' });
  assert.deepEqual(refTarget('club.persons', 'club'), { kind: 'own', table: 'club.persons' });
  assert.equal(refTarget('public.absences', 'club'), null);
  assert.equal(refTarget('hr.reviews', 'club'), null);
  // Another moving part's table: a lead's customer.
  assert.deepEqual(refTarget('public.customers', 'sales', new Set(['public.customers'])), { kind: 'own', table: 'public.customers' });
  assert.equal(refTarget('public.customers', 'sales'), null);
  // The core's parts name only the core's tables that move: a work time its department, not a table that stays.
  assert.deepEqual(refTarget('public.departments', 'public', new Set(['public.departments'])), { kind: 'own', table: 'public.departments' });
  assert.equal(refTarget('public.workflows', 'public', new Set(['public.departments'])), null);
});

test('the time records come after what they hang on: locations, departments, projects, timesheet periods', () => {
  const order = moveOrder([
    { name: 'public.work_time_months', refs: ['public.users', 'public.timesheet_periods'] },
    { name: 'public.timesheet_documents', refs: ['public.documents', 'public.timesheet_periods', 'public.users'] },
    { name: 'public.timesheet_periods', refs: ['public.users'] },
    { name: 'public.employee_assignments', refs: ['public.departments', 'public.locations', 'public.users'] },
    { name: 'public.org_holidays', refs: ['public.locations'] },
    { name: 'public.absence_blocks', refs: ['public.departments', 'public.projects', 'public.teams'] },
    { name: 'public.project_times', refs: ['public.projects', 'public.subprojects', 'public.users'] },
    { name: 'public.subprojects', refs: ['public.projects'] },
    { name: 'public.projects', refs: ['public.customers'] },
    { name: 'public.departments', refs: ['public.users'] },
    { name: 'public.locations', refs: [] },
  ]);
  const before = (a: string, b: string) => assert.ok(order.indexOf(`public.${a}`) < order.indexOf(`public.${b}`), `${a} before ${b}`);
  before('timesheet_periods', 'work_time_months');
  before('timesheet_periods', 'timesheet_documents');
  before('locations', 'org_holidays');
  before('locations', 'employee_assignments');
  before('departments', 'employee_assignments');
  before('departments', 'absence_blocks');
  before('projects', 'absence_blocks');
  before('subprojects', 'project_times');
});

test('the parts move in one order: customers before the projects naming them, both before the leads of a module', () => {
  const order = moveOrder([
    { name: 'sales.leads', refs: ['public.customers', 'public.users'] },
    { name: 'public.customer_notes', refs: ['public.customers', 'public.projects'] },
    { name: 'public.projects', refs: ['public.customers', 'public.customer_contacts'] },
    { name: 'public.customer_contacts', refs: ['public.customers'] },
    { name: 'public.customers', refs: ['public.organizations'] },
  ]);
  assert.equal(order[0], 'public.customers');
  assert.ok(order.indexOf('public.customer_contacts') < order.indexOf('public.projects'));
  assert.ok(order.indexOf('public.projects') < order.indexOf('public.customer_notes'));
  assert.ok(order.indexOf('public.customers') < order.indexOf('sales.leads'));
});

test('a row gets a new id and its references the new ones', () => {
  const ids = new IdMap();
  ids.set('own:club.persons', 'p1', 'P1');
  ids.set('user', 'u1', 'U1');
  const table = t('bills', { organization_id: 'public.organizations', person_id: 'club.persons', sent_by: 'public.users', parent_id: 'club.bills', person_ids: 'club.persons' }, 'id', { organization_id: false });
  const refs = Object.fromEntries(Object.entries(table.refs).map(([c, r]) => [c, refTarget(r, 'club')!]));
  const out = remapRow({ id: 'b1', organization_id: 'old-org', person_id: 'P1'.toLowerCase(), sent_by: 'u1', parent_id: 'b0', person_ids: ['p1', 'gone'] }, table, refs, ids, 'new-org', 'own:club.bills');
  assert.notEqual(out.row.id, 'b1');
  assert.equal(ids.get('own:club.bills', 'b1'), out.row.id);
  assert.equal(out.row.organization_id, 'new-org');
  assert.equal(out.row.sent_by, 'U1');
  assert.deepEqual(out.row.person_ids, ['P1']);
  assert.equal(out.row.parent_id, null);
  assert.deepEqual(out.deferred, { parent_id: 'b0' });
  assert.deepEqual(out.missing, []);
  const strict = t('work', { person_id: 'club.persons' }, 'id', { person_id: false });
  const missing = remapRow({ id: 'w', person_id: 'nobody' }, strict, { person_id: { kind: 'own', table: 'club.persons' } }, ids, 'o', 'own:club.work');
  assert.deepEqual(missing.missing, ['person_id']);
});

test('a package fits a table that has its columns and needs no others', () => {
  const target: MoveTable = { name: 'x', idColumn: 'id', refs: {}, columns: [
    { name: 'id', type: 'uuid', nullable: false, hasDefault: true },
    { name: 'a', type: 'text', nullable: true, hasDefault: false },
    { name: 'b', type: 'text', nullable: false, hasDefault: true },
    { name: 'c', type: 'text', nullable: false, hasDefault: false },
  ] };
  assert.deepEqual(columnMismatch(['id', 'a', 'c'], target), []);
  assert.deepEqual(columnMismatch(['id', 'a', 'c', 'gone'], target), ['x.gone']);
  assert.deepEqual(columnMismatch(['id', 'a'], target), ['x.c?']);
});

const user = (id: string, email: string, more: Partial<MovedUser> = {}): MovedUser => ({
  id, email, displayName: id, firstName: null, middleName: null, lastName: null, locale: 'de', timezone: 'Europe/Zurich',
  status: 'active', isActive: true, joinedAt: null, startDate: null, exitAt: null, roles: [], ...more,
});

test('people are taken by address: members here, accounts elsewhere invited, the others new', () => {
  const plans = planUsers(
    [user('1', 'Owner@Club.ch'), user('2', 'board@club.ch'), user('3', 'coach@club.ch')],
    new Map([['owner@club.ch', 'me']]),
    new Set(['board@club.ch']),
  );
  assert.deepEqual(plans.get('1'), { kind: 'existing', userId: 'me' });
  assert.deepEqual(plans.get('2'), { kind: 'elsewhere' });
  assert.deepEqual(plans.get('3'), { kind: 'new' });
  assert.equal(invitesUser(user('4', 'a@b.ch'), '2026-12-09'), true);
  assert.equal(invitesUser(user('4', 'a@b.ch', { exitAt: '2026-01-01T00:00:00Z' }), '2026-12-09'), false);
  assert.equal(invitesUser(user('4', 'a@b.ch', { status: 'suspended' }), '2026-12-09'), false);
});

test('a document keyed to a person names them', () => {
  assert.equal(documentPerson('ks:local:1:org:0b6c5f3e-1111-2222-3333-444455556666'), '0b6c5f3e-1111-2222-3333-444455556666');
  assert.equal(documentPerson('ks:local:1:org'), null);
  assert.equal(documentPerson('abc123'), null);
});

test('the file is named by the organization and the day', () => {
  assert.equal(moveFileName('fc-social', '2026-12-09'), 'fc-social-move-2026-12-09.orgmove');
  assert.equal(moveFileName('Verein Süd / Ost', '2026-12-09'), 'Verein-Sud-Ost-move-2026-12-09.orgmove');
  assert.equal(moveFileName('', '2026-12-09'), 'organization-move-2026-12-09.orgmove');
});

test('a person moves with the organization own birth date and personnel number, nothing else and only well-formed', () => {
  assert.deepEqual(movedPersonal({ birthDate: '1964-03-15', personnelNumber: ' 1010 ', socialSecurityNumber: '756.1234.5678.97' }), { birthDate: '1964-03-15', personnelNumber: '1010' });
  assert.deepEqual(movedPersonal({ birthDate: '15.03.1964', personnelNumber: '' }), {});
  assert.deepEqual(movedPersonal(null), {});
  assert.deepEqual(MOVED_PERSONAL_KEYS, ['birthDate', 'personnelNumber']);
});

test('a part brings only the static data lists it names, well-formed', () => {
  const list = { entity: 'absences', enumName: 'absence_type', values: { vacation: {}, training: { approval: false } }, translation: { de: { training: 'Weiterbildung' } }, description: {}, dialogWidth: null };
  assert.deepEqual(movedStaticData([list], ['absences.absence_type']), [list]);
  assert.deepEqual(movedStaticData([{ ...list, enumName: 'flow_type' }], ['absences.absence_type']), []);
  assert.deepEqual(movedStaticData([{ ...list, values: [] }], ['absences.absence_type']), []);
  assert.deepEqual(movedStaticData([{ ...list, dialogWidth: 99 }], ['absences.absence_type']), []);
  assert.deepEqual(movedStaticData([list], undefined), []);
});

test('a list keeps only departments that moved, and refuses when it would show to everyone', () => {
  const id = (t: string, old: string) => (t === 'public.departments' && old === 'd1' ? 'D1' : null);
  assert.deepEqual(moveListDepartments(['d1', 'd2'], id), ['D1']);
  assert.deepEqual(moveListDepartments([], id), []);
  assert.throws(() => moveListDepartments(['d2'], id), (e: unknown) => e instanceof MoveRefusal && e.code === 'move-reference-missing');
});

test('stock and stocktakings follow the people, club members and entries that moved', () => {
  const id = (t: string, old: string) => ({ 'users:u1': 'U1', 'club.persons:p1': 'P1', 'public.list_entries:e1': 'E1' } as Record<string, string>)[`${t}:${old}`] ?? null;
  assert.deepEqual(moveEntryStock({ quantity: 2, keeperUserId: 'u1', countedBy: 'gone' }, id), { quantity: 2, keeperUserId: 'U1' });
  assert.deepEqual(moveEntryStock({ keeperRef: 'club:p1', keeperName: 'Anna' }, id), { keeperRef: 'club:P1', keeperName: 'Anna' });
  assert.deepEqual(moveEntryStock({ keeperRef: 'club:p2', keeperName: 'Ben' }, id), { keeperName: 'Ben' });
  assert.deepEqual(moveCountLines({ e1: { quantity: 3, found: true, by: 'u1' }, e2: { quantity: 1, found: true, by: 'u1' } }, id), { E1: { quantity: 3, found: true, by: 'U1' } });
});

test('a date series gets one new id for all its dates, per import', () => {
  const a = () => null;
  const b = () => null;
  assert.equal(moveSeriesId('s1', a), moveSeriesId('s1', a));
  assert.notEqual(moveSeriesId('s1', a), 's1');
  assert.notEqual(moveSeriesId('s1', a), moveSeriesId('s1', b));
});

test('a person moves with the basic data the file brings, an older file with its Personalien', () => {
  assert.deepEqual(movedBasicdata({ basicdata: { street: 'Bahnhofstrasse', orgs: { x: {} } } }), { street: 'Bahnhofstrasse' });
  assert.deepEqual(movedBasicdata({ personal: { birthDate: '1964-03-15' } }), { birthDate: '1964-03-15' });
  assert.deepEqual(movedBasicdata({}), {});
});

test('the target takes the sections the importer edits for everyone, its own keys apart', () => {
  const groupOf = (k: string) => ({ birthDate: 'personalien', personnelNumber: 'personalien', street: 'address', iban: 'bank' } as Record<string, string>)[k] ?? null;
  const data = { birthDate: '1964-03-15', personnelNumber: '1010', street: 'Bahnhofstrasse', iban: 'CH44', shoeSize: 42 };
  const own = ['birthDate', 'personnelNumber', 'shoeSize'];
  assert.deepEqual(splitBasicdata(data, groupOf, (g) => g === 'personalien' || g === 'address', own),
    { flat: { street: 'Bahnhofstrasse' }, own: { birthDate: '1964-03-15', personnelNumber: '1010' }, left: true });
  assert.deepEqual(splitBasicdata(data, groupOf, () => true, own),
    { flat: { street: 'Bahnhofstrasse', iban: 'CH44' }, own: { birthDate: '1964-03-15', personnelNumber: '1010', shoeSize: 42 }, left: false });
});

test('a plugin with no module of its own (the books) is reached through the modules that require it', () => {
  clearMoveSources();
  registerMoveSource({ id: 'books', module: 'books', schema: 'books', objects: [], always: true, requires: [] });
  registerMoveSource({ id: 'club', module: 'club', schema: 'club', objects: ['nav.club', 'nav.clubMe'], requires: ['books'] });
  registerMoveSource({ id: 'notes', module: 'notes', schema: 'notes', objects: ['nav.notes'], requires: [] });
  const books = moveSources().find((s) => s.id === 'books')!;
  assert.equal(books.always, true);
  assert.deepEqual(books.objects, ['nav.club', 'nav.clubMe']);
  assert.deepEqual(books.objectsOf, { club: ['nav.club', 'nav.clubMe'] });
  clearMoveSources();
});

test('a required plugin with a module of its own (accounting) is reached through it or through the modules that require it', () => {
  clearMoveSources();
  registerMoveSource({ id: 'accounting', module: 'accounting', schema: 'accounting', objects: ['nav.accounting'], always: true, requires: [] });
  registerMoveSource({ id: 'club', module: 'club', schema: 'club', objects: ['nav.club'], requires: ['accounting'] });
  const books = moveSources().find((s) => s.id === 'accounting')!;
  assert.deepEqual(books.objectsOf, { club: ['nav.club'], accounting: ['nav.accounting'] });
  assert.deepEqual(books.objects, ['nav.club', 'nav.accounting']);
  assert.equal(moveSources().find((s) => s.id === 'club')!.objectsOf, undefined);
  clearMoveSources();
});

test('the teams a project or a date names all come along, else it is refused (without them it would be for everyone)', () => {
  const id = (table: string, old: string) => (table === 'teams' && old === 't1' ? 'T1' : null);
  assert.deepEqual(moveTeams('projects', ['t1'], id), ['T1']);
  assert.deepEqual(moveTeams('projects', [], id), []);
  assert.throws(() => moveTeams('events', ['t1', 't2'], id), (e: unknown) => e instanceof MoveRefusal && e.code === 'move-reference-missing');
});
