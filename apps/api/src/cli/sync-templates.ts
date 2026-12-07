/**
 * Brings every organization up to the templates (templates-sync.ts), as the API does at its start: after the demo
 * seed, whose roles come without grants and whose organizations without their static data lists (`npm run db:seed`
 * on dev and CI, infra/vps/remote.sh in the API container after `seed` / `reset-seed`). Idempotent.
 *
 * Usage: node apps/api/dist/cli/sync-templates.js
 */
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Db } from '../db.service';
import { registerPluginManifests } from '../plugins';
import { syncAllTemplates } from '../templates-sync';

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('sync-templates: DATABASE_URL is not set');
    process.exit(1);
  }
  // The plugins' grants and static data lists (their manifests; their code is not needed).
  registerPluginManifests();
  const pool = new Pool({ connectionString: url });
  try {
    const n = await syncAllTemplates(drizzle(pool) as unknown as Db, (line) => console.log(`sync-templates: ${line}`));
    console.log(`sync-templates: ${n} organizations checked`);
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
