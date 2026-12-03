/**
 * When a scheduled report (065 `report_schedules`) runs: weekly on a weekday (1 = Monday ... 7 =
 * Sunday) or monthly on a day (1-28), at a full hour of the wall clock in the schedule's time zone,
 * so 06:00 stays 06:00 across daylight saving time. Pure, so it is tested without a database.
 */


export interface ScheduleRule {
  frequency: 'weekly' | 'monthly';
  weekday?: number | null;
  monthDay?: number | null;
  hour: number;
  timeZone: string;
}

// The zone helpers live in @apensum/shared/zones (the country packs use them too).
export { zoneOffsetMinutes, zonedTime, zonedDate } from '@apensum/shared/zones';
import { zonedTime, zoneOffsetMinutes, zonedDate } from '@apensum/shared/zones';

const addDays = (date: string, days: number) => new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)) + days)).toISOString().slice(0, 10);

/** The first run strictly after `after`. */
export function nextRunAt(rule: ScheduleRule, after: Date): Date {
  const today = zonedDate(after, rule.timeZone);
  if (rule.frequency === 'weekly') {
    for (let i = 0; i <= 7; i++) {
      const date = addDays(today, i);
      const weekday = ((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
      if (weekday !== rule.weekday) continue;
      const at = zonedTime(date, rule.hour, rule.timeZone);
      if (at > after) return at;
    }
  } else {
    const day = String(rule.monthDay).padStart(2, '0');
    for (let i = 0; i <= 2; i++) {
      const month = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 + i, 1)).toISOString().slice(0, 7);
      const at = zonedTime(`${month}-${day}`, rule.hour, rule.timeZone);
      if (at > after) return at;
    }
  }
  throw new Error('invalid schedule');
}

/** A schedule from a request body, or the error code. */
export function parseScheduleRule(body: Record<string, unknown>, timeZone: string): ScheduleRule | { error: string } {
  const frequency = body.frequency;
  const hour = Number(body.hour ?? 6);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return { error: 'invalid-schedule' };
  if (frequency === 'weekly') {
    const weekday = Number(body.weekday);
    if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7) return { error: 'invalid-schedule' };
    return { frequency, weekday, hour, timeZone };
  }
  if (frequency === 'monthly') {
    const monthDay = Number(body.monthDay);
    if (!Number.isInteger(monthDay) || monthDay < 1 || monthDay > 28) return { error: 'invalid-schedule' };
    return { frequency, monthDay, hour, timeZone };
  }
  return { error: 'invalid-schedule' };
}
