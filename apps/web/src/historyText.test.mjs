import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { historyValueText } from './historyText.ts';

const texts = { none: '—', yes: 'Ja', no: 'Nein', hidden: '(nicht angezeigt)' };
const opts = (extra = {}) => ({ names: { 'u-1': 'Anna Muster' }, locale: 'de', texts, ...extra });

test('a history value as text: names, yes/no, Swiss numbers and dates, lists, hidden and empty', () => {
  assert.equal(historyValueText(null, opts()), '—');
  assert.equal(historyValueText({ hidden: true }, opts()), '(nicht angezeigt)');
  assert.equal(historyValueText(true, opts()), 'Ja');
  assert.equal(historyValueText(2848.5, opts()), "2'848.5");
  assert.equal(historyValueText('u-1', opts()), 'Anna Muster');
  assert.equal(historyValueText('2026-11-17', opts()), '17.11.2026');
  assert.equal(historyValueText(['u-1', 'x'], opts()), 'Anna Muster, x');
  assert.equal(historyValueText([], opts()), '—');
  assert.equal(historyValueText('customer', opts({ own: (v) => (v === 'customer' ? 'Kunde' : undefined) })), 'Kunde');
});
