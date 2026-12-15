#!/usr/bin/env node
// A copy of an instance (e.g. prod) as another VPS instance, refreshed from its newest backup
// (docs/OPERATIONS.md "A copy of an instance"). The source keeps running; nothing on it is changed.
//
//   npm run instance:copy -- setup <copy> --host <server> --web <sub> --api <sub> [--auth <sub>] [options]
//   npm run instance:copy -- refresh <copy> [--backup <stamp>] [--fresh] [--no-deploy] [--yes]
//   npm run instance:copy -- keys <copy>
//   npm run instance:copy -- org <copy> --org <organization id> [--backup <stamp>] [--days 7] [--no-deploy] [--yes]
//   npm run instance:copy -- close <copy> [--yes]
//
//   setup    once (again whenever, it keeps what is set): the GitHub Environment <copy> with
//            - its server and hostnames: --host, --user (default ubuntu), --domain (default the source's), --web, --api,
//              --auth (default auth<copy>), --pg-port (default 5433), --mail <sub> (its Mailpit inbox), --portainer <sub>
//            - the source's backup settings (variables copied, the three secrets asked for), so it can restore them
//            - the source's DOCUMENTS_KEY (asked for: GitHub never shows a secret again)
//            - the source's Key Vault: its principal with a new secret of its own for the copy (the source's stays
//              valid; az ad app credential reset --append), the server's address in the vault's firewall
//              (--vault, default <slug>-<source>-keys; --sp <appId> when the vault has more than one principal)
//            - its own POSTGRES_PASSWORD, API_JWT_SECRET and deploy key (~/.ssh/<slug>-<copy>-deploy, made here)
//            and none of the source's mail, IMAP, ntfy or seat limit: the copy's mail stays in its own Mailpit.
//   refresh  deploys the image tag the source runs (the newest successful vps deploy on it), then replaces the
//            copy's database and documents with the source's newest backup (backup.yml restore with source).
//            --fresh first makes a new backup of the source; --backup <stamp> takes an older one, whose schema
//            the source has migrated since, so the tag is deployed once more after it (its migrations);
//            --no-deploy restores into what runs, without either deploy; --yes skips the typed confirmation.
//   keys     once: a key pair for the copy of one organization: the private half (COPY_LOGIN_KEY) and the copy's addresses
//            (COPY_API_URL, COPY_WEB_URL) on the source, the public half (COPY_LOGIN_PUBLIC_KEY) on the copy; then deploy both
//   org      the copy holds only that organization, from its own backup of the source (the newest, or --backup), for
//            --days (default 7, at most 30): the tag the source runs is deployed, then backup.yml orgcopy; its owners
//            open it from the source (Organization settings, Copy for looking things up), signed in with a ticket
//   close    empties the copy of one organization now (else it empties itself when its days are up)
//   --from <env>  the source (default prod)
//
// Needs gh (signed in, admin on the repository) and, for setup, az (signed in, may manage the vault and the app).
// A product runs it in its checkout of the core with PRODUCT_ROOT (as stack.mjs): the Environment is the product's.

import { spawnSync } from 'node:child_process';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { setTimeout as sleep } from 'node:timers/promises';

function usage(message) {
  if (message) console.error(`${message}\n`);
  console.error('Usage: npm run instance:copy -- setup <copy> --host <server> --web <sub> --api <sub> [--auth <sub>] [--from prod] ...\n'
    + '       npm run instance:copy -- refresh <copy> [--from prod] [--backup <stamp>] [--fresh] [--no-deploy] [--yes]\n'
    + '       npm run instance:copy -- keys <copy> | org <copy> --org <id> [--backup <stamp>] [--days 7] | close <copy>\n'
    + '(the options: scripts/instance-copy.mjs)');
  process.exit(1);
}

function run(command, args, { capture = true, input, allowFail = false, quiet = false } = {}) {
  if (!capture && !quiet) console.log(`$ ${[command, ...args].join(' ')}`);
  const r = spawnSync(command, args, {
    encoding: 'utf8', input,
    stdio: capture || input !== undefined ? [input !== undefined ? 'pipe' : 'inherit', capture ? 'pipe' : 'inherit', 'inherit'] : 'inherit',
  });
  if (r.error) throw r.error;
  if (r.status !== 0 && !allowFail) {
    console.error(`\n${command} ${args[0] ?? ''} failed (exit ${r.status}).`);
    process.exit(1);
  }
  return capture ? (r.stdout ?? '').trim() : r.status;
}
const gh = (...args) => run('gh', args);
const az = (...args) => run('az', [...args, '--only-show-errors']);

