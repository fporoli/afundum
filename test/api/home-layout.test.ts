import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { UsersController } from '../../apps/api/src/users.controller';
import { OrgsController } from '../../apps/api/src/orgs.controller';
import type { AuthenticatedRequest } from '../../apps/api/src/jwt.guard';

const ORG_ID = '11111111-1111-1111-1111-111111111111';
const USER_ID = '22222222-2222-2222-2222-222222222222';
const NON_MEMBER_ID = '33333333-3333-3333-3333-333333333333';

test('UsersController.saveHomeLayout preserves existing settings and validates org membership & layout', async () => {
  let storedSettings: Record<string, unknown> = { useProjectTimeMinutesRanges: true };
  let isMember = false;

  const db = {
    execute: async () => ({ rows: isMember ? [{ name: 'member' }] : [] }),
    select: () => ({
      from: () => ({
        where: async () => [{ settings: storedSettings }],
      }),
    }),
    update: () => ({
      set: (patch: { settings?: Record<string, unknown> }) => ({
        where: async () => {
          if (patch.settings) storedSettings = patch.settings;
        },
      }),
    }),
  };

  const controller = new UsersController({ getDb: () => db } as never, { record: async () => {} } as never);
  const reqDenied = { user: { kind: 'local', sub: NON_MEMBER_ID } } as AuthenticatedRequest;
  assert.deepEqual(
    await controller.saveHomeLayout({ orgId: ORG_ID, layout: { hidden: [], order: [] } }, reqDenied),
    { ok: false, error: 'forbidden' },
  );

  isMember = true;
  const reqMember = { user: { kind: 'local', sub: USER_ID } } as AuthenticatedRequest;
  assert.deepEqual(
    await controller.saveHomeLayout({ orgId: ORG_ID, layout: { hidden: ['bad space id'] } }, reqMember),
    { ok: false, error: 'invalid-home-layout' },
  );

  const saved = await controller.saveHomeLayout(
    { orgId: ORG_ID, layout: { hidden: ['core.weekChart'], order: ['core.news', 'core.balances'] } },
    reqMember,
  );
  assert.equal((saved as { ok: boolean }).ok, true);
  assert.equal(storedSettings.useProjectTimeMinutesRanges, true);
  assert.deepEqual(storedSettings.homeByOrg, {
    [ORG_ID]: { hidden: ['core.weekChart'], order: ['core.news', 'core.balances'] },
  });

  // Reset removes only that org's override and preserves other settings
  await controller.saveHomeLayout({ orgId: ORG_ID, layout: null }, reqMember);
  assert.deepEqual(storedSettings, { useProjectTimeMinutesRanges: true });
});

test('OrgsController.setHomeLayout enforces orgSettings edit permission', async () => {
  let canEdit = false;
  const db = {
    execute: async () => ({
      rows: canEdit ? [{ name: 'admin', permission_id: 'nav.orgSettings:edit:all', modules: {}, licenses: [] }] : [],
    }),
    update: () => ({
      set: () => ({
        where: () => ({
          returning: async () => [{ id: ORG_ID }],
        }),
      }),
    }),
  };
  const controller = new OrgsController(
    { getDb: () => db } as never,
    { record: async () => {} } as never,
    { record: async () => {} } as never,
  );

  const reqUser = { user: { kind: 'local', sub: '44444444-4444-4444-4444-444444444444' } } as AuthenticatedRequest;
  assert.deepEqual(await controller.setHomeLayout(ORG_ID, { layout: { hidden: [], order: [] } }, reqUser), {
    ok: false,
    error: 'forbidden',
  });

  canEdit = true;
  const reqOwner = { user: { kind: 'local', sub: '55555555-5555-5555-5555-555555555555' } } as AuthenticatedRequest;
  const res = await controller.setHomeLayout(
    ORG_ID,
    { layout: { hidden: ['core.events'], order: ['core.news'] } },
    reqOwner,
  );
  assert.deepEqual(res, { ok: true, layout: { hidden: ['core.events'], order: ['core.news'] } });
});
