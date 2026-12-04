import { AsyncLocalStorage } from 'node:async_hooks';
import { sql, type SQL } from 'drizzle-orm';

/**
 * The business clock: "now" and "today" for what a company does (work time and balances, flows and their steps, a
 * manager on a day, the history). It is the real time, except inside `clock.at(...)`, which only code in the API's own
 * process can call (the Whale simulation, tests): no request can set it, on purpose.
 *
 * Technical time stays real and never reads this clock: sessions, tokens and invitations expiring, two-step login,
 * rate limits, the timers' own "last ran". Faking those would be a hole, not a feature.
 *
 * In SQL, `sqlNow()` / `sqlToday()` stand for `now()` / `CURRENT_DATE` (a parameter: the database's own clock is
 * the real one).
 */
const storage = new AsyncLocalStorage<() => Date>();

export const clock = {
  /** The business time now. */
  now(): Date {
    const at = storage.getStore();
    return at ? at() : new Date();
  },

  /**
   * Runs `fn` (and everything it awaits) at another time: a fixed moment, or a function asked at every `now()`
   * (the simulation lets its day's time run on).
   */
  at<T>(time: Date | (() => Date), fn: () => T): T {
    const at = typeof time === 'function' ? time : () => new Date(time.getTime());
    return storage.run(at, fn);
  },

  /** Whether a time is set (inside `clock.at`). */
  isSet(): boolean {
    return storage.getStore() !== undefined;
  },
};

/** The business time now, for SQL (instead of `now()`). */
/** A time zone's name (`Europe/Zurich`, `UTC`), never an organization's id. */
const TIME_ZONE_NAME = /\/|^(UTC|GMT)$/;

export function sqlNow(): SQL {
  return sql`${clock.now().toISOString()}::timestamptz`;
}

/**
 * An organization's time zone in SQL (`organizations.time_zone`, docs/dev/COUNTRIES.md): `org` is its id, a value
 * or a column of the query (`sql\`a.organization_id\``). UTC for an unknown organization.
 */
export function sqlOrgZone(org: string | SQL): SQL {
  // A time zone where the id belongs (the signature before plugin API 4) would fail only in the database: say so here.
  if (typeof org === 'string' && TIME_ZONE_NAME.test(org)) throw new Error(`sqlToday/sqlOrgZone: an organization's id, not ${JSON.stringify(org.slice(0, 40))}`);
  const id = typeof org === 'string' ? sql`${org}::uuid` : org;
  return sql`COALESCE((SELECT tz_org.time_zone FROM organizations tz_org WHERE tz_org.id = ${id}), 'UTC')`;
}

/**
 * Today's date in an organization's time zone by the business clock, for SQL (instead of `CURRENT_DATE`, which is
 * the database's and in UTC). `org` as for `sqlOrgZone`.
 */
export function sqlToday(org: string | SQL): SQL {
  return sql`(${clock.now().toISOString()}::timestamptz AT TIME ZONE ${sqlOrgZone(org)})::date`;
}

/** The time of day now (HH:MM, 24 hours) in a time zone by the business clock. */
export function timeIn(timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(clock.now());
}

/** Today's date (YYYY-MM-DD) in a time zone by the business clock. */
export function todayIn(timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(clock.now());
}
