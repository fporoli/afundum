import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CORE_LIBRARY_FOLDERS, cleanLibraryName, folderNameIn, keepExtension, levelsSeen, startingFolders } from './library.ts';

const club = [
  { level: 'public', names: { en: 'Documents', de: 'Dokumente', fr: 'Documents', it: 'Documenti' } },
  { level: 'board', names: { en: 'Bills', de: 'Rechnungen', fr: 'Factures', it: 'Fatture' } },
];

test('a library starts with the modules\' folders, else the core\'s', () => {
  assert.deepEqual(startingFolders([]), CORE_LIBRARY_FOLDERS);
  assert.deepEqual(startingFolders([[], club]), club);
  // The same folder from two modules once; an unknown level not at all.
  assert.deepEqual(startingFolders([club, [club[1], { level: 'secret', names: club[0].names }]]), club);
});

test('a folder is named in the caller\'s language, else English', () => {
  assert.equal(folderNameIn(club[1], 'de-CH'), 'Rechnungen');
  assert.equal(folderNameIn(club[1], 'rm'), 'Bills');
  assert.equal(folderNameIn(club[1], null), 'Bills');
});

test('the board\'s folders only with the board\'s grant', () => {
  assert.deepEqual(levelsSeen(false), ['public', 'members']);
  assert.deepEqual(levelsSeen(true), ['public', 'members', 'board']);
});

test('names are cleaned', () => {
  assert.equal(cleanLibraryName('  GV   2026 '), 'GV 2026');
  assert.equal(cleanLibraryName('../etc/passwd'), '.. etc passwd');
  assert.equal(cleanLibraryName('   '), null);
  assert.equal(cleanLibraryName(42), null);
  assert.equal(cleanLibraryName('x'.repeat(201)), null);
});

test('a renamed file keeps its extension', () => {
  assert.equal(keepExtension('Protokoll GV', 'scan.pdf'), 'Protokoll GV.pdf');
  assert.equal(keepExtension('Protokoll.docx', 'scan.pdf'), 'Protokoll.docx');
  assert.equal(keepExtension('Statuten', 'Statuten'), 'Statuten');
});
