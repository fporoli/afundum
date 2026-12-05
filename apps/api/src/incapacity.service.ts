import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { incapacityLaw, type IncapacityLaw, type IncapacityRow, type IncapacitySettings, type IncapacityStatus } from '@apensum/shared/country';
import { resolveIncapacitySettings } from '@apensum/shared/incapacity';
import { parseVacationSettings, probationEnd } from '@apensum/shared/vacation';
import type { Db } from './db.service';
import { AbsencesReadService } from './absences-read.service';
import type { Employment } from './employment.service';

/** One organization's rules and its people's approved sickness and accident absences, to work out statuses on any day. */
export interface IncapacityCalculator {
  law: IncapacityLaw;
  settings: IncapacitySettings;
  /** The approved sickness and accident absences of a person (future ones too: they count for projections). */
  rowsOf(userId: string): readonly IncapacityRow[];
  /** A person's status on `date`: from their start, their probation (HR's date, else the organization's months) and their absences. */
  statusOf(person: Pick<Employment, 'userId' | 'start' | 'probationUntil'>, date: string): IncapacityStatus;
}

/**
 * Salary continuation in sickness and protection against dismissal (docs/dev/COUNTRIES.md "Incapacity"): the
 * country's rules (`laborLaw.incapacity`), the organization's choice among them (`settings.incapacity`) and the approved
 * sickness and accident absences. Nothing is stored. No access check here: the callers check whom the caller may see.
 */
@Injectable()
export class IncapacityService {
  /** The organization's country, its rules (null: the country has none) and its settings. */
  async settings(db: Db, orgId: string): Promise<{ country: string | null; law: IncapacityLaw | null; settings: IncapacitySettings | null; probationMonths: number }> {
    const [row] = (await db.execute(sql`SELECT settings, country FROM organizations WHERE id = ${orgId}::uuid`)).rows as { settings: unknown; country: string | null }[];
    const stored = (row?.settings ?? {}) as Record<string, unknown>;
    return {
      country: row?.country ?? null,
      law: incapacityLaw(row?.country),
      settings: resolveIncapacitySettings(stored.incapacity, row?.country),
      probationMonths: parseVacationSettings(row?.settings, row?.country).probationMonths,
    };
  }

  /** The approved sickness and accident absences per person. */
  async rows(db: Db, orgId: string, userIds: readonly string[]): Promise<Map<string, IncapacityRow[]>> {
    const out = new Map<string, IncapacityRow[]>();
    if (!userIds.length) return out;
    const rows = await new AbsencesReadService().list(db, orgId, { userIds: [...userIds], statuses: ['approved'], types: ['sickness', 'accident'] });
    for (const a of rows) {
      const list = out.get(a.userId) ?? [];
      list.push({ kind: a.type as IncapacityRow['kind'], from: a.from, to: a.to, halfDay: a.halfDay });
      out.set(a.userId, list);
    }
    return out;
  }

  /** A calculator for `userIds`; null where the organization's country has no such rules. */
  async calculator(db: Db, orgId: string, userIds: readonly string[]): Promise<IncapacityCalculator | null> {
    const { law, settings, probationMonths } = await this.settings(db, orgId);
    if (!law || !settings) return null;
    const rowsOf = await this.rows(db, orgId, userIds);
    const rows = (userId: string) => rowsOf.get(userId) ?? [];
    return {
      law,
      settings,
      rowsOf: rows,
      statusOf: (person, date) => law.status(person.start, rows(person.userId), settings, date, probationEnd(person.start, probationMonths, person.probationUntil)),
    };
  }
}
