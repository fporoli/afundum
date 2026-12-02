import { eq } from 'drizzle-orm';
import { countryOf } from '@worktime3/shared/country';
import type { Db } from './db.service';
import { organizations } from './db/schema';

/** An organization's country (`organizations.country`), the default for one without (docs/dev/COUNTRIES.md). */
export async function orgCountry(db: Db, orgId: string): Promise<string> {
  const [row] = await db.select({ country: organizations.country }).from(organizations).where(eq(organizations.id, orgId));
  return countryOf(row?.country);
}