async function ask(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try { return (await rl.question(question)).trim(); } finally { rl.close(); }
}

// ---------------------------------------------------------------------------------------------
// Arguments

const argv = process.argv.slice(2);
const [command, copy] = argv;
const opts = {};
for (let i = 2; i < argv.length; i++) {
  const m = /^--([a-z-]+)$/.exec(argv[i]);
  if (!m) usage(`Unexpected "${argv[i]}".`);
  if (['fresh', 'no-deploy', 'yes'].includes(m[1])) opts[m[1]] = true;
  else if (argv[i + 1] === undefined || argv[i + 1].startsWith('--')) usage(`--${m[1]} needs a value.`);
  else opts[m[1]] = argv[++i];
}
const from = opts.from ?? 'prod';
if (!['setup', 'refresh', 'keys', 'org', 'close'].includes(command)) usage();
if (!copy || !/^[a-z0-9-]+$/.test(copy)) usage('Name the copy\'s environment (lowercase letters, digits, dashes).');
if (copy === from) usage('The copy needs an environment of its own.');
// Never the other way round: a copy restored into prod would replace real customers' data.
if (copy === 'prod') usage('prod is never a copy.');
const known = {
  setup: ['from', 'host', 'user', 'domain', 'web', 'api', 'auth', 'pg-port', 'mail', 'portainer', 'vault', 'sp'],
  refresh: ['from', 'backup', 'fresh', 'no-deploy', 'yes'],
  keys: ['from'],
  org: ['from', 'org', 'backup', 'days', 'no-deploy', 'yes'],
  close: ['from', 'yes'],
}[command];
for (const k of Object.keys(opts)) if (!known.includes(k)) usage(`--${k} is not an option of ${command}.`);

// The repository whose Environments and workflows these are: the product's (PRODUCT_ROOT), or this one.
const PRODUCT_ROOT = process.env.PRODUCT_ROOT?.trim() || null;
if (PRODUCT_ROOT) {
  const url = run('git', ['-C', PRODUCT_ROOT, 'remote', 'get-url', 'origin']);
  const m = /github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(url);
  if (!m) usage(`PRODUCT_ROOT ${PRODUCT_ROOT}: its origin ${url} is not a GitHub repository`);
  process.env.GH_REPO = m[1];
}
const slug = /^PRODUCT_SLUG=(.+)$/m.exec(run('bash', ['scripts/product.sh']))?.[1]?.trim();
if (!slug) usage('No product slug (scripts/product.sh).');

const environments = gh('api', 'repos/{owner}/{repo}/environments', '--jq', '.environments[].name').split('\n').filter(Boolean);
if (!environments.includes(from)) usage(`"${from}" is not a GitHub Environment (${environments.join(', ')}).`);

/** An environment's variables (names and values; the repository's ones are not in it). */
function envVars(env) {
  const json = gh('api', `repos/{owner}/{repo}/environments/${env}/variables?per_page=100`, '--jq', '[.variables[] | {key: .name, value}] | from_entries');
  return JSON.parse(json || '{}');
}
const repoVars = () => JSON.parse(gh('api', 'repos/{owner}/{repo}/actions/variables?per_page=100', '--jq', '[.variables[] | {key: .name, value}] | from_entries') || '{}');
const envSecretNames = (env) => new Set(gh('api', `repos/{owner}/{repo}/environments/${env}/secrets?per_page=100`, '--jq', '.secrets[].name').split('\n').filter(Boolean));
const setVar = (name, value) => { gh('variable', 'set', name, '--env', copy, '--body', value); console.log(`  ${name} = ${value}`); };
const setSecret = (name, value) => { run('gh', ['secret', 'set', name, '--env', copy], { input: value, capture: true }); console.log(`  ${name} set`); };

