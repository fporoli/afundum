// A customer's project time for its overview's Times tab (customers.controller.ts, docs/dev/FEATURES.md "Customers"):
// the entries on its projects in a month, each with its person only for whoever may see that person's project time;
// the others' time summed per project and subproject, without names or texts.

/** One entry as the query gives it (its day in its person's time zone). */
export interface CustomerTimeRow {
  id: string;
  user_id: string;
  user_name: string;
  project_id: string;
  project_name: string;
  project_owner_id: string | null;
  subproject_id: string | null;
  subproject_name: string | null;
  subproject_owner_id: string | null;
  day: string;
  start_time: string;
  end_time: string;
  minutes: number | string;
  description: string | null;
  comment: string | null;
}

export interface CustomerTimeEntry {
  id: string;
  date: string;
  start: string;
  end: string;
  minutes: number;
  projectId: string;
  projectName: string;
  subprojectId: string | null;
  subprojectName: string | null;
  userName: string;
  text: string | null;
}

/** The time of the people the caller does not see, per project and subproject. */
export interface CustomerTimeOthers {
  projectId: string;
  projectName: string;
  subprojectId: string | null;
  subprojectName: string | null;
  minutes: number;
  entries: number;
}

/** `YYYY-MM` of a month, or null. */
export function validMonth(v: unknown): string | null {
  return typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : null;
}

/** The first day of a month and of the next one (YYYY-MM-DD). */
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
  return { from: `${month}-01`, to: `${next}-01` };
}

/**
 * The entries the caller may see with their person, and the rest summed. Seen: one's own, a person the caller may see
 * (`visible`: 'all' or the ids `listableUserIds` gives for `nav.time`), and every entry on a project or subproject the
 * caller leads (they review its project time).
 */
export function splitCustomerTimes(rows: readonly CustomerTimeRow[], callerId: string, visible: 'all' | readonly string[]): {
  entries: CustomerTimeEntry[]; others: CustomerTimeOthers[]; minutes: number;
} {
  const sees = (r: CustomerTimeRow) => visible === 'all' || r.user_id === callerId || visible.includes(r.user_id)
    || r.project_owner_id === callerId || (r.subproject_owner_id != null && r.subproject_owner_id === callerId);
  const entries: CustomerTimeEntry[] = [];
  const others = new Map<string, CustomerTimeOthers>();
  let total = 0;
  for (const r of rows) {
    const minutes = Math.round(Number(r.minutes));
    total += minutes;
    if (sees(r)) {
      entries.push({
        id: r.id, date: r.day, start: r.start_time, end: r.end_time, minutes, projectId: r.project_id, projectName: r.project_name,
        subprojectId: r.subproject_id, subprojectName: r.subproject_name, userName: r.user_name, text: r.description || r.comment || null,
      });
      continue;
    }
    const key = `${r.project_id}:${r.subproject_id ?? ''}`;
    const o = others.get(key) ?? { projectId: r.project_id, projectName: r.project_name, subprojectId: r.subproject_id, subprojectName: r.subproject_name, minutes: 0, entries: 0 };
    o.minutes += minutes;
    o.entries += 1;
    others.set(key, o);
  }
  return { entries, others: [...others.values()].sort((a, b) => a.projectName.localeCompare(b.projectName) || (a.subprojectName ?? '').localeCompare(b.subprojectName ?? '')), minutes: total };
}
