import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moduleOfWrite } from '../../apps/api/src/module-gate.interceptor';

const P = '/api/v1/organizations/:orgId';

test("a module that is off takes no new records: the writes that create or submit them are its", () => {
  assert.equal(moduleOfWrite('POST', `${P}/work-time/check-in`), 'workTime');
  assert.equal(moduleOfWrite('POST', `${P}/users/:userId/work-time`), 'workTime');
  assert.equal(moduleOfWrite('POST', `${P}/timesheet-periods/submit`), 'workTime');
  assert.equal(moduleOfWrite('PUT', `${P}/balances/entitlements`), 'workTime');
  assert.equal(moduleOfWrite('POST', `${P}/balance-years/close`), 'workTime');
  assert.equal(moduleOfWrite('POST', `${P}/absences`), 'absences');
  assert.equal(moduleOfWrite('POST', `${P}/absences/:id/document`), 'absences');
  assert.equal(moduleOfWrite('POST', `${P}/project-time`), 'projectTime');
  assert.equal(moduleOfWrite('POST', `${P}/project-timesheets/submit`), 'projectTime');
  assert.equal(moduleOfWrite('POST', `${P}/customers`), 'customers');
  assert.equal(moduleOfWrite('DELETE', `${P}/customers/:id/notes/:noteId`), 'customers');
});

test('reads and other routes pass', () => {
  assert.equal(moduleOfWrite('GET', `${P}/absences`), null);
  assert.equal(moduleOfWrite('GET', `${P}/customers`), null);
  assert.equal(moduleOfWrite('POST', '/api/v1/work-time/check-out'), null);
  assert.equal(moduleOfWrite('POST', `${P}/flows`), null);
  assert.equal(moduleOfWrite('POST', `${P}/project-timesheets/:id/reopen`), null);
});
