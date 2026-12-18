import { test } from 'node:test';
import assert from 'node:assert/strict';
import { insertBlock, insertLink, lineAt, lineRange, toggleLines, toggleMark } from './markdownEdit.ts';

test('bold and italic: around the selection, off again, a placeholder when nothing is selected', () => {
  assert.deepEqual(toggleMark('Hallo Welt', 6, 10, '**', 'fett'), { text: 'Hallo **Welt**', start: 8, end: 12 });
  assert.deepEqual(toggleMark('Hallo **Welt**', 8, 12, '**', 'fett'), { text: 'Hallo Welt', start: 6, end: 10 });
  assert.deepEqual(toggleMark('Hallo **Welt**', 6, 14, '**', 'fett'), { text: 'Hallo Welt', start: 6, end: 10 });
  assert.deepEqual(toggleMark('Hallo ', 6, 6, '**', 'fett'), { text: 'Hallo **fett**', start: 8, end: 12 });
  assert.deepEqual(toggleMark('ein Wort', 4, 8, '*', 'kursiv'), { text: 'ein *Wort*', start: 5, end: 9 });
  // Inside bold, italic is added, not taken for the bold's marks.
  assert.deepEqual(toggleMark('**Wort**', 2, 6, '*', 'kursiv'), { text: '***Wort***', start: 3, end: 7 });
});

test('lines: a heading, a list, a quote; off when all have it; a heading replaces another', () => {
  assert.deepEqual(toggleLines('Titel\nText', 2, 2, '## '), { text: '## Titel\nText', start: 0, end: 8 });
  assert.deepEqual(toggleLines('## Titel', 3, 3, '## ').text, 'Titel');
  assert.deepEqual(toggleLines('## Titel', 3, 3, '### ').text, '### Titel');
  assert.deepEqual(toggleLines('### Titel', 3, 3, '## ').text, '## Titel');
  assert.deepEqual(toggleLines('eins\n\nzwei\ndrei', 0, 15, '- ').text, '- eins\n\n- zwei\n- drei');
  assert.deepEqual(toggleLines('- eins\n- zwei', 0, 13, '- ').text, 'eins\nzwei');
  assert.deepEqual(toggleLines('a\nb\nc', 0, 5, '1. ').text, '1. a\n2. b\n3. c');
  assert.deepEqual(toggleLines('1. a\n2. b', 0, 9, '1. ').text, 'a\nb');
  assert.deepEqual(toggleLines('Satz', 0, 4, '> ').text, '> Satz');
  // A selection ending at a line's start leaves that line alone.
  assert.deepEqual(lineRange('eins\nzwei', 0, 5), [0, 4]);
});

test('a link in place of the selection; lines of their own with one empty line around', () => {
  assert.deepEqual(insertLink('Siehe hier.', 6, 10, 'hier', '/kontakt'), { text: 'Siehe [hier](/kontakt).', start: 7, end: 11 });
  assert.equal(insertLink('', 0, 0, '', 'https://x.ch/a b').text, '[https://x.ch/a b](https://x.ch/a%20b)');
  assert.deepEqual(insertBlock('Oben\n\n\nUnten', 5, '[[box]]'), { text: 'Oben\n\n[[box]]\n\nUnten', start: 13, end: 13 });
  assert.equal(insertBlock('', 0, '[[events]]').text, '[[events]]\n');
  assert.equal(insertBlock('Ein [Link](/x) hier\nDanach', 5, '[[box]]').text, 'Ein [Link](/x) hier\n\n[[box]]\n\nDanach', 'inside a line: after it');
  assert.equal(insertBlock('Ende der Zeile', 3, '[[box]]').text, 'Ende der Zeile\n\n[[box]]\n');
  assert.deepEqual(lineAt('eins\n[[band]]\ndrei', 7), { start: 5, end: 13, line: '[[band]]' });
});