/** What would make the copy act on real people's behalf: mail out, a real mailbox read, the operator's phone. */
const OUTWARD_VARS = ['SMTP_HOST', 'BULK_SMTP_HOST', 'IMAP_HOST', 'EVENTS_MAILBOX', 'HOSTED_SEAT_LIMIT', 'CONTACT_EMAIL', 'CONTACT_SITE_ORIGINS'];
const OUTWARD_SECRETS = ['SMTP_PASSWORD', 'BULK_SMTP_PASSWORD', 'IMAP_PASSWORD', 'NTFY_TOPIC_URL'];
function checkQuiet() {
  const vars = { ...repoVars(), ...envVars(copy) };
  const secrets = envSecretNames(copy);
  const found = [...OUTWARD_VARS.filter((n) => vars[n] && vars[n] !== 'off'), ...OUTWARD_SECRETS.filter((n) => secrets.has(n))];
  if (found.length) {
    console.error(`${copy} has ${found.join(', ')}: the copy holds real people's data and would reach them. Remove them first:`);
    const own = envVars(copy);
    for (const n of found) {
      console.error(OUTWARD_SECRETS.includes(n) ? `  gh secret delete ${n} --env ${copy}`
        : n in own ? `  gh variable delete ${n} --env ${copy}` : `  ${n} is the repository's: move it into the Environments that need it`);
    }
    process.exit(1);
  }
}

// ---------------------------------------------------------------------------------------------
// setup

