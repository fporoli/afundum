/**
 * Demo companies (docs/dev/DEMO_DATA.md "Demo companies"): builds one (demo-company.ts) or removes one, with the API's
 * application in this process (no HTTP). The demo instance's pool does the same in the running API (demo-pool.ts);
 * this is for dev and for a check by hand.
 *
 * Usage: node apps/api/dist/cli/demo-company.js create [<Name>]   (default: a free random name, e.g. BlueBird9)
 *        node apps/api/dist/cli/demo-company.js drop <Name>
 *        node apps/api/dist/cli/demo-company.js reset-shared   (drops the shared demo organizations, Acme, Social, ...,
 *          for the seed to make them again: the demo instance's timer, infra/vps/remote.sh `scheduled-reset`; only where
 *          DEMO_POOL is set or with --force, e.g. on dev)
 *        node apps/api/dist/cli/demo-company.js drop-seed-demo [--dry-run]   (removes the demo seed's organizations, Acme,
 *          Globx, Social, Assess, Vendo, with their people and the demo accounts from an instance that should not have them, production: infra/vps/remote.sh `drop-seed-demo`)
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { DbService } from '../db.service';
import { canonicalDemoName, createDemoCompany, dropDemoCompany, dropSeedDemoOrganizations, dropSharedDemoOrganizations, randomDemoName } from '../demo-company';

async function main() {
  const [command, rawName] = process.argv.slice(2);
  if (!process.env.DATABASE_URL) throw new Error('demo-company: DATABASE_URL is not set');
  // No timers of the API in this process (the instance runs its own reminders).
  for (const k of ['REQUEST_ALERTS', 'TRIGGERS', 'HRPLUS_REMINDERS']) process.env[k] = 'off';
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    const pool = app.get(DbService).getPool()!;
    if (command === 'create') {
      let name = rawName ? canonicalDemoName(rawName) : null;
      if (rawName && !name) throw new Error(`demo-company: ${rawName} is not a demo name (an attribute, an animal and a digit, e.g. BlueBird9)`);
      for (let i = 0; !name && i < 50; i++) {
        const candidate = randomDemoName();
        if (!(await pool.query('SELECT 1 FROM organizations WHERE slug = $1', [candidate.toLowerCase()])).rowCount) name = candidate;
      }
      const started = Date.now(); // real time: how long it took
      const r = await createDemoCompany(app, { name: name!, log: (l: string) => console.log(l) });
      console.log(`demo-company: ${r.name} (${r.orgId}) in ${Math.round((Date.now() - started) / 1000)} s; sign in as alice@${r.domain} / alice`); // real time: as above
    } else if (command === 'drop') {
      const name = canonicalDemoName(rawName);
      if (!name) throw new Error('demo-company: drop <Name>');
      console.log(`demo-company: ${await dropDemoCompany(pool, name) ? `${name} removed` : `${name} not found`}`);
    } else if (command === 'reset-shared') {
      // Only on an instance of demo companies (or by hand with --force): it removes organizations and their people.
      if (!(Number(process.env.DEMO_POOL) > 0) && rawName !== '--force') throw new Error('demo-company: reset-shared only where DEMO_POOL is set (else --force)');
      const names = await dropSharedDemoOrganizations(pool);
      console.log(`demo-company: dropped ${names.length ? names.join(', ') : 'nothing'}; the seed makes them again`);
    } else if (command === 'drop-seed-demo') {
      const dryRun = rawName === '--dry-run';
      const r = await dropSeedDemoOrganizations(pool, dryRun);
      console.log(`demo-company: ${dryRun ? 'would drop' : 'dropped'} ${r.organizations.length ? r.organizations.join(', ') : 'nothing'} with ${r.people} people`);
    } else {
      throw new Error('Usage: demo-company create [<Name>] | drop <Name> | reset-shared [--force] | drop-seed-demo [--dry-run]');
    }
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.stack : err);
  process.exit(1);
});
