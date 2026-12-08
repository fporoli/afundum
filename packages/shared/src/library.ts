// The organization's library (module "library", docs/dev/FEATURES.md "Library"): folders of files at three levels,
// e.g. a club's statutes for everyone, its minutes for the members and its bills for the board. The API
// (library.controller.ts) and the web (Library.tsx) apply the same rules from here.

/** Who sees a folder: anyone with its link (no login), every member, or the board (`section.library.board`). */
export const LIBRARY_LEVELS = ['public', 'members', 'board'] as const;
export type LibraryLevel = (typeof LIBRARY_LEVELS)[number];

export function isLibraryLevel(v: unknown): v is LibraryLevel {
  return typeof v === 'string' && (LIBRARY_LEVELS as readonly string[]).includes(v);
}

/** A folder a new library starts with, named in the four languages (the core's, or a module's: `ApiPlugin.libraryFolders`). */
export interface LibraryFolderDefault {
  level: LibraryLevel;
  names: { en: string; de: string; fr: string; it: string };
}

/** The core's start when no module brings folders of its own: one folder for the members. */
export const CORE_LIBRARY_FOLDERS: readonly LibraryFolderDefault[] = [
  { level: 'members', names: { en: 'Documents', de: 'Dokumente', fr: 'Documents', it: 'Documenti' } },
];

/** The name in a language (`de-CH` -> `de`), English when it has none. */
export function folderNameIn(f: LibraryFolderDefault, locale: string | null | undefined): string {
  const lang = String(locale ?? '').slice(0, 2).toLowerCase();
  return (f.names as Record<string, string | undefined>)[lang] ?? f.names.en;
}

/** The folders a library starts with: the modules' (in their order, once per level and name), else the core's. */
export function startingFolders(fromModules: readonly (readonly LibraryFolderDefault[])[]): LibraryFolderDefault[] {
  const out: LibraryFolderDefault[] = [];
  const seen = new Set<string>();
  for (const list of fromModules) {
    for (const f of list) {
      const key = `${f.level}:${f.names.en.toLowerCase()}`;
      if (!isLibraryLevel(f.level) || seen.has(key)) continue;
      seen.add(key);
      out.push(f);
    }
  }
  return out.length ? out : [...CORE_LIBRARY_FOLDERS];
}

/** The levels one sees: public and members with the library, board with `section.library.board`. */
export function levelsSeen(seesBoard: boolean): LibraryLevel[] {
  return seesBoard ? ['public', 'members', 'board'] : ['public', 'members'];
}

/** A folder's or file's name as stored: trimmed, single-spaced, without path or control characters; null when empty or too long. */
export function cleanLibraryName(v: unknown, max = 200): string | null {
  if (typeof v !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const s = v.replace(/[\u0000-\u001f\u007f/\\]/g, ' ').replace(/\s+/g, ' ').trim();
  return s && s.length <= max ? s : null;
}

/** A renamed file keeps its extension when the new name has none (`Protokoll` for `x.pdf` -> `Protokoll.pdf`). */
export function keepExtension(newName: string, oldName: string): string {
  const ext = /\.[A-Za-z0-9]{1,8}$/.exec(oldName)?.[0];
  return ext && !/\.[A-Za-z0-9]{1,8}$/.test(newName) ? `${newName}${ext}` : newName;
}
