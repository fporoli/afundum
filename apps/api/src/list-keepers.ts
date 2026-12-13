import type { Db } from './db.service';
import { modulesOf } from './modules-of';

/**
 * People a module knows who may keep a list's things (`ApiPlugin.listKeepers`, docs/PLUGINS.md "List keepers"), e.g. a
 * club's register, whose members mostly have no account: the Lists page offers them as "Kept by" besides the
 * organization's people, the entry stores `<module>:<id>` (`keeperRef`) with the name as it was, and the list shows the
 * name the module gives now. Asked only while the module is on.
 */
export interface ListKeeperSource {
  /**
   * Whom the caller may pick (`group`: the heading the picker shows them under, in `language`); none when the caller may
   * not see them (e.g. who does not see the club's register). At most a few thousand, sorted.
   */
  people(db: Db, query: { orgId: string; callerId: string; language: string }): Promise<{ group: string; people: { id: string; name: string; hint?: string }[] }>;
  /** The names of these ids now, for whoever sees the list (those it no longer knows left out). */
  names(db: Db, query: { orgId: string; ids: readonly string[] }): Promise<Map<string, string>>;
}

const SOURCES = new Map<string, ListKeeperSource>();

/** Registers a module's keepers (ApiPlugin.listKeepers). */
export function registerListKeepers(module: string, source: ListKeeperSource): void {
  SOURCES.set(module, source);
}

/** For tests. */
export function clearListKeepers(): void {
  SOURCES.clear();
}

/** The modules on in this organization that have keepers. */
async function sourcesOn(db: Db, orgId: string): Promise<[string, ListKeeperSource][]> {
  if (!SOURCES.size) return [];
  const modules = await modulesOf(db, orgId);
  return [...SOURCES.entries()].filter(([m]) => modules[m] === true);
}

/** What the caller may pick from each module on, by group; a module that fails is logged and left out. */
export async function listKeeperGroups(db: Db, query: { orgId: string; callerId: string; language: string }): Promise<{ group: string; people: { ref: string; name: string; hint?: string }[] }[]> {
  const out: { group: string; people: { ref: string; name: string; hint?: string }[] }[] = [];
  for (const [module, source] of await sourcesOn(db, query.orgId)) {
    try {
      const g = await source.people(db, query);
      if (g.people.length) out.push({ group: g.group, people: g.people.map((p) => ({ ref: `${module}:${p.id}`, name: p.name, ...(p.hint ? { hint: p.hint } : {}) })) });
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`listKeepers of ${module} failed: ${err instanceof Error ? err.message : err}`);
    }
  }
  return out;
}

/** The names now of these refs (`<module>:<id>`), by ref; a module that is off, failing or no longer knowing one leaves it out. */
export async function listKeeperNames(db: Db, orgId: string, refs: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!refs.length) return out;
  const byModule = new Map<string, string[]>();
  for (const ref of new Set(refs)) {
    const i = ref.indexOf(':');
    if (i < 1) continue;
    const ids = byModule.get(ref.slice(0, i)) ?? [];
    ids.push(ref.slice(i + 1));
    byModule.set(ref.slice(0, i), ids);
  }
  for (const [module, source] of await sourcesOn(db, orgId)) {
    const ids = byModule.get(module);
    if (!ids) continue;
    try {
      for (const [id, name] of await source.names(db, { orgId, ids })) out.set(`${module}:${id}`, name);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`listKeepers of ${module} failed: ${err instanceof Error ? err.message : err}`);
    }
  }
  return out;
}
