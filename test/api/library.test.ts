import { test } from 'node:test';
import assert from 'node:assert/strict';
import { libraryRights, mayUseLevel } from '../../apps/api/src/library.controller';
import { libraryStartFor, registerLibraryFolders } from '../../apps/api/src/library';
import { CORE_LIBRARY_FOLDERS } from '@apensum/shared/library';

const member = libraryRights(new Set(['nav.library:see:all']));
const board = libraryRights(new Set(['nav.library:edit:all', 'section.library.board:see:all', 'nav.library:see:all']));
const editorOnly = libraryRights(new Set(['nav.library:edit:all']));

test('a member reads the public and the members\' folders, changes none, never the board\'s', () => {
  assert.equal(mayUseLevel(member, 'public'), true);
  assert.equal(mayUseLevel(member, 'members'), true);
  assert.equal(mayUseLevel(member, 'board'), false);
  assert.equal(mayUseLevel(member, 'members', true), false);
});

test('the board reads and changes every level', () => {
  for (const level of ['public', 'members', 'board'] as const) {
    assert.equal(mayUseLevel(board, level), true);
    assert.equal(mayUseLevel(board, level, true), true);
  }
});

test('edit holds see (as every grant does), but not the board\'s folders', () => {
  assert.equal(mayUseLevel(editorOnly, 'members', true), true);
  assert.equal(mayUseLevel(editorOnly, 'board'), false);
});

test('the board\'s grant alone does not open the library', () => {
  const r = libraryRights(new Set(['section.library.board:see:all']));
  assert.equal(r.see, false);
  assert.equal(r.board, false);
});

test('a library starts with the folders of the modules that are on', () => {
  registerLibraryFolders('testclub', [{ level: 'board', names: { en: 'Bills', de: 'Rechnungen', fr: 'Factures', it: 'Fatture' } }]);
  assert.deepEqual(libraryStartFor({ testclub: false }), CORE_LIBRARY_FOLDERS);
  assert.deepEqual(libraryStartFor({ testclub: true }).map((f) => f.names.de), ['Rechnungen']);
});