async function setup() {
  for (const k of ['host', 'web', 'api']) if (!opts[k]) usage(`setup needs --${k}.`);
  const source = envVars(from);
  const sourceSecrets = envSecretNames(from);
  const fresh = !environments.includes(copy);

  console.log(`\n${fresh ? 'Creating' : 'Updating'} the GitHub Environment ${copy} (a copy of ${from})`);
  gh('api', '-X', 'PUT', `repos/{owner}/{repo}/environments/${copy}`);

  const address = (await lookup(opts.host, { family: 4 })).address;
  const vars = {
    VPS_HOST: opts.host,
    VPS_USER: opts.user ?? 'ubuntu',
    DOMAIN: opts.domain ?? source.DOMAIN,
    WEB_SUB: opts.web,
    API_SUB: opts.api,
    AUTH_SUB: opts.auth ?? `auth${copy}`,
    PG_PORT: opts['pg-port'] ?? '5433',
    ...(opts.mail ? { MAIL_SUB: opts.mail } : {}),
    ...(opts.portainer ? { PORTAINER_SUB: opts.portainer } : {}),
  };
  // The source's backup settings (to read its backups), its registry user, its operator, its sign-on.
  for (const n of ['BACKUP_S3_ENDPOINT', 'BACKUP_S3_BUCKET', 'BACKUP_S3_REGION', 'BACKUP_PATH', 'BACKUP_AGE_RECIPIENT',
    'GHCR_USERNAME', 'OPERATOR_EMAIL', 'SSO_PROVIDER', 'KEYCLOAK_ADMIN', 'TWO_FACTOR']) {
    if (source[n]) vars[n] = source[n];
  }
  if (!vars.DOMAIN) usage(`${from} has no DOMAIN: give --domain.`);
  if (!vars.BACKUP_S3_ENDPOINT) usage(`${from} has no backups (BACKUP_S3_ENDPOINT): nothing to copy from.`);
  for (const [k, v] of Object.entries(vars)) setVar(k, v);

  const have = envSecretNames(copy);
  // Its own, made here; kept when set (a new Postgres password would lock the instance out of its volume).
  if (!have.has('POSTGRES_PASSWORD')) setSecret('POSTGRES_PASSWORD', randomBytes(24).toString('hex'));
  // Its own: a session of the source is no session here.
  if (!have.has('API_JWT_SECRET')) setSecret('API_JWT_SECRET', randomBytes(48).toString('hex'));
  if (sourceSecrets.has('KEYCLOAK_ADMIN_PASSWORD') && !have.has('KEYCLOAK_ADMIN_PASSWORD')) setSecret('KEYCLOAK_ADMIN_PASSWORD', randomBytes(18).toString('hex'));

  const keyFile = join(homedir(), '.ssh', `${slug}-${copy}-deploy`);
  if (!existsSync(keyFile)) {
    mkdirSync(join(homedir(), '.ssh'), { recursive: true, mode: 0o700 });
    run('ssh-keygen', ['-t', 'ed25519', '-N', '', '-C', `${slug}-${copy}-deploy`, '-f', keyFile, '-q']);
  }
  if (!have.has('VPS_SSH_KEY')) setSecret('VPS_SSH_KEY', readFileSync(keyFile, 'utf8'));

  // The source's: GitHub never shows a secret again, so they come from where they are kept (password manager).
  const asked = ['DOCUMENTS_KEY', 'DOCUMENTS_KEY_PREVIOUS', 'BACKUP_AGE_KEY', 'BACKUP_S3_ACCESS_KEY', 'BACKUP_S3_SECRET_KEY', 'GHCR_TOKEN']
    .filter((n) => sourceSecrets.has(n) && !have.has(n));
  if (asked.length) console.log(`\nThe source's secrets, from where you keep them (input hidden by gh; BACKUP_AGE_KEY: the AGE-SECRET-KEY-... line):`);
  for (const n of asked) {
    console.log(`\n${n} of ${from}:`);
    run('gh', ['secret', 'set', n, '--env', copy], { capture: false, quiet: true });
  }

  // The source's Key Vault, through its own principal with a secret of the copy's own.
  if (sourceSecrets.has('KEY_VAULT_URL') && !have.has('KEY_VAULT_CLIENT_SECRET')) {
    const vaultName = opts.vault ?? `${slug}-${from}-keys`;
    console.log(`\nKey Vault ${vaultName}`);
    const vault = JSON.parse(az('keyvault', 'show', '--name', vaultName, '--query', '{id:id, uri:properties.vaultUri, tenant:properties.tenantId}', '-o', 'json'));
    let appId = opts.sp;
    if (!appId) {
      const principals = JSON.parse(az('role', 'assignment', 'list', '--scope', vault.id, '--role', 'Key Vault Crypto Officer',
        '--query', "[?principalType=='ServicePrincipal'].principalId", '-o', 'json'));
      if (principals.length !== 1) usage(`${vaultName} has ${principals.length} service principals as Crypto Officer: name the instance's with --sp <appId>.`);
      appId = az('ad', 'sp', 'show', '--id', principals[0], '--query', 'appId', '-o', 'tsv');
    }
    // --append: the source's secret stays valid. It expires in two years (renew as in docs/OPERATIONS.md "Sealed fields").
    const secret = az('ad', 'app', 'credential', 'reset', '--id', appId, '--append', '--display-name', `${slug}-${copy}`,
      '--years', '2', '--query', 'password', '-o', 'tsv');
    setSecret('KEY_VAULT_URL', vault.uri);
    setSecret('KEY_VAULT_TENANT_ID', vault.tenant);
    setSecret('KEY_VAULT_CLIENT_ID', appId);
    setSecret('KEY_VAULT_CLIENT_SECRET', secret);
    const rules = az('keyvault', 'show', '--name', vaultName, '--query', 'properties.networkAcls.ipRules[].value', '-o', 'tsv').split('\n');
    if (!rules.some((r) => r === address || r === `${address}/32`)) {
      az('keyvault', 'network-rule', 'add', '--name', vaultName, '--ip-address', `${address}/32`);
      console.log(`  ${address} added to the vault's firewall`);
    } else console.log(`  ${address} already in the vault's firewall`);
  }

  checkQuiet();

  const sso = vars.SSO_PROVIDER || repoVars().SSO_PROVIDER || 'none';
  const hosts = [vars.WEB_SUB, vars.API_SUB, ...(sso !== 'none' ? [vars.AUTH_SUB] : []), ...(opts.mail ? [opts.mail] : []),
    opts.portainer ?? 'portainer'].map((h) => `${h}.${vars.DOMAIN}`);
  console.log(`
${copy} is set up as a copy of ${from}. Before the first refresh:
  1. The server ${opts.host} (${address}) as in docs/SERVER_SETUP.md, with this deploy key for ${vars.VPS_USER}:
       ${readFileSync(`${keyFile}.pub`, 'utf8').trim()}
     (ssh-copy-id -i ${keyFile}.pub ${vars.VPS_USER}@${opts.host}, if you can sign in there already)
  2. DNS A records to ${address}: ${hosts.join(', ')}
  3. npm run instance:copy -- refresh ${copy}${from === 'prod' ? '' : ` --from ${from}`}`);
}

// ---------------------------------------------------------------------------------------------
// refresh

/** Waits for the newest run of a workflow dispatched since `since` and follows it to its end. */
async function follow(workflow, since, label) {
  let id = '';
  for (let i = 0; i < 60 && !id; i++) {
    id = gh('run', 'list', '--workflow', workflow, '--event', 'workflow_dispatch', '--created', `>=${since}`,
      '--limit', '1', '--json', 'databaseId', '--jq', '.[0].databaseId // empty');
    if (!id) await sleep(5000);
  }
  if (!id) { console.error(`No ${label} run showed up on GitHub.`); process.exit(1); }
  console.log(`\n${label}: following run ${id}`);
  if (run('gh', ['run', 'watch', id, '--exit-status', '--interval', '10'], { capture: false, quiet: true, allowFail: true }) !== 0) {
    console.error(`\n${label} failed: gh run view ${id} --log-failed`);
    process.exit(1);
  }
}

