import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BookingsService, registerBookingSource, type BookingSource } from '../../apps/api/src/bookings.service';
import { BookingsController } from '../../apps/api/src/bookings.controller';
import type { BookingLine } from '@apensum/shared/bookings';

const line = (over: Partial<BookingLine> = {}): BookingLine => ({
  date: '2026-11-02', doc: '1', description: 'Rechnung 1 Muster AG', debit: '1100', credit: '3400', amount: 108.1, currency: 'CHF',
  vatCode: 'V81', vatAmount: 8.1, costCenter: '', ...over,
});

/** The service with the sources given, as if the caller saw them (their module on, their object held). */
function serviceWith(sources: BookingSource[]): BookingsService {
  const svc = new BookingsService();
  svc.sources = async () => sources;
  return svc;
}

test('bookings: each source\'s lines carry its key, sorted by date; a problem or a failure is named, the others still come', async () => {
  const asked: unknown[] = [];
  const svc = serviceWith([
    { key: 'test-b', caption: 'b.caption', objects: ['nav.b'], lines: async (_db, q) => { asked.push(q); return { ok: true, lines: [line({ date: '2026-11-05', doc: '2' }), line()] }; } },
    { key: 'test-a', caption: 'a.caption', objects: ['nav.a'], lines: async () => ({ ok: true, lines: [line({ date: '2026-11-03', doc: '7' })] }) },
    { key: 'test-c', caption: 'c.caption', objects: ['nav.c'], lines: async () => ({ ok: false, problem: { key: 'c.accountsMissing', vars: { names: 'X' } } }) },
    { key: 'test-d', caption: 'd.caption', objects: ['nav.d'], lines: async () => { throw new Error('boom'); } },
  ]);
  const out = await svc.export({} as never, { orgId: 'o1', callerId: 'u1', from: '2026-11-01', to: '2026-11-30', lang: 'fr' });
  assert.deepEqual(asked, [{ orgId: 'o1', from: '2026-11-01', to: '2026-11-30', lang: 'fr' }]);
  assert.deepEqual(out.lines.map((l) => `${l.date} ${l.source} ${l.doc}`), ['2026-11-02 test-b 1', '2026-11-03 test-a 7', '2026-11-05 test-b 2']);
  assert.deepEqual(out.parts, [
    { key: 'test-b', caption: 'b.caption', count: 2, problem: null },
    { key: 'test-a', caption: 'a.caption', count: 1, problem: null },
    { key: 'test-c', caption: 'c.caption', count: 0, problem: { key: 'c.accountsMissing', vars: { names: 'X' } } },
    { key: 'test-d', caption: 'd.caption', count: 0, problem: { key: 'bookingExport.sourceFailed' } },
  ]);
});

test('bookings: a key is registered once', () => {
  const source: BookingSource = { key: 'test-once', caption: 'x', objects: ['nav.x'], lines: async () => ({ ok: true, lines: [] }) };
  registerBookingSource(source);
  assert.throws(() => registerBookingSource(source), /registered twice/);
});

test('bookings: offline the export answers empty shapes', async () => {
  const controller = new BookingsController({ getDb: () => null } as never, serviceWith([]));
  assert.deepEqual(await controller.list('o1', {} as never, '2026-11-01', '2026-11-30'), { ok: true, offline: true, parts: [], lines: [], totals: [] });
  assert.deepEqual(await controller.sources('o1', {} as never), { ok: true, offline: true, sources: [] });
});
