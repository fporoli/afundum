// The work time page's hours by day (WorkDaysChart): every day of the range with what covered it, so gaps show.
// Pure, tested in workDays.test.mjs.

/** One day as `GET day-targets` sends it (minutes). */
export interface WorkDay {
  date: string;
  scheduled: number;
  holiday: number;
  absence: number;
  absenceType?: string;
  target: number;
  attended: number;
  notRecorded?: boolean;
  /** The absence is taken from overtime (compensation): it covers the day, but the target stays. */
  fromOvertime?: boolean;
  /** Worked beyond the target on a day that earns no overtime (sickness: `noOvertime`), not credited. */
  forfeited?: number;
}

/** One bar, in hours: attended, then an approved absence and a holiday, and what is missing. */
export interface WorkDayBar {
  date: string;
  /** The attendance the day credits. */
  attended: number;
  /** Worked on top that the day does not credit (no overtime on a sick day): its own part of the bar, above the plan. */
  forfeited: number;
  absence: number;
  holiday: number;
  /**
   * A gap: a past day the person was expected to work (target above 0, time recorded) with no attendance at all,
   * neither covered by an absence nor a holiday; its whole target. A shorter day is flexitime, not a gap.
   */
  missing: number;
  /** A free day (a weekend, a part-timer's day off): nothing scheduled and nothing recorded; the chart leaves it out. */
  off: boolean;
  /**
   * The day's plan (the schedule's hours, 0 without time recording): the target marker. Attendance, absence and
   * holiday together reach it on a full day; a shorter day stays below (flexitime, overtime used up), overtime above.
   */
  planned: number;
}

const hours = (minutes: number) => Math.round((Math.max(0, minutes) / 60) * 100) / 100;

export function workDayBars(days: readonly WorkDay[], today: string): WorkDayBar[] {
  return days.map((d) => ({
    date: d.date,
    attended: hours(d.attended - (d.forfeited ?? 0)),
    forfeited: hours(d.forfeited ?? 0),
    absence: hours(d.absence),
    holiday: hours(d.holiday),
    missing: d.date < today && !d.notRecorded && d.attended === 0 ? hours(d.target - (d.fromOvertime ? d.absence : 0)) : 0,
    off: d.scheduled === 0 && d.attended === 0 && d.absence === 0 && d.holiday === 0,
    planned: d.notRecorded ? 0 : hours(d.scheduled),
  }));
}

/** The day's difference to its plan in minutes (credited attendance, absence and holiday against the scheduled hours). */
export function planDifference(bar: WorkDayBar): number {
  return Math.round((bar.attended + bar.absence + bar.holiday - bar.planned) * 60);
}

/** The gaps among the bars (days), for a count beside the chart. */
export function gapDays(bars: readonly WorkDayBar[]): string[] {
  return bars.filter((b) => b.missing > 0).map((b) => b.date);
}
