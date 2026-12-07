import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { ExchangeRatesController } from '../../apps/api/src/exchange-rates.controller';
import {
  defaultExchangeRates,
  exchangeRateTemplateKey,
  parseExchangeRatesCsv,
  seedDefaultExchangeRatesOnSetup,
} from '../../apps/api/src/exchange-rates';
import type { DbService } from '../../apps/api/src/db.service';
import type { VersionsService } from '../../apps/api/src/versions.service';
import type { AuthenticatedRequest } from '../../apps/api/src/jwt.guard';

function sqlText(query: any): string {
  return (query.queryChunks ?? []).map((c: any) => (Array.isArray(c?.value) ? c.value.join('') : '?')).join('');
}

function sqlParams(query: any): any[] {
  return (query.queryChunks ?? []).filter((c: any) => !Array.isArray(c?.value));
}

test('exchange-rates.csv parses cleanly and validates currency pairs, dates, and rates', () => {
  const defaults = defaultExchangeRates();
  assert.ok(defaults.length >= 3);
  assert.ok(defaults.some((r) => r.currency === 'EUR' && r.targetCurrency === 'CHF'));

  const parsed = parseExchangeRatesCsv(`
    # comment
    currency,target_currency,valid_from,rate
    EUR,CHF,2027-01-01,0.95
  `);
  assert.deepEqual(parsed, [{ currency: 'EUR', targetCurrency: 'CHF', validFrom: '2027-01-01', rate: 0.95 }]);

  assert.throws(() => parseExchangeRatesCsv('currency,target_currency,valid_from,rate\nCHF,CHF,2027-01-01,1'));
  assert.throws(() => parseExchangeRatesCsv('currency,target_currency,valid_from,rate\nEUR,CHF,2027-13-01,1'));
  assert.throws(() => parseExchangeRatesCsv('currency,target_currency,valid_from,rate\nEUR,CHF,2027-01-01,0'));
});

test('ExchangeRatesController lists, applies, and dismisses pending Git CSV defaults', async () => {
  let orgRates: { id: string; currency: string; target_currency: string; valid_from: string; rate: number }[] = [];
  let known: string[] = [];

  const db = {
    execute: async (q: unknown) => {
      const text = sqlText(q);
      const params = sqlParams(q);
      if (text.includes('FROM user_identities')) return { rows: [{ user_id: 'user-1' }] };
      if (text.includes('JOIN membership_roles')) return { rows: [{ name: 'admin', permission_id: 'nav.orgSettings:edit:all' }] };
      if (text.includes('FROM organization_memberships')) return { rows: [{ ok: 1 }] };
      if (text.includes("settings->>'defaultCurrency'")) return { rows: [{ currency: 'CHF', country: 'CH' }] };
      if (text.includes("settings->'knownExchangeRates'")) return { rows: [{ known }] };
      if (text.includes('UPDATE organizations SET settings')) {
        const merged = JSON.parse(String(params[0]));
        known = merged.knownExchangeRates;
        return { rows: [] };
      }
      if (text.includes('FROM exchange_rates')) return { rows: orgRates };
      if (text.includes('INSERT INTO exchange_rates')) {
        const [, currency, target_currency, valid_from, rate] = params;
        const id = randomUUID();
        orgRates.push({ id, currency, target_currency, valid_from, rate });
        return { rows: [{ id }] };
      }
      if (text.includes('DELETE FROM exchange_rates')) {
        const [id] = params;
        const idx = orgRates.findIndex((r) => r.id === id);
        if (idx < 0) return { rows: [] };
        const [removed] = orgRates.splice(idx, 1);
        return { rows: [{ ...removed, valid_from_text: removed.valid_from }] };
      }
      return { rows: [] };
    },
  };

  const controller = new ExchangeRatesController(
    { getDb: () => db } as unknown as DbService,
    { record: async () => {} } as unknown as VersionsService,
  );
  const req = { user: { kind: 'local', sub: 'user-1' } } as unknown as AuthenticatedRequest;

  const first: any = await controller.list('org-1', req);
  assert.equal(first.ok, true);
  assert.equal(first.rates.length, 0);
  assert.equal(first.pendingDefaults.length, defaultExchangeRates().filter((r) => r.targetCurrency === 'CHF').length);

  const applied: any = await controller.applyDefaults('org-1', req);
  assert.equal(applied.ok, true);
  assert.equal(applied.applied, first.pendingDefaults.length);
  assert.equal(orgRates.length, first.pendingDefaults.length);

  const second: any = await controller.list('org-1', req);
  assert.equal(second.pendingDefaults.length, 0);

  // Deleting an imported template rate marks it known so it is not re-offered as pending.
  const del: any = await controller.remove('org-1', orgRates[0].id, req);
  assert.equal(del.ok, true);
  const afterDelete: any = await controller.list('org-1', req);
  assert.equal(afterDelete.pendingDefaults.length, 0);

  // Resetting org rates & known, then dismissing pending defaults also suppresses re-offer.
  orgRates = [];
  known = [];
  const dismissed: any = await controller.dismissDefaults('org-1', req);
  assert.equal(dismissed.ok, true);
  const afterDismiss: any = await controller.list('org-1', req);
  assert.equal(afterDismiss.pendingDefaults.length, 0);
  assert.ok(known.includes(exchangeRateTemplateKey(defaultExchangeRates()[0])));
});

test('seedDefaultExchangeRatesOnSetup seeds initial rates once and skips if rates or known keys already exist', async () => {
  let inserts = 0;
  let known: string[] = [];
  let hasExisting = false;
  const db = {
    execute: async (q: unknown) => {
      const text = sqlText(q);
      const params = sqlParams(q);
      if (text.includes("settings->>'defaultCurrency'")) return { rows: [{ currency: 'CHF', country: 'CH' }] };
      if (text.includes("settings->'knownExchangeRates'")) return { rows: [{ known }] };
      if (text.includes('SELECT 1 FROM exchange_rates')) return { rows: hasExisting ? [{ 1: 1 }] : [] };
      if (text.includes('INSERT INTO exchange_rates')) {
        inserts++;
        return { rows: [] };
      }
      if (text.includes('UPDATE organizations SET settings')) {
        known = JSON.parse(String(params[0])).knownExchangeRates;
        return { rows: [] };
      }
      return { rows: [] };
    },
  };

  assert.equal(await seedDefaultExchangeRatesOnSetup(db, 'org-1'), 3);
  assert.equal(inserts, 3);
  // Second call sees knownExchangeRates and skips.
  assert.equal(await seedDefaultExchangeRatesOnSetup(db, 'org-1'), 0);
  assert.equal(inserts, 3);
  // Existing custom rates also skip.
  known = [];
  hasExisting = true;
  assert.equal(await seedDefaultExchangeRatesOnSetup(db, 'org-1'), 0);
});
