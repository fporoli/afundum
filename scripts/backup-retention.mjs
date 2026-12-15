#!/usr/bin/env node
// Which backups to delete on the backup host (.github/workflows/backup.yml). A backup is the pair
// <stamp>-db.dump.age and <stamp>-documents.tar.age, stamp = YYYYMMDDTHHMMSSZ (UTC). Kept: every backup of
// the 48 hours before the newest one (the hourly ones), and the newest backup of each of the 7 newest days,
// of the 4 newest ISO weeks and of the 12 newest months that have one. Counted from the newest backup and over
// the days that have one, not from today, so backups that stop for a while are not all deleted. Names that are
// not backups are left alone.
// An organization's backups (<prefix>/orgs/<organization id>/<stamp>-org.tar, docs/OPERATIONS.md "Backups") are
// kept the same way, each organization's on its own; an organization that is no longer there (deleted) is counted
// by the calendar from now instead (the 48 hours, 7 days, 4 weeks and 12 months before this run), so its backups
// age out and are gone after the 12 months.
//
//   node scripts/backup-retention.mjs < listing     prints the file names to delete, one per line
//   node scripts/backup-retention.mjs --orgs <file of today's organization ids> --now <stamp> < listing of keys
//                                                   prints the keys of organization backups to delete
import { readFileSync } from 'node:fs';

const NAME = /^(\d{8}T\d{6}Z)-(db\.dump|documents\.tar)\.age$/;
const ORG_KEY = /^(.*\/)?orgs\/([0-9a-f-]{36})\/(\d{8}T\d{6}Z-org\.tar)$/;
export const KEEP = { recentHours: 48, daily: 7, weekly: 4, monthly: 12 };

/** Monday of the stamp's ISO week, as YYYY-MM-DD. */
function weekOf(stamp) {
  const d = new Date(Date.UTC(+stamp.slice(0, 4), +stamp.slice(4, 6) - 1, +stamp.slice(6, 8)));
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** The stamps to keep, newest first. */
export function stampsToKeep(stamps, keep = KEEP) {
  const sorted = [...new Set(stamps)].sort().reverse();
  const kept = new Set();
  if (sorted.length) {
    const from = at(sorted[0]) - keep.recentHours * 3600_000;
    for (const s of sorted) if (at(s) >= from) kept.add(s);
  }
  for (const [period, n] of [
    [(s) => s.slice(0, 8), keep.daily],
    [weekOf, keep.weekly],
    [(s) => s.slice(0, 6), keep.monthly],
  ]) {
    const seen = new Set();
    for (const s of sorted) {
      const p = period(s);
      if (seen.has(p)) continue;
      if (seen.size >= n) break;
      seen.add(p);
      kept.add(s);
    }
  }
  return sorted.filter((s) => kept.has(s));
}

const at = (s) => Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(9, 11), +s.slice(11, 13), +s.slice(13, 15));

/** The stamps to keep counted by the calendar from `now`: for backups that no longer grow (a deleted organization's). */
export function stampsToKeepFromNow(stamps, now, keep = KEEP) {
  const sorted = [...new Set(stamps)].filter((s) => s <= now).sort().reverse();
  const kept = new Set(sorted.filter((s) => at(now) - at(s) <= keep.recentHours * 3600_000));
  const day = (s) => s.slice(0, 8);
  const month = (s) => s.slice(0, 6);
  const DAY = 86_400_000;
  const days = new Set(Array.from({ length: keep.daily }, (_, i) => day(new Date(at(now) - i * DAY).toISOString().replace(/-/g, ''))));
  const weeks = new Set(Array.from({ length: keep.weekly }, (_, i) => weekOf(new Date(at(now) - i * 7 * DAY).toISOString().replace(/-/g, ''))));
  const nowMonth = +now.slice(0, 4) * 12 + +now.slice(4, 6) - 1;
  const inMonths = (s) => nowMonth - (+s.slice(0, 4) * 12 + +s.slice(4, 6) - 1) < keep.monthly;
  for (const [period, inside] of [[day, (s) => days.has(day(s))], [weekOf, (s) => weeks.has(weekOf(s))], [month, inMonths]]) {
    const seen = new Set();
    for (const s of sorted) {
      if (!inside(s) || seen.has(period(s))) continue;
      seen.add(period(s));
      kept.add(s);
    }
  }
  return sorted.filter((s) => kept.has(s));
}

/** The file names (base names) of `names` to delete. */
export function filesToDelete(names, keep = KEEP) {
  const files = names.map((n) => n.trim().split('/').pop()).filter((n) => NAME.test(n));
  const kept = new Set(stampsToKeep(files.map((n) => n.match(NAME)[1]), keep));
  return [...new Set(files)].filter((n) => !kept.has(n.match(NAME)[1])).sort();
}

/**
 * The keys of organization backups to delete: `keys` as listed (…/orgs/<id>/<stamp>-org.tar), `current` today's
 * organization ids, `now` this run's stamp. Other keys are left alone.
 */
export function orgKeysToDelete(keys, current, now, keep = KEEP) {
  const byOrg = new Map();
  for (const key of keys.map((k) => k.trim())) {
    const m = key.match(ORG_KEY);
    if (!m) continue;
    if (!byOrg.has(m[2])) byOrg.set(m[2], []);
    byOrg.get(m[2]).push(key);
  }
  const out = [];
  for (const [org, list] of byOrg) {
    const stamps = list.map((k) => k.match(ORG_KEY)[3].slice(0, 16));
    const kept = new Set(current.has(org) ? stampsToKeep(stamps, keep) : stampsToKeepFromNow(stamps, now, keep));
    for (const k of list) if (!kept.has(k.match(ORG_KEY)[3].slice(0, 16))) out.push(k);
  }
  return out.sort();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const listing = readFileSync(0, 'utf8').split('\n');
  if (args[0] === '--orgs') {
    const now = args[args.indexOf('--now') + 1];
    if (args.indexOf('--now') < 0 || !/^\d{8}T\d{6}Z$/.test(now ?? '')) throw new Error('--now <stamp> is required');
    const current = new Set(readFileSync(args[1], 'utf8').split('\n').map((l) => l.trim()).filter(Boolean));
    for (const key of orgKeysToDelete(listing, current, now)) console.log(key);
  } else {
    for (const name of filesToDelete(listing)) console.log(name);
  }
}
