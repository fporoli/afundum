/**
 * Which sections of Organization settings show for the organization's modules (OrganizationSettings.tsx): a section
 * that serves some modules only shows while one of them is on; the others always. Pure, so Node tests import it.
 */

/** The core's sections that serve some modules only: work time, holidays and locations serve recording time and absences. */
export const CORE_SECTION_MODULES: Readonly<Record<string, readonly string[]>> = {
  'org.workTime': ['workTime', 'absences', 'projectTime'],
  // The exchange rates serve the plugins that book other currencies (`WebPlugin.usesOrgSettings`); none of the core's.
  'org.exchangeRates': [],
};

/** A plugin as it bears on the sections: its module, its own sections, the core's it uses. */
export interface SettingsPlugin { module: string | null; sections: readonly string[]; uses: readonly string[] }

/** Section id -> the modules it serves (one of them on: shown); a section not named shows always. */
export function sectionModules(plugins: readonly SettingsPlugin[]): Record<string, string[]> {
  const out: Record<string, string[]> = Object.fromEntries(Object.entries(CORE_SECTION_MODULES).map(([k, v]) => [k, [...v]]));
  for (const p of plugins) {
    if (!p.module) continue;
    for (const id of p.sections) (out[id] ??= []).push(p.module);
    for (const id of p.uses) if (out[id]) out[id].push(p.module);
  }
  return out;
}

/** Whether a section shows: not tied to modules, the modules not known yet (loading, offline), or one of its modules on. */
export function sectionShown(id: string, needs: Readonly<Record<string, readonly string[]>>, modules: ReadonlySet<string> | null): boolean {
  const list = needs[id];
  if (!list || !modules) return true;
  return list.some((m) => modules.has(m));
}
