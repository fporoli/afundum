import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookingPeriodError, bookingTotals, bookingsBanana, bookingsBexio, bookingsCsv, sortBookings, vatAccountOf } from './bookings.ts';

const line = (over = {}) => ({
  date: '2026-03-02', doc: '7', description: 'Rechnung 7 Muster AG', debit: '1100', credit: '3400',
  amount: 108.1, currency: 'CHF', vatCode: 'V81', vatAmount: 8.1, costCenter: '', source: 'billing', ...over,
});

test('bookings are sorted by date, source and document number', () => {
  const sorted = sortBookings([line({ doc: '10' }), line({ doc: '9' }), line({ date: '2026-03-01', source: 'expenses', doc: '3' }), line({ source: 'expenses', doc: '1' })]);
  assert.deepEqual(sorted.map((l) => `${l.date} ${l.source} ${l.doc}`), [
    '2026-03-01 expenses 3', '2026-03-02 billing 9', '2026-03-02 billing 10', '2026-03-02 expenses 1',
  ]);
});

test('the CSV has a header, quotes what needs it and writes amounts with two decimals', () => {
  const csv = bookingsCsv([line({ description: 'Zahlung; "Muster" AG', amount: 50, vatCode: '', vatAmount: 0, costCenter: '.200' })]);
  assert.equal(csv, 'Date;Doc;Description;DebitAccount;CreditAccount;Amount;Currency;VatCode;VatAmount;CostCenter;Source\r\n'
    + '2026-03-02;7;"Zahlung; ""Muster"" AG";1100;3400;50.00;CHF;;0.00;.200;billing\r\n');
});

test('Banana takes the base currency only and names the others', () => {
  const ok = bookingsBanana([line({ costCenter: '.200', description: 'a\tb' })], 'CHF');
  assert.ok(ok.ok);
  assert.equal(ok.text, 'Date\tDoc\tDescription\tAccountDebit\tAccountCredit\tAmount\tVatCode\tCc1\r\n2026-03-02\t7\ta b\t1100\t3400\t108.10\tV81\t.200\r\n');
  assert.deepEqual(bookingsBanana([line({ currency: 'USD' }), line({ currency: 'EUR' }), line()], 'CHF'), { ok: false, error: 'other-currency', currencies: ['EUR', 'USD'] });
});

test('the Bexio file: importly\'s columns, Swiss dates, the VAT on the income or expense side', () => {
  const ok = bookingsBexio([
    line({ description: 'Rechnung 7, Muster "AG"' }),
    line({ doc: 'R1', debit: '6500', credit: '1020', vatCode: 'VM81' }),
    line({ doc: '8', debit: '1020', credit: '1100', amount: 50, vatCode: '', vatAmount: 0 }),
  ], 'CHF');
  assert.ok(ok.ok);
  assert.equal(ok.text, 'Document number,Date,Description,Amount,Currency,Exchange Rate,Debit,Credit,VAT Code,VAT Account\r\n'
    + '7,02.03.2026,"Rechnung 7, Muster ""AG""",108.10,CHF,,1100,3400,V81,3400\r\n'
    + 'R1,02.03.2026,Rechnung 7 Muster AG,108.10,CHF,,6500,1020,VM81,6500\r\n'
    + '8,02.03.2026,Rechnung 7 Muster AG,50.00,CHF,,1020,1100,,\r\n');
  assert.deepEqual(bookingsBexio([line({ currency: 'EUR' })], 'CHF'), { ok: false, error: 'other-currency', currencies: ['EUR'] });
  assert.equal(vatAccountOf(line({ debit: '1100', credit: '2200' })), '1100');
});

test('totals per currency', () => {
  assert.deepEqual(bookingTotals([line(), line({ amount: 0.2, vatAmount: 0 }), line({ currency: 'EUR', amount: 5, vatAmount: 0 })]), [
    { currency: 'CHF', amount: 108.3, vatAmount: 8.1, count: 2 },
    { currency: 'EUR', amount: 5, vatAmount: 0, count: 1 },
  ]);
});

test('a period is two dates in order, at most a year', () => {
  assert.equal(bookingPeriodError('2026-01-01', '2026-12-31'), null);
  assert.equal(bookingPeriodError('2028-01-01', '2028-12-31'), null);
  assert.equal(bookingPeriodError('2026-02-01', '2026-01-31'), 'invalid-period');
  assert.equal(bookingPeriodError('2026-1-1', '2026-01-31'), 'invalid-period');
  assert.equal(bookingPeriodError(undefined, '2026-01-31'), 'invalid-period');
  assert.equal(bookingPeriodError('2026-01-01', '2027-01-03'), 'period-too-long');
});