async function dispatch(workflow, fields, label) {
  const since = new Date(Date.now() - 5000).toISOString();
  run('gh', ['workflow', 'run', workflow, '--ref', 'main', ...Object.entries(fields).flatMap(([k, v]) => ['-f', `${k}=${v}`])], { capture: false });
  await follow(workflow, since, label);
}

async function refresh() {
  if (!environments.includes(copy)) usage(`${copy} is not set up yet: npm run instance:copy -- setup ${copy} ...`);
  if (opts.backup && !/^\d{8}T\d{6}Z$/.test(opts.backup)) usage('--backup takes a stamp like 20261207T040000Z.');
  if (opts.backup && opts.fresh) usage('--backup or --fresh, not both.');
  checkQuiet();
  const vars = { ...repoVars(), ...envVars(copy) };

  // The image the source runs: the copy runs the same, so the backup fits its schema without migrations.
  const titles = JSON.parse(gh('run', 'list', '--workflow', 'vps.yml', '--status', 'success', '--limit', '100', '--json', 'displayTitle'));
  const tag = titles.map((r) => /^vps: deploy(?:-reset)? on ([\w-]+) \(tag ([\w.-]+)\)$/.exec(r.displayTitle))
    .find((m) => m?.[1] === from)?.[2];
  if (!opts['no-deploy'] && !tag) usage(`No successful vps deploy on ${from} found to take its tag from.`);
  // An older backup has the schema of its day: restoring does not migrate, a deploy does (Liquibase), else the API
  // runs against tables it does not know.
  const migrate = Boolean(opts.backup) && !opts['no-deploy'];

  const confirmation = `RESTORE ${copy} FROM ${from}`;
  console.log(`\nRefreshing ${copy} (${vars.WEB_SUB}.${vars.DOMAIN}) from ${from}:`
    + `${opts['no-deploy'] ? '' : `\n  deploy ${tag} on ${copy}`}`
    + `${opts.fresh ? `\n  a new backup of ${from}` : ''}`
    + `\n  replace ${copy}'s database and documents with ${opts.backup ? `the backup ${opts.backup}` : `${from}'s newest backup`}`
    + `${migrate ? `\n  deploy ${tag} on ${copy} again, to migrate the older backup's schema` : ''}`);
  if (!opts.yes && (await ask(`Type "${confirmation}" to continue: `)) !== confirmation) {
    console.error('Not confirmed; nothing was changed.');
    process.exit(1);
  }

  if (!opts['no-deploy']) await dispatch('vps.yml', { action: 'deploy', environment: copy, image_tag: tag }, `deploy ${tag} on ${copy}`);
  if (opts.fresh) await dispatch('backup.yml', { action: 'backup', environment: from }, `backup of ${from}`);
  await dispatch('backup.yml', { action: 'restore', environment: copy, source: from, backup: opts.backup ?? '', confirmation },
    `restore of ${from} into ${copy}`);
  if (migrate) await dispatch('vps.yml', { action: 'deploy', environment: copy, image_tag: tag }, `deploy ${tag} on ${copy} (migrations)`);

  // The API takes a moment after the restore starts it again.
  const health = `https://${vars.API_SUB}.${vars.DOMAIN}/api/v1/health/db`;
  for (let i = 0; i < 24; i++) {
    const ok = await fetch(health).then((r) => r.ok, () => false);
    if (ok) {
      console.log(`\n${copy} is a copy of ${from} again: https://${vars.WEB_SUB}.${vars.DOMAIN} (sign in as on ${from}; its mail goes to its own Mailpit).`);
      return;
    }
    await sleep(5000);
  }
  console.error(`\n${health} does not answer yet: DNS or certificates (Caddy keeps trying), or see the API's log on the server.`);
  process.exit(1);
}

// ---------------------------------------------------------------------------------------------
// the copy of one organization

/** The image tag the source runs (the newest successful vps deploy on it). */
function sourceTag() {
  const titles = JSON.parse(gh('run', 'list', '--workflow', 'vps.yml', '--status', 'success', '--limit', '100', '--json', 'displayTitle'));
  return titles.map((r) => /^vps: deploy(?:-reset)? on ([\w-]+) \(tag ([\w.-]+)\)$/.exec(r.displayTitle)).find((m) => m?.[1] === from)?.[2];
}

async function keys() {
  if (!environments.includes(copy)) usage(`${copy} is not set up yet: npm run instance:copy -- setup ${copy} ...`);
  const vars = { ...repoVars(), ...envVars(copy) };
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const b64 = (k) => Buffer.from(k).toString('base64');
  console.log(`\nOn ${from}:`);
  run('gh', ['secret', 'set', 'COPY_LOGIN_KEY', '--env', from], { input: b64(privateKey.export({ type: 'pkcs8', format: 'pem' })), capture: true });
  console.log('  COPY_LOGIN_KEY set');
  for (const [k, v] of [['COPY_API_URL', `https://${vars.API_SUB}.${vars.DOMAIN}/api/v1`], ['COPY_WEB_URL', `https://${vars.WEB_SUB}.${vars.DOMAIN}`]]) {
    gh('variable', 'set', k, '--env', from, '--body', v);
    console.log(`  ${k} = ${v}`);
  }
  console.log(`On ${copy}:`);
  setVar('COPY_LOGIN_PUBLIC_KEY', b64(publicKey.export({ type: 'spki', format: 'pem' })));
  console.log(`\nThey take effect with the next deploy of each: npm run stack -- ${from} start, npm run stack -- ${copy} start.`);
}

async function org() {
  if (!environments.includes(copy)) usage(`${copy} is not set up yet: npm run instance:copy -- setup ${copy} ...`);
  const id = (opts.org ?? '').toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) usage('--org takes the organization\'s id.');
  if (opts.backup && !/^\d{8}T\d{6}Z$/.test(opts.backup)) usage('--backup takes a stamp like 20261207T040000Z.');
  const days = opts.days ?? '7';
  if (!/^([1-9]|[12][0-9]|30)$/.test(days)) usage('--days takes 1 to 30.');
  checkQuiet();
  const vars = { ...repoVars(), ...envVars(copy) };
  if (!vars.COPY_LOGIN_PUBLIC_KEY) usage(`${copy} has no COPY_LOGIN_PUBLIC_KEY: npm run instance:copy -- keys ${copy}, then deploy both.`);
  const tag = opts['no-deploy'] ? null : sourceTag();
  if (!opts['no-deploy'] && !tag) usage(`No successful vps deploy on ${from} found to take its tag from.`);
  const confirmation = `COPY ${id} TO ${copy}`;
  console.log(`\n${copy} (${vars.WEB_SUB}.${vars.DOMAIN}) will hold only the organization ${id}:`
    + `${tag ? `\n  deploy ${tag} on ${copy}` : ''}`
    + `\n  replace ${copy}'s database and documents with ${opts.backup ? `its backup ${opts.backup}` : 'its newest backup'} of ${from}, for ${days} days`
    + `\n  everything the copy held before is dropped`);
  if (!opts.yes && (await ask(`Type "${confirmation}" to continue: `)) !== confirmation) {
    console.error('Not confirmed; nothing was changed.');
    process.exit(1);
  }
  if (tag) await dispatch('vps.yml', { action: 'deploy', environment: copy, image_tag: tag }, `deploy ${tag} on ${copy}`);
  await dispatch('backup.yml', { action: 'orgcopy', environment: copy, source: from, organization: id, backup: opts.backup ?? '', days, confirmation },
    `the organization into ${copy}`);
  const info = `https://${vars.API_SUB}.${vars.DOMAIN}/api/v1/copy/info`;
  for (let i = 0; i < 24; i++) {
    const d = await fetch(info).then((r) => (r.ok ? r.json() : null), () => null);
    if (d?.copy && d.organizationId === id) {
      console.log(`\n${copy} holds the organization from the backup ${d.stamp} until ${d.until}.`
        + `\nIts owners open it from ${from}: Organization settings, Copy for looking things up.`);
      return;
    }
    await sleep(5000);
  }
  console.error(`\n${info} does not name the organization yet: see the API's log on the server.`);
  process.exit(1);
}

async function close() {
  if (!environments.includes(copy)) usage(`${copy} is not set up.`);
  if (!opts.yes && (await ask(`Type "CLOSE ${copy}" to empty it now: `)) !== `CLOSE ${copy}`) {
    console.error('Not confirmed; nothing was changed.');
    process.exit(1);
  }
  await dispatch('backup.yml', { action: 'orgclose', environment: copy }, `close ${copy}`);
  console.log(`\n${copy} is empty and its API stopped; npm run instance:copy -- refresh ${copy} or org fills it again.`);
}

await ({ setup, refresh, keys, org, close })[command]();
