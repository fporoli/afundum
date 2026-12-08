import { sql } from 'drizzle-orm';
import { folderNameIn, startingFolders, type LibraryFolderDefault } from '@apensum/shared/library';
import type { Db } from './db.service';

/**
 * The folders the modules bring to a new library (`ApiPlugin.libraryFolders`, registered by plugins.ts), by module: a
 * club's Public / Members / Board folders. Only the modules on in the organization count.
 */
const MODULE_FOLDERS = new Map<string, readonly LibraryFolderDefault[]>();

export function registerLibraryFolders(module: string, folders: readonly LibraryFolderDefault[]): void {
  MODULE_FOLDERS.set(module, folders);
}

/** The folders a library starts with for these modules (on or off by id). */
export function libraryStartFor(modules: Record<string, boolean>): LibraryFolderDefault[] {
  return startingFolders([...MODULE_FOLDERS.entries()].filter(([m]) => modules[m] === true).map(([, f]) => f));
}

/**
 * Makes the starting folders once, the first time the library is opened (`settings.library.started`): later, folders
 * someone removed stay removed. Names in `locale` (the caller's language).
 */
export async function startLibrary(db: Db, orgId: string, modules: Record<string, boolean>, locale: string | null): Promise<void> {
  const [org] = (await db.execute(sql`
    SELECT (settings -> 'library' ->> 'started') = 'true' AS started FROM organizations WHERE id = ${orgId}::uuid FOR UPDATE`)).rows as { started: boolean | null }[];
  if (!org || org.started) return;
  const folders = libraryStartFor(modules);
  for (const [i, f] of folders.entries()) {
    await db.execute(sql`INSERT INTO library_folders (organization_id, level, name, sort_order) VALUES (${orgId}::uuid, ${f.level}, ${folderNameIn(f, locale)}, ${i})`);
  }
  await db.execute(sql`
    UPDATE organizations SET settings = jsonb_set(COALESCE(settings, '{}'::jsonb), '{library}', COALESCE(settings -> 'library', '{}'::jsonb) || '{"started": true}'::jsonb)
    WHERE id = ${orgId}::uuid`);
}
