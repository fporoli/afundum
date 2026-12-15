import { strict as assert } from 'node:assert';
import { test } from 'node:test';
// @ts-expect-error plain JavaScript module without types
import { filesToDelete, orgKeysToDelete, stampsToKeep } from '../../scripts/backup-retention.mjs';

/** One backup a night at 01:30 UTC for `days` days up to 2026-11-23. */
function nightly(days: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(Date.UTC(2026, 10, 23 - i, 1, 30));
    out.push(d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''));
  }
  return out;
}

test('a year of nightly backups keeps 7 days, 4 weeks and 12 months', () => {
  const kept: string[] = stampsToKeep(nightly(400));
  // Days 23..17 Nov; the weeks' newest (Mon 23 Nov is a week's first day: 23, 22, 15, 8 Nov) add 15 and 8 Nov;
  // the months' newest add the last day of each earlier month back to December 2025.
  assert.deepEqual(kept.slice(0, 10).map((s) => s.slice(0, 8)), [
    '20261123', '20261122', '20261121', '20261120', '20261119', '20261118', '20261117', '20261115', '20261108', '20261031',
  ]);
  assert.equal(kept.at(-1)!.slice(0, 8), '20251231');
  assert.equal(kept.length, 7 + 2 + 11);
});

test('backups that stopped long ago are not all deleted', () => {
  const old = ['20240101T013000Z', '20240102T013000Z'];
  assert.deepEqual(stampsToKeep(old), ['20240102T013000Z', '20240101T013000Z']);
});

test('every backup of the last 48 hours stays; before that the newest of a day; files go in pairs; other names stay', () => {
  const names = [
    'backups/prod/20261120T013000Z-db.dump.age',
    'backups/prod/20261120T013000Z-documents.tar.age',
    'backups/prod/20261120T090000Z-db.dump.age',
    'backups/prod/20261120T090000Z-documents.tar.age',
    'backups/prod/20261123T013000Z-db.dump.age',
    'backups/prod/20261123T013000Z-documents.tar.age',
    'backups/prod/20261123T090000Z-db.dump.age',
    'backups/prod/20261123T090000Z-documents.tar.age',
    'backups/prod/20261123T100000Z-db.dump.age.part',
    'backups/prod/notes.txt',
  ];
  assert.deepEqual(filesToDelete(names), ['20261120T013000Z-db.dump.age', '20261120T013000Z-documents.tar.age']);
});

test('hourly backups: two days of them stay, older days keep their newest', () => {
  const stamps: string[] = [];
  for (let day = 18; day <= 23; day++) for (let h = 4; h <= 19; h++) stamps.push(`202611${day}T${String(h).padStart(2, '0')}0000Z`);
  const kept: string[] = stampsToKeep(stamps);
  // 23 Nov 19:00 back to 21 Nov 19:00 (48 h): 16 + 16 + 1; then the newest of 20, 19 and 18 Nov.
  assert.equal(kept.length, 33 + 3);
  assert.ok(kept.includes('20261121T190000Z') && !kept.includes('20261121T180000Z'));
  assert.ok(kept.includes('20261118T190000Z') && !kept.includes('20261118T180000Z'));
});

test("organization backups: each organization's on its own; a deleted one's counted from now", () => {
  const a = '0d06ee0f-0cc5-4553-9336-0ad4269247ff';
  const gone = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
  const keys: string[] = [];
  for (const org of [a, gone]) for (const day of ['20261101', '20261120', '20261123']) keys.push(`b/prod/orgs/${org}/${day}T090000Z-org.tar`);
  keys.push('b/prod/20261101T090000Z-db.dump.age', `b/prod/orgs/${a}/notes.txt`);
  // On 23 Nov a keeps all three (counted from its own newest); the deleted one, by the calendar, its days of
  // the last week and November's newest; a month later only November's newest.
  assert.deepEqual(orgKeysToDelete(keys, new Set([a]), '20261123T100000Z'), [`b/prod/orgs/${gone}/20261101T090000Z-org.tar`]);
  assert.deepEqual(orgKeysToDelete(keys, new Set([a]), '20261223T100000Z'), [
    `b/prod/orgs/${gone}/20261101T090000Z-org.tar`, `b/prod/orgs/${gone}/20261120T090000Z-org.tar`,
  ]);
  // After the 12 months nothing of it is left.
  assert.deepEqual(orgKeysToDelete(keys, new Set([a]), '20271201T100000Z'), keys.filter((k) => k.includes(gone)).sort());
});

test('the instance listing ignores organization backups', () => {
  assert.deepEqual(filesToDelete(['b/prod/orgs/x/20200101T000000Z-org.tar']), []);
});
