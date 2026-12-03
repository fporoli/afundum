import { eq, sql } from 'drizzle-orm';
import { countryOf } from '@apensum/shared/country';
import { validZone } from '@apensum/shared/zones';
import type { Db } from './db.service';
import { organizations } from './db/schema';

/** An organization's country (`organizations.country`), the default for one without (docs/dev/COUNTRIES.md). */
export async function orgCountry(db: Db, orgId: string): Promise<string> {
  const [row] = await db.select({ country: organizations.country }).from(organizations).where(eq(organizations.id, orgId));
  return countryOf(row?.country);
}

/** An organization's time zone (`organizations.time_zone`): its business date follows it. UTC for an unknown one. */
export async function orgTimeZone(db: Db, orgId: string): Promise<string> {
  const [row] = (await db.execute(sql`SELECT time_zone FROM organizations WHERE id = ${orgId}::uuid`)).rows as { time_zone?: string }[];
  return validZone(row?.time_zone ?? 'UTC');
}
