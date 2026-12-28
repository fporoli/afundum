import { Injectable, Logger, type OnModuleInit, Optional } from '@nestjs/common';
import { rulebooks, type Rulebook } from '@apensum/shared/country';
import { addDays } from '@apensum/shared/worktime';
import { todayIn } from './clock';
import { organizations } from './db/schema';
import { DbService, runAsSystem, runInOrg, type Db } from './db.service';
import { JobsService } from './jobs.service';
import { NotificationsService } from './notifications.service';
import { RulebooksService, type RulebookPerson } from './rulebooks.service';

/** The day of the month from which the month before is checked: until then times are still being entered. */
const FROM_DAY = 5;

/** The month a pass on `today` checks, as [from, toExclusive), or null in a month's first days. Pure, for the tests. */
export function monthToCheck(today: string): { from: string; toExclusive: string } | null {
  if (Number(today.slice(8, 10)) < FROM_DAY) return null;
  const toExclusive = `${today.slice(0, 7)}-01`;
  return { from: `${addDays(toExclusive, -1).slice(0, 7)}-01`, toExclusive };
}

/**
 * The monthly pass of the rulebooks (docs/dev/AI.md "Rulebooks"): once per person and month, the month that is over
 * against what HR saved about the person, without the AI. Only a finding (against a rule, or unclear) tells somebody:
 * whoever may see the person in the list; the notification says whose month to look at, never what was found.
 */
@Injectable()
export class RulebookMonthsService implements OnModuleInit {
  private readonly logger = new Logger('RulebookMonths');

  constructor(
    private readonly db: DbService,
    private readonly service: RulebooksService,
    private readonly notifications: NotificationsService,
    @Optional() private readonly jobs?: JobsService,
  ) {}

  onModuleInit(): void {
    this.jobs?.register({ name: 'core.rulebookMonths', everyMs: 6 * 60 * 60_000, firstAfterMs: 15 * 60_000, run: () => this.run() });
  }

  /** How many people's months were checked. */
  async run(): Promise<number> {
    const orgs = await runAsSystem(this.db, (db) => db.select({ id: organizations.id, country: organizations.country, timeZone: organizations.time_zone }).from(organizations));
    let checked = 0;
    for (const org of orgs ?? []) {
      const books = rulebooks(org.country);
      const month = books.length ? monthToCheck(todayIn(org.timeZone)) : null;
      if (!month) continue;
      for (const book of books) {
        try {
          checked += await this.checkMonth(org.id, book, month);
        } catch (err) {
          this.logger.warn(`rulebook ${book.key} of org ${org.id} failed: ${err instanceof Error ? err.message : err}`);
        }
      }
    }
    return checked;
  }

  /** Each person in a transaction of their own: one that fails keeps the others' marks, so nobody is told twice. */
  private async checkMonth(orgId: string, book: Rulebook, month: { from: string; toExclusive: string }): Promise<number> {
    const people = await runInOrg(this.db, orgId, async (db) => {
      await this.service.dropOutgrown(db, orgId, book, month.from);
      return this.service.unchecked(db, orgId, book, month.from);
    }) ?? [];
    let readers = null as Map<string, Set<string>> | null;
    let checked = 0;
    for (const person of people) {
      try {
        const found = await runInOrg(this.db, orgId, async (db) => {
          const finding = await this.finds(db, orgId, book, person, month);
          if (finding) readers ??= await this.service.readers(db, orgId, book, month.from);
          await this.service.markChecked(db, orgId, book, person.id, month.from);
          return finding;
        });
        checked++;
        if (found) await this.tell(orgId, book, person, month.from, [...(readers ?? [])].filter(([, sees]) => sees.has(person.id)).map(([id]) => id));
      } catch (err) {
        this.logger.warn(`rulebook ${book.key} of a person in org ${orgId} failed: ${err instanceof Error ? err.message : err}`);
      }
    }
    return checked;
  }

  private async finds(db: Db, orgId: string, book: Rulebook, person: RulebookPerson, { from, toExclusive }: { from: string; toExclusive: string }): Promise<boolean> {
    const saved = await this.service.saved(db, orgId, book, person.id);
    const { verdicts } = await this.service.check(db, orgId, null, book, person, from, toExclusive, saved?.context ?? '', saved);
    return verdicts.some((v) => v.status !== 'excepted');
  }

  private async tell(orgId: string, book: Rulebook, person: RulebookPerson, from: string, recipientUserIds: string[]): Promise<void> {
    const month = `${from.slice(5, 7)}.${from.slice(0, 4)}`;
    await this.notifications.notifyMany({
      organizationId: orgId, recipientUserIds, type: 'rulebook.month',
      title: `Please check the recorded times of ${person.name} in ${month}`,
      text: { key: 'notice.rulebook.month', vars: { name: person.name, month } },
      sourceTable: 'rulebook_circumstances', sourceTableUuid: person.id,
      data: { rulebook: book.key, month: from.slice(0, 7) },
    });
  }
}
