import { test } from 'node:test';
import assert from 'node:assert/strict';
import { regionalWords } from './regionalWords.ts';

test('an organization in Germany or Austria reads USt., one in Switzerland MWST', () => {
  const de = (s) => regionalWords(s, 'de', 'DE');
  assert.equal(de('MWST {{rate}}% auf {{net}}'), 'USt. {{rate}}% auf {{net}}');
  assert.equal(de('Der MWST-Satz muss zwischen 0 und 30 liegen.'), 'Der USt-Satz muss zwischen 0 und 30 liegen.');
  assert.equal(de('Leer = nicht MWST-pflichtig: Rechnungen ohne MWST.'), 'Leer = nicht umsatzsteuerpflichtig: Rechnungen ohne USt.');
  assert.equal(de('MWST-Nummer'), 'USt-IdNr.');
  assert.equal(de('MWST-Nr. {{number}}'), 'USt-IdNr. {{number}}');
  assert.equal(regionalWords('Ohne MWST', 'de', 'AT'), 'Ohne USt.');
  assert.equal(regionalWords('MWST-Nummer', 'de', 'AT'), 'UID-Nummer');
  assert.equal(regionalWords('MWST-Nr. {{number}}', 'de', 'AT'), 'UID-Nr. {{number}}');
  assert.equal(regionalWords('Ohne MWST', 'de', 'CH'), 'Ohne MWST');
  assert.equal(regionalWords('VAT number', 'en', 'DE'), 'VAT number');
});
