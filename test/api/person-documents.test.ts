import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CORE_DOCUMENTS_SEEN_WITH, documentsSeen } from '../../apps/api/src/documents.controller';
import type { PersonalDocument } from '../../apps/api/src/documents.service';

const doc = (category: string, id: string): PersonalDocument => ({
  documentId: id, category, sourceId: id, fileName: `${id}.pdf`, mimeType: 'application/pdf', sizeBytes: 1, date: '2026-11-01', addedAt: '', superseded: false, context: {},
});

test("another person's documents: only the categories the caller sees, in their order", () => {
  const docs = [doc('timesheet', 'a'), doc('flow', 'b'), doc('absence', 'c'), doc('report', 'd'), doc('expense', 'e'), doc('personnel', 'f')];
  assert.deepEqual(documentsSeen(docs, new Set(['timesheet', 'absence', 'expense'])).map((d) => d.documentId), ['a', 'c', 'e']);
  assert.deepEqual(documentsSeen(docs, new Set()), []);
});

test('the core shows others only time documents and absence evidence, never requests, reports or the personnel file', () => {
  assert.deepEqual(Object.keys(CORE_DOCUMENTS_SEEN_WITH).sort(), ['absence', 'project_timesheet', 'timesheet']);
  for (const hidden of ['flow', 'report', 'personnel']) assert.equal(CORE_DOCUMENTS_SEEN_WITH[hidden], undefined);
});
