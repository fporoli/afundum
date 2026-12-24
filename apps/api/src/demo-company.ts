/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * A demo company (docs/dev/DEMO_DATA.md "Demo companies"): Acme's usual people, onboarded one after another over the
 * last 13 months, played day by day through the API's own controllers, as the person who acts, inside the business
 * clock (`clock.at`): onboarding, personal data, departments, teams, projects with customers, work time and project
 * time, absences, monthly timesheets and project reports with their decisions, Free Flows, a change of personal data,
 * last year closed; at the end one person has given notice (Fido) and one permit is about to end (Marco).
 * Each installed module adds its part (ApiPlugin.demoCompany, demo-company-part.ts): licensed and switched on, its
 * settings, its records as the people would make them, its story in the last weeks.
 *
 * The same engine as the Whale simulation (test/simulation/life.cjs), for a small company with known people: each copy
 * (the demo instance's pool, `demo-pool.ts`) gets its own name (e.g. BlueBird9) and its own addresses
 * (`marta@bluebird9.demo`), whose password is the name before the @ (`marta`), as the demo seed's.
 *
 * SQL only where no service acts as needed, each marked `SQL:`: the founder and the company are provisioned as the
 * operator would (registering would mail the founder and the operators), the demo passwords (shorter than the
 * services allow), the licences (the operator's), the company's settings that a set-up company has.
 */
import type { INestApplicationContext } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import type { Pool } from 'pg';
import { cantonHolidays } from '@apensum/shared/worktime';
import { clock } from './clock';
import { DbService } from './db.service';
import { seedDefaultRoles } from './role-templates';
import { seedDefaultStaticData } from './static-data-templates';
import { loadedDemoModules } from './plugins';
import type { DemoBooking, DemoCompanyContext, DemoCompanyPart } from './demo-company-part';
import { mintResetToken } from './password-reset';
import { purposeKey } from './jwt';
import { AuthController, parseDemoAccounts } from './auth.controller';
import { OPERATOR_ORG_ID } from '@apensum/shared/operator';
import { OrgsController } from './orgs.controller';
import { OrgRolesController } from './roles.controller';
import { LocationsController } from './locations.controller';
import { EmploymentController } from './employment.controller';
import { BasicDataController } from './basicdata.controller';
import { DEMO_AVATARS } from './demo-avatars';
import { TeamsController } from './teams.controller';
import { ProjectsController } from './projects.controller';
import { CustomersController } from './customers.controller';
import { WorkflowsController } from './workflows.controller';
import { AbsencesController } from './absences.controller';
import { WorkTimeController } from './work-time.controller';
import { ProjectTimeController } from './project-time.controller';
import { TimesheetsController } from './timesheets.controller';
import { ProjectTimesheetsController } from './project-timesheets.controller';
import { BalancesController } from './balances.controller';
import { FlowsController } from './flows.controller';
import { WorkflowConfigsController } from './workflow-configs.controller';
import { FlowTriggersController } from './flow-triggers.controller';
import { EventsController } from './events.controller';
import { StaticDataController } from './static-data.controller';
import { VaultController } from './vault.controller';

/** The names a copy gets: an attribute, an animal and a digit (BlueBird9); 4000 of them. */
export const DEMO_ATTRIBUTES = ['Blue', 'Red', 'Yellow', 'Green', 'Silver', 'Golden', 'Swift', 'Brave', 'Quiet', 'Bright', 'Wild', 'Happy', 'Lucky', 'Clever', 'Gentle', 'Mighty', 'Sunny', 'Misty', 'Rapid', 'Noble'];
export const DEMO_ANIMALS = ['Bird', 'Bull', 'Cow', 'Fox', 'Bear', 'Wolf', 'Owl', 'Lynx', 'Otter', 'Eagle', 'Horse', 'Hare', 'Deer', 'Seal', 'Swan', 'Goat', 'Badger', 'Falcon', 'Ibex', 'Marmot'];

/** A random copy name (BlueBird9). */
export function randomDemoName(random: () => number = Math.random): string {
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)];
  return `${pick(DEMO_ATTRIBUTES)}${pick(DEMO_ANIMALS)}${Math.floor(random() * 10)}`;
}

/** A copy name as typed (any case, spaces) in its canonical form, or null when it is not one. */
export function canonicalDemoName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const m = /^\s*([a-z]+?)([a-z]+?)\s*([0-9])\s*$/i.exec(raw.replace(/[\s-]/g, ''));
  if (!m) return null;
  const word = raw.replace(/[\s-]/g, '').toLowerCase();
  for (const a of DEMO_ATTRIBUTES) for (const b of DEMO_ANIMALS) for (let d = 0; d < 10; d++) {
    if (`${a}${b}${d}`.toLowerCase() === word) return `${a}${b}${d}`;
  }
  return null;
}

/** The e-mail domain of a copy's people. */
export const demoDomain = (name: string) => `${name.toLowerCase()}.demo`;

// ------------------------------------------------------------------------------------------------ the people

interface PersonSpec {
  key: string;
  display: string;
  first: string;
  last: string;
  /** Months after the founding they start (0: at the founding). */
  month: number;
  dept: string;
  manager: string | null;
  /** The role they are invited with, and the ones granted after. */
  base: 'owner' | 'admin' | 'hr' | 'manager' | 'member';
  extra: string[];
  job: string;
  gender: 'female' | 'male';
  born: string;
  street: string;
  zip: string;
  city: string;
  nationality?: string;
}

const PEOPLE: PersonSpec[] = [
  { key: 'alice', display: 'Alice Amsler', first: 'Alice', last: 'Amsler', month: 0, dept: 'administration', manager: null, base: 'owner', extra: ['admin'], job: 'Managing Director', gender: 'female', born: '1978-03-14', street: 'Seefeldstrasse 41', zip: '8008', city: 'Zürich' },
  { key: 'admin', display: 'Andreas Gubler', first: 'Andreas', last: 'Gubler', month: 0, dept: 'administration', manager: 'alice', base: 'admin', extra: [], job: 'System Administrator', gender: 'male', born: '1985-11-02', street: 'Hardstrasse 201', zip: '8005', city: 'Zürich' },
  { key: 'super', display: 'Simon Aebi', first: 'Simon', last: 'Aebi', month: 0, dept: 'finance', manager: 'alice', base: 'admin', extra: ['owner', 'hr', 'manager', 'finance'], job: 'Test Account', gender: 'male', born: '1990-06-21', street: 'Badenerstrasse 88', zip: '8004', city: 'Zürich' },
  { key: 'fido', display: 'Fido Arnold', first: 'Fido', last: 'Arnold', month: 1, dept: 'finance', manager: 'alice', base: 'member', extra: ['finance'], job: 'Accountant', gender: 'male', born: '1982-09-30', street: 'Zürichstrasse 12', zip: '8600', city: 'Dübendorf' },
  { key: 'ulla', display: 'Ulla Ammann', first: 'Ulla', last: 'Ammann', month: 1, dept: 'hr', manager: 'alice', base: 'hr', extra: [], job: 'HR Specialist', gender: 'female', born: '1987-01-17', street: 'Bahnhofstrasse 7', zip: '8302', city: 'Kloten' },
  { key: 'adam', display: 'Adam Aeschbacher', first: 'Adam', last: 'Aeschbacher', month: 2, dept: 'research-development', manager: 'alice', base: 'manager', extra: [], job: 'Head of R&D', gender: 'male', born: '1980-04-08', street: 'Rosengartenstrasse 3', zip: '8037', city: 'Zürich' },
  { key: 'marta', display: 'Marta Albrecht', first: 'Marta', last: 'Albrecht', month: 3, dept: 'sales', manager: 'adam', base: 'manager', extra: [], job: 'Head of Sales', gender: 'female', born: '1983-12-05', street: 'Forchstrasse 120', zip: '8032', city: 'Zürich' },
  { key: 'marco', display: 'Marco Arcangeli', first: 'Marco', last: 'Arcangeli', month: 4, dept: 'research-development', manager: 'adam', base: 'manager', extra: [], job: 'Team Lead', gender: 'male', born: '1988-07-23', street: 'Langstrasse 64', zip: '8004', city: 'Zürich', nationality: 'IT' },
  { key: 'uma', display: 'Uma Anliker', first: 'Uma', last: 'Anliker', month: 6, dept: 'research-development', manager: 'adam', base: 'member', extra: ['developer'], job: 'Software Developer', gender: 'female', born: '1995-02-11', street: 'Winterthurerstrasse 52', zip: '8006', city: 'Zürich' },
  { key: 'ueli', display: 'Ueli Aregger', first: 'Ueli', last: 'Aregger', month: 8, dept: 'research-development', manager: 'marco', base: 'member', extra: [], job: 'Software Developer', gender: 'male', born: '1997-10-19', street: 'Schaffhauserstrasse 230', zip: '8057', city: 'Zürich' },
];

const DEPARTMENTS: [string, string, string][] = [
  ['administration', 'Administration', 'alice'], ['hr', 'HR', 'ulla'], ['sales', 'Sales', 'marta'],
  ['research-development', 'Research & Development', 'adam'], ['finance', 'Finance', 'fido'],
];

/** Free Flows people ask, and of whom (`manager` or a department's code). */
const FLOW_TOPICS: [string, string][] = [
  ['Frage zur Lohnabrechnung', 'hr'], ['Arbeitsbestätigung', 'hr'], ['Änderung meines Pensums', 'manager'], ['Homeoffice am Freitag', 'manager'],
  ['Weiterbildung', 'manager'], ['Neuer Laptop', 'administration'], ['Zugang zum CRM', 'administration'], ['VPN verbindet nicht', 'administration'],
  ['Parkplatz', 'finance'], ['Spesenvorschuss für eine Reise', 'finance'], ['Zwischenzeugnis', 'hr'], ['Bildschirm flackert', 'administration'],
];
const REPLIES = ['Ich kümmere mich darum.', 'Erledigt, bitte prüfen.', 'Ich brauche noch etwas mehr Information.', 'Bewilligt.'];
const REJECT_NOTES = ['Bitte die Daten nochmals prüfen.', 'Ein Tag fehlt, bitte ergänzen.', 'Bitte einen kurzen Kommentar ergänzen.'];

// ------------------------------------------------------------------------------------------------ helpers

const day = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (iso: string, n: number) => day(new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000));
const monthStart = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}-01`;
const monthEnd = (y: number, m: number) => day(new Date(Date.UTC(y, m, 0)));
/** The same day `n` months later or earlier (the month's last day when it has fewer days). */
const shiftMonths = (iso: string, n: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  const last = new Date(Date.UTC(Math.floor(t / 12), (t % 12) + 1, 0)).getUTCDate();
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
};
const addMonths = (iso: string, n: number) => {
  const [y, m] = iso.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return monthStart(Math.floor(t / 12), (t % 12) + 1);
};
const weekday = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();
const as = (userId: string) => ({ user: { kind: 'local', sub: userId }, headers: {}, socket: {} }) as any;
/** A Zurich wall-clock time on a day as an ISO instant. */
function at(iso: string, hh: number, mm: number): string {
  const guess = Date.parse(`${iso}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00Z`);
  const zurich = new Date(guess).toLocaleString('sv-SE', { timeZone: 'Europe/Zurich' }).replace(' ', 'T');
  return new Date(guess - (Date.parse(`${zurich}Z`) - guess)).toISOString();
}
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** A valid Swiss social security number (EAN-13 check digit) from a number. */
function ahv(n: number): string {
  const digits = `756${String(1000_0000 + (n % 9000_0000)).padStart(9, '0')}`;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(digits[i]) * (i % 2 === 0 ? 1 : 3);
  const all = `${digits}${(10 - (sum % 10)) % 10}`;
  return `${all.slice(0, 3)}.${all.slice(3, 7)}.${all.slice(7, 11)}.${all.slice(11)}`;
}

interface Person extends PersonSpec {
  email: string;
  userId: string;
  membershipId: string;
  start: string;
  hired: boolean;
  exit?: string;
  teamId?: string | null;
  off?: Map<string, 'full' | 'half'>;
  forgot?: Map<string, string[]>;
}

export interface DemoCompanyOptions {
  /** The copy's name (BlueBird9): the company's name and slug, and its people's e-mail domain. */
  name: string;
  /** Months of history (13). */
  months?: number;
  seed?: number;
  log?: (line: string) => void;
}

/**
 * Builds a demo company and returns its id. `app` is the API's Nest application (the running API, or a CLI's context);
 * everything runs inside `clock.at`, which only this process can set, so requests served meanwhile are not touched.
 */
export async function createDemoCompany(app: INestApplicationContext, options: DemoCompanyOptions): Promise<{ orgId: string; name: string; domain: string }> {
  const sim = new DemoCompany(app, options);
  // A copy of that name exists: left alone (never removed here).
  if ((await sim.pool.query(`SELECT 1 FROM organizations WHERE slug = $1`, [options.name.toLowerCase()])).rowCount) throw new Error(`demo-company: ${options.name} exists already`);
  try {
    await sim.run();
  } catch (e) {
    // A copy that failed halfway is removed (its accounts too), so the name can be built again.
    await dropDemoCompany(sim.pool, options.name).catch(() => {});
    throw e;
  }
  return { orgId: sim.org, name: options.name, domain: sim.domain };
}

class DemoCompany {
  readonly pool: Pool;
  readonly random: () => number;
  readonly domain: string;
  readonly today = day(new Date()); // real time: the history ends today, whatever the business clock says
  readonly founded: string;
  org = '';
  people: Person[] = [];
  roles: Record<string, string> = {};
  departments: Record<string, { id: string; name: string }> = {};
  teams: Record<string, string> = {};
  locationId = '';
  projects: { id: string; name: string; owner: string; from: string; customer?: string; subprojects: Record<string, string> }[] = [];
  customers: Record<string, { id: string; contacts: string[] }> = {};
  current = '';
  agenda = new Map<string, { org: (() => Promise<unknown>)[]; person: (() => Promise<unknown>)[] }>();
  agendaRan = '';
  openFlows = new Map<string, { id: string; to: string; asker: Person; last: string; handler: Person | null }>();
  holidayCache = new Map<number, Set<string>>();
  log: (line: string) => void;
  /** The installed modules' parts (ApiPlugin.demoCompany), made when the run starts. */
  parts: DemoCompanyPart[] = [];

  constructor(readonly app: INestApplicationContext, readonly options: DemoCompanyOptions) {
    this.pool = app.get(DbService, { strict: false }).getPool() as Pool;
    this.random = rng(options.seed ?? hash(options.name));
    this.domain = demoDomain(options.name);
    this.founded = addMonths(this.today.slice(0, 7) + '-01', -(options.months ?? 13));
    this.log = options.log ?? (() => {});
  }

  chance = (p: number) => this.random() < p;
  pick = <T>(list: readonly T[]): T => list[Math.floor(this.random() * list.length)];
  between = (lo: number, hi: number) => lo + Math.floor(this.random() * (hi - lo + 1));

  async q<T = any>(text: string, params: unknown[] = []): Promise<T[]> {
    return (await this.pool.query(text, params)).rows as T[];
  }

  c<T>(cls: new (...args: any[]) => T): T {
    return this.app.get(cls as any, { strict: false }) as T;
  }

  /** What a module's part sees of the simulation (demo-company-part.ts). */
  context(): DemoCompanyContext {
    const sim = this;
    const founder = () => as(this.person('alice').userId);
    return {
      get orgId() { return sim.org; },
      get name() { return sim.options.name; },
      get today() { return sim.today; },
      get current() { return sim.current; },
      get projects() { return sim.projects; },
      get customers() { return sim.customers; },
      as,
      get: (cls) => this.c(cls),
      call: (label, fn) => this.call(label, fn),
      log: (line) => this.log(line),
      person: (key) => this.person(key),
      hired: (key) => this.hired(key),
      people: () => this.people.filter((p) => p.hired),
      working: (d) => this.working(d),
      hr: () => this.hr(),
      hrFor: (p) => this.hrFor(this.person(p.key)),
      random: () => this.random(),
      chance: (p) => this.chance(p),
      pick: (list) => this.pick(list),
      between: (lo, hi) => this.between(lo, hi),
      isWorkday: (d) => this.isWorkday(d),
      workdayFrom: (d, n) => this.workdayFrom(d, n),
      addDays,
      shiftMonths,
      monthEnd: (d) => monthEnd(Number(d.slice(0, 4)), Number(d.slice(5, 7))),
      schedule: (d, fn, kind) => this.schedule(d, fn, kind),
      decide: (table, id, rejectChance) => this.decide(table, id, rejectChance),
      approver: async (table, id) => {
        const [w] = await this.q(`SELECT assigned_to_user_id FROM workflows WHERE source_table = $1 AND source_table_uuid = $2 AND step_status = 'pending' ORDER BY workflow_started DESC LIMIT 1`, [table, id]);
        return w?.assigned_to_user_id?.[0] ?? null;
      },
      addCustomer: async (key, body) => {
        const r = await this.call('customers.create', () => (this.c(CustomersController) as any).create(this.org, founder(), body));
        const c = r.customer ?? r;
        if (c?.id) this.customers[key] = { id: c.id, contacts: (c.contacts ?? []).map((k: { id: string }) => k.id) };
      },
      newProject: (name, ownerKey, from, customer) => this.newProject(name, ownerKey, from, customer),
      staticData: async (body) => { await this.call('staticData.create', () => (this.c(StaticDataController) as any).create(this.org, body, founder())); },
      triggerTemplate: async (event, by) => { await this.call('triggers.template', () => (this.c(FlowTriggersController) as any).template(this.org, { event }, as(by))); },
      vault: {
        createMyKeys: (userId, record) => this.call('vault.createMyKeys', () => (this.c(VaultController) as any).createMyKeys(this.org, as(userId), record)),
        grantKey: (kind, objectId, to, by, wrappedKey) => this.call('vault.grant', () => (this.c(VaultController) as any).grantKey(this.org, kind, objectId, to, as(by), { wrappedKey })),
      },
    };
  }

  /** Runs a hook of every module's part, one after another. */
  async each(fn: (part: DemoCompanyPart) => Promise<unknown> | undefined): Promise<void> {
    for (const part of this.parts) await fn(part);
  }

  person(key: string): Person {
    const p = this.people.find((x) => x.key === key);
    if (!p) throw new Error(`demo-company: no ${key}`);
    return p;
  }

  hired(key: string): Person | null {
    const p = this.people.find((x) => x.key === key);
    return p?.hired ? p : null;
  }

  /** Whoever does HR's work: Ulla once she is there, before her the founder. */
  hr(): string {
    return (this.hired('ulla') ?? this.person('alice')).userId;
  }

  /** Who does HR's work on `p`'s records: never `p` themselves (four eyes), then Simon Aebi (super). */
  hrFor(p: Person): string {
    const hr = this.hr();
    return hr === p.userId ? (this.hired('super') ?? this.person('alice')).userId : hr;
  }

  working(d: string): Person[] {
    return this.people.filter((p) => p.hired && p.start <= d && (!p.exit || p.exit >= d));
  }

  holidays(y: number): Set<string> {
    let set = this.holidayCache.get(y);
    if (!set) this.holidayCache.set(y, (set = new Set(cantonHolidays(y, 'ZH').map((h: { date: string }) => h.date))));
    return set;
  }

  isWorkday(d: string) {
    return weekday(d) !== 0 && weekday(d) !== 6 && !this.holidays(Number(d.slice(0, 4))).has(d);
  }

  workdayFrom(d: string, n = 0): string {
    let x = d;
    while (!this.isWorkday(x)) x = addDays(x, 1);
    for (let i = 0; i < n; i++) {
      x = addDays(x, 1);
      while (!this.isWorkday(x)) x = addDays(x, 1);
    }
    return x;
  }

  schedule(d: string, fn: () => Promise<unknown>, kind: 'org' | 'person' = 'person') {
    if (this.agendaRan && d <= this.agendaRan) d = addDays(this.agendaRan, 1);
    if (d >= this.today) return;
    const a = this.agenda.get(d) ?? { org: [], person: [] };
    a[kind].push(fn);
    this.agenda.set(d, a);
  }

  /** A service call that may refuse (logged, not fatal). */
  async call(label: string, fn: () => Promise<any>): Promise<any> {
    try {
      const r = await fn();
      if (r?.ok === false) this.log(`  ${this.current} ${label}: ${r.error}`);
      return r ?? {};
    } catch (e) {
      this.log(`  ${this.current} ${label}: ${e instanceof Error ? e.message : e}`);
      return { ok: false, error: 'exception' };
    }
  }

  /** A service call that must work. */
  async must(label: string, fn: () => Promise<any>): Promise<any> {
    const r = await fn();
    if (!r || r.ok === false || r.offline) throw new Error(`demo-company ${label}: ${r?.error ?? 'no answer'}${r?.fields ? ` ${JSON.stringify(r.fields)}` : ''}`);
    return r;
  }

  // ---------------------------------------------------------------- the run

  async run() {
    const [{ n }] = await this.q(`SELECT count(*)::int AS n FROM organizations WHERE slug = $1`, [this.options.name.toLowerCase()]);
    if (n) throw new Error(`demo-company: ${this.options.name} exists already`);
    this.current = this.founded;
    const ctx = this.context();
    this.parts = loadedDemoModules().flatMap((m) => (m.demoCompany ? [m.demoCompany(ctx)] : []));
    await clock.at(new Date(`${this.founded}T07:00:00Z`), () => this.found());
    for (let d = this.founded; d < this.today; d = addDays(d, 1)) {
      this.current = d;
      if (d.endsWith('-01')) this.planMonth(Number(d.slice(0, 4)), Number(d.slice(5, 7)));
      await clock.at(dayTime(d), () => this.live(d));
    }
    this.log(`${this.options.name}: ${this.working(this.today).length} people, founded ${this.founded}`);
  }

  // ---------------------------------------------------------------- the company itself

  async found() {
    const alice = PEOPLE[0];
    const email = `${alice.key}@${this.domain}`;
    // SQL: the founder and the company, as the operator provisions them (registering would mail the founder and every
    // operator, and the address is a demo one): the same rows as `auth.register`, with the address proven.
    const hashOf = (pw: string) => bcrypt.hash(pw, 10);
    const now = clock.now().toISOString();
    const [u] = await this.q(`INSERT INTO users (email, display_name, first_name, last_name, locale, email_verified_at, avatar_url, login) VALUES ($1, $2, $3, $4, 'de', $5, $6, jsonb_build_object('password', jsonb_build_object('hash', $7::text))) RETURNING id`, [email, alice.display, alice.first, alice.last, now, DEMO_AVATARS[alice.key] ?? null, await hashOf(alice.key)]);
    const [org] = await this.q(`INSERT INTO organizations (slug, name, type, created_by_user_id) VALUES ($1, $2, 'enterprise', $3) RETURNING id`, [this.options.name.toLowerCase(), this.options.name, u.id]);
    this.org = org.id;
    await this.q(`UPDATE users SET organization_id = $2 WHERE id = $1`, [u.id, this.org]);
    const [m] = await this.q(`INSERT INTO organization_memberships (organization_id, user_id, status, joined_at) VALUES ($1, $2, 'active', $3) RETURNING id`, [this.org, u.id, now]);
    const seededDb = this.c(DbService).getDb()!;
    const roleIds = await seedDefaultRoles(seededDb, this.org);
    this.roles = Object.fromEntries(roleIds);
    for (const r of ['owner', 'admin', 'hr']) await this.q(`INSERT INTO membership_roles (membership_id, role_id, granted_at) VALUES ($1, $2, $3)`, [m.id, this.roles[r], now]);
    const founder: Person = { ...alice, email, userId: u.id, membershipId: m.id, start: this.founded, hired: true };
    this.people.push(founder);
    // SQL: the installed modules' licences (the operator's: the demo shows them all), and a set-up company's settings (its
    // rules written down as the defaults they are, so the setup checklist is done), as the demo seed has them.
    const modules = loadedDemoModules().flatMap((m) => (m.module ? [m.module] : []));
    for (const mod of modules) {
      await this.q(`INSERT INTO organization_licenses (organization_id, module_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [this.org, mod]);
    }
    await this.q(`UPDATE organizations SET settings = COALESCE(settings, '{}'::jsonb) || $2::jsonb WHERE id = $1`, [this.org, JSON.stringify({
      fullTimeWeeklyMinutes: 2400, legalMaxWeeklyMinutes: 2700, projectTimeToleranceMinutes: 15, region: 'ZH', ai: { monthlyLimitChf: 1, maxLevel: 'standard' },
      demo: { name: this.options.name },
    })]);
    if (seededDb) await seedDefaultStaticData(seededDb, this.org);

    const orgs = this.c(OrgsController) as any;
    await this.must('org.update', () => orgs.update(this.org, { name: this.options.name, defaultCurrency: 'CHF' }, as(founder.userId)));
    await this.call('org.setModules', () => orgs.setModules(this.org, { flows: true, events: true, ...Object.fromEntries(modules.map((m) => [m, true])) }, as(founder.userId)));
    const employment = this.c(EmploymentController) as any;

    const finance = await this.must('roles.create', () => (this.c(OrgRolesController) as any).create(this.org, {
      name: 'finance', description: 'Kunden und Projektrapporte',
      translations: { de: 'Finanzen', en: 'Finance', fr: 'Finances', it: 'Finanze' },
      permissions: ['nav.customers:see:all', 'nav.customers:edit:all', 'nav.projectTimesheet:see:all', ...this.parts.flatMap((x) => x.rolePermissions?.finance ?? [])],
    }, as(founder.userId)));
    this.roles.finance = finance.id ?? finance.role?.id;

    const loc = await this.must('locations.create', () => (this.c(LocationsController) as any).create(this.org, { name: 'Zürich', canton: 'ZH', municipality: 'Zürich' }, as(founder.userId)));
    this.locationId = loc.id ?? loc.location?.id;
    for (const [i, [code, name]] of DEPARTMENTS.entries()) {
      const d = await this.must('departments.create', () => employment.createDepartment(this.org, { name, code, sortOrder: i + 1 }, as(founder.userId)));
      this.departments[code] = { id: d.id ?? d.department?.id, name };
    }
    await this.must('departments.update', () => employment.updateDepartment(this.org, this.departments.administration.id, { leaderUserId: founder.userId }, as(founder.userId)));

    // The customers (the core's) and the projects: the internal one now, the customer projects as their people come.
    const customers = this.c(CustomersController) as any;
    for (const [key, body] of Object.entries({
      fifa: { name: 'Fussballverband Muster', street: 'Stadionweg', houseNumber: '12', zip: '8044', city: 'Zürich', country: 'CH', email: 'buchhaltung@fussballverband.example', language: 'de',
        contacts: [{ name: 'Frau Petra Beispiel', role: 'Buchhaltung', email: 'buchhaltung@fussballverband.example', phone: '044 555 20 10' }, { name: 'Herr Marco Vorlage', role: 'Projektleitung Relaunch', email: 'projekte@fussballverband.example', phone: '044 555 20 22' }] },
      bank: { name: 'Banque Exemple SA', street: 'Rue du Modèle', houseNumber: '5', zip: '1204', city: 'Genève', country: 'CH', email: 'achats@banque-exemple.example', language: 'fr',
        contacts: [{ name: 'Monsieur Jean Modèle', role: 'Achats IT', email: 'jean.modele@banque-exemple.example', phone: '022 555 41 00' }] },
    })) {
      const r = await this.must('customers.create', () => customers.create(this.org, as(founder.userId), body));
      const c = r.customer ?? r;
      this.customers[key] = { id: c.id, contacts: (c.contacts ?? []).map((k: { id: string }) => k.id) };
    }
    await this.newProject('Acme Internal Project', 'alice', this.founded, null);
    await this.newTeam('Platform', 'platform', 'alice');
    // Simon Aebi (super@, every role, the demo's test account) comes at the founding; he records the founder's own data (four eyes).
    await this.hire(PEOPLE.find((x) => x.key === 'super')!, this.founded);
    await this.must('employment.startDate', () => employment.setStartDate(this.org, founder.userId, { startDate: this.founded }, as(this.hrFor(founder))));
    await this.assign(founder, this.founded);
    await this.personalData(founder);
    await this.hardwareFlowType();
    await this.each((x) => x.founded?.());
    this.planStory();
    this.log(`founded ${this.options.name} (${this.org}) on ${this.founded}`);
  }

  /** The person's assignment from `from`: department, manager, location, job. */
  async assign(p: Person, from: string) {
    const employment = this.c(EmploymentController) as any;
    const manager = p.manager ? this.hired(p.manager) ?? this.person('alice') : null;
    const body = { validFrom: from, departmentId: this.departments[p.dept].id, managerUserId: manager?.userId ?? null, locationId: this.locationId, jobFunction: p.job, isManagement: p.key === 'alice' };
    const [existing] = await this.q(`SELECT id FROM employee_assignments WHERE organization_id = $1 AND user_id = $2 AND valid_from = $3::date`, [this.org, p.userId, from]);
    if (existing) return this.must('employment.updateAssignment', () => employment.updateAssignment(this.org, existing.id, body, as(this.hrFor(p))));
    return this.must('employment.assign', () => employment.addAssignment(this.org, p.userId, body, as(this.hrFor(p))));
  }

  /** HR fills in the person's data: personnel number, Personalien, address, civil status (and Marco's permit). */
  async personalData(p: Person) {
    const n = PEOPLE.findIndex((x) => x.key === p.key);
    const permit = p.nationality
      ? { nationality: p.nationality, residencePermitCode: 'B', residencePermitValidUntil: addDays(this.today, 21) }
      : { nationality: 'CH', placeOfOrigin: p.city };
    await this.must('basicdata.update', () => (this.c(BasicDataController) as any).update(this.org, p.userId, {
      patch: {
        personnelNumber: String(1001 + n), gender: p.gender, birthDate: p.born, socialSecurityNumber: ahv(hash(`${this.options.name}:${p.key}`)), languageCode: 'de', ...permit,
        salutation: p.gender === 'female' ? 'Frau' : 'Herr', street: p.street, postalCode: p.zip, city: p.city, country: 'CH', canton: 'ZH',
        mobile: `079 ${300 + n} ${String(10 + n * 7).padStart(2, '0')} ${String(20 + n * 3).padStart(2, '0')}`, email: `${p.first.toLowerCase()}.${p.last.toLowerCase()}@privat.example`,
        civilStatus: n % 3 === 0 ? 'married' : 'single',
      },
    }, as(this.hrFor(p))));
  }

  /** A planned person starts on `iso`: invited, the invitation accepted (the demo password), roles, data, assignment, team. */
  async hire(spec: PersonSpec, iso: string) {
    const orgs = this.c(OrgsController) as any;
    const auth = this.c(AuthController) as any;
    const employment = this.c(EmploymentController) as any;
    const alice = this.person('alice');
    const email = `${spec.key}@${this.domain}`;
    const inv = await this.must('org.invite', () => orgs.invite(this.org, { email, roleId: this.roles[spec.base] }, as(alice.userId)));
    // The person reads the invitation in their mailbox.
    const [{ token }] = await this.q(`SELECT token FROM organization_invitations WHERE id = $1`, [inv.id]);
    await this.must('auth.acceptInvitation', () => auth.acceptInvitation({ token, displayName: spec.display, password: `${spec.key}-${this.options.name}-demo` }));
    // The new account proves its address: the person opens the link mailed to it (the token as the mail carries it).
    const [account] = await this.q(`SELECT id, login->'password'->>'hash' AS password_hash FROM users WHERE email = $1 AND organization_id = $2`, [email, this.org]);
    const link = mintResetToken(purposeKey('email-verify'), account.id, account.password_hash, Math.floor(Date.now() / 1000)); // real time: the link's own expiry
    await this.must('auth.verify', () => auth.verifyEmail({ token: link }));
    const userId = account.id as string;
    // SQL: the demo password is the name before the @ (shorter than the service allows), as the demo seed's.
    await this.q(`UPDATE users SET login = login || jsonb_build_object('password', jsonb_build_object('hash', $1::text)) WHERE id = $2`, [await bcrypt.hash(spec.key, 10), userId]);
    // SQL: the fantasy portrait, as Acme's in the seed (an upload through users/me/avatar takes only PNG, JPEG or WebP).
    await this.q(`UPDATE users SET first_name = $2, last_name = $3, locale = 'de', avatar_url = COALESCE(avatar_url, $4) WHERE id = $1`, [userId, spec.first, spec.last, DEMO_AVATARS[spec.key] ?? null]);
    const [m] = await this.q(`SELECT id FROM organization_memberships WHERE organization_id = $1 AND user_id = $2`, [this.org, userId]);
    const p: Person = { ...spec, email, userId, membershipId: m.id, start: iso, hired: true };
    this.people.push(p);
    await this.must('employment.startDate', () => employment.setStartDate(this.org, p.userId, { startDate: iso }, as(this.hrFor(p))));
    for (const r of spec.extra) await this.call('org.grantRole', () => orgs.grantRole(this.org, m.id, { roleId: this.roles[r] }, as(alice.userId)));
    await this.assign(p, iso);
    await this.personalData(p);
    const lead = DEPARTMENTS.find(([code, , leader]) => code === p.dept && leader === p.key);
    if (lead) await this.must('departments.update', () => employment.updateDepartment(this.org, this.departments[p.dept].id, { leaderUserId: p.userId }, as(this.hr())));
    // Those who report to someone who comes later are moved to them on their arrival.
    for (const x of this.people.filter((y) => y.manager === p.key && y !== p)) await this.assign(x, iso);
    // The first HR person takes over: the founder gives HR away.
    if (p.key === 'ulla') await this.call('org.revokeRole', () => orgs.revokeRole(this.org, alice.membershipId, this.roles.hr, as(alice.userId)));
    await this.structure(p);
    await this.each((x) => x.hired?.(p));
    this.log(`  ${iso}: ${p.display} starts`);
  }

  async newTeam(name: string, code: string, leadKey: string) {
    const teams = this.c(TeamsController) as any;
    const t = await this.must('teams.create', () => teams.create(this.org, { name, code, leadUserId: this.person(leadKey).userId }, as(this.person('alice').userId)));
    this.teams[code] = t.id ?? t.team?.id;
  }

  async joinTeam(p: Person, code: string) {
    if (!this.teams[code] || p.teamId === this.teams[code]) return;
    await this.call('teams.addMember', () => (this.c(TeamsController) as any).addMember(this.teams[code], { userId: p.userId }, as(this.person('alice').userId)));
    p.teamId = this.teams[code];
  }

  /** What a newcomer brings: their team, and the customer project that starts with them. */
  async structure(p: Person) {
    if (p.key === 'ulla') await this.newTeam('People & Culture', 'people-culture', 'ulla');
    if (p.key === 'marco') {
      await this.newTeam('Product Development', 'product-development', 'marco');
      for (const x of this.people.filter((y) => y.dept === 'research-development' && y !== p)) await this.joinTeam(x, 'product-development');
      await this.newProject('Website FIFA Relaunch', 'adam', this.current, { customer: 'fifa', reference: 'Auftrag FV-2026-031', contact: 1, rate: 150, subprojects: ['Design phase', 'Implementation phase'] });
    }
    if (['uma', 'ueli', 'adam'].includes(p.key) && this.teams['product-development']) await this.joinTeam(p, 'product-development');
    if (p.key === 'ueli' || p.key === 'uma') await this.joinTeam(p, 'product-development');
    if (p.key === 'admin' || p.key === 'super') await this.joinTeam(p, 'platform');
    if (p.key === 'uma') {
      await this.newProject('Microsoft 365 Intro @ UBS', 'marta', this.current, { customer: 'bank', reference: 'PO 4500-1187', contact: 0, rate: 170, subprojects: ['365 Status Assessment'] });
    }
  }

  async newProject(name: string, ownerKey: string, from: string, customer: { customer: string; reference: string; contact: number; rate: number; subprojects: string[] } | null) {
    const projects = this.c(ProjectsController) as any;
    const owner = this.person(ownerKey);
    const c = customer ? this.customers[customer.customer] : null;
    const teamIds = customer && this.teams['product-development'] ? [this.teams['product-development']] : [];
    const created = await this.must('projects.create', () => projects.create(this.org, {
      name, ownerUserId: owner.userId, type: customer ? 'customer' : 'internal', teamIds,
      ...(c ? { customerId: c.id, customerReference: customer!.reference, customerContactId: c.contacts[customer!.contact] ?? null } : {}),
    }, as(owner.userId)));
    const project = { id: created.id ?? created.project?.id, name, owner: ownerKey, from, customer: customer?.customer, subprojects: {} as Record<string, string> };
    for (const s of customer?.subprojects ?? []) {
      const sub = await this.must('projects.subCreate', () => projects.subCreate(project.id, { name: s, ownerUserId: owner.userId, type: 'phase' }, as(owner.userId)));
      project.subprojects[s] = sub.id ?? sub.subproject?.id;
    }
    this.projects.push(project);
    await this.each((x) => x.projectCreated?.(project, customer?.rate ?? null));
    return project;
  }

  // ---------------------------------------------------------------- decisions

  /** Whoever a record's open step waits for decides it, step by step (now and then sent back). */
  async decide(sourceTable: string, id: string, rejectChance = 0): Promise<'approved' | 'rejected' | 'none'> {
    const workflows = this.c(WorkflowsController) as any;
    for (let guard = 0; guard < 8; guard++) {
      const [w] = await this.q(`
        SELECT w.workflow_id, w.assigned_to_user_id,
          (SELECT st FROM jsonb_array_elements(COALESCE(w.steps, d.steps)) st WHERE st->>'key' = w.step LIMIT 1) AS step
        FROM workflows w JOIN workflow_definitions d ON d.workflow_def_id = w.workflow_def_id
        WHERE w.source_table = $1 AND w.source_table_uuid = $2 AND w.step_status = 'pending' ORDER BY w.workflow_started DESC LIMIT 1`, [sourceTable, id]);
      if (!w) return guard === 0 ? 'none' : 'approved';
      const decider = w.assigned_to_user_id[0];
      const rejectable = w.step?.rejectable !== false && w.step?.reject !== 'none';
      if (rejectable && this.chance(rejectChance)) {
        const r = await this.call(`decide.reject.${sourceTable}`, () => workflows.reject(w.workflow_id, { note: this.pick(REJECT_NOTES) }, as(decider)));
        if (r?.ok === false) return 'none';
        return 'rejected';
      }
      const r = await this.call(`decide.approve.${sourceTable}`, () => workflows.approve(w.workflow_id, {}, as(decider)));
      if (r?.ok === false) return 'none';
    }
    return 'approved';
  }

  // ---------------------------------------------------------------- the agenda

  planMonth(y: number, m: number) {
    const first = monthStart(y, m);
    const monthIndex = (y * 12 + m) - (Number(this.founded.slice(0, 4)) * 12 + Number(this.founded.slice(5, 7)));
    // Who starts this month (on its first working day after the founding's).
    for (const spec of PEOPLE.filter((x) => x.month === monthIndex && x.key !== 'alice' && x.key !== 'super')) {
      const d = this.workdayFrom(monthIndex === 0 ? addDays(first, 1) : first, monthIndex === 0 ? PEOPLE.indexOf(spec) : 0);
      this.schedule(d, () => this.hire(spec, d), 'org');
    }
    // Fido gives notice two weeks before the history ends: HR records the last day, the end of next month.
    const notice = this.workdayFrom(addDays(this.today, -14));
    if (notice.slice(0, 7) === first.slice(0, 7)) {
      const [ty, tm] = this.today.split('-').map(Number);
      this.schedule(notice, async () => {
        const fido = this.hired('fido');
        if (!fido) return;
        const lastDay = monthEnd(tm === 12 ? ty + 1 : ty, tm === 12 ? 1 : tm + 1);
        await this.call('employment.exitDate', () => (this.c(EmploymentController) as any).setExitDate(this.org, fido.userId, { lastDay }, as(this.hrFor(fido))));
        fido.exit = lastDay;
        await this.each((x) => x.leaving?.(fido));
      }, 'org');
    }
    const prev = monthStart(m === 1 ? y - 1 : y, m === 1 ? 12 : m - 1);
    for (const part of this.parts) part.month?.(first, first > this.founded ? prev : null);
    if (first > this.founded) {
      this.schedule(this.workdayFrom(first, 15), () => this.followUp(prev), 'org');
      // The month before is handed in on the first working days; Ueli leaves the last one open (HR's reminder shows).
      const lastClosed = addMonths(this.today.slice(0, 7) + '-01', -1);
      for (const p of this.people.filter((x) => x.hired && x.start <= monthEnd(Number(prev.slice(0, 4)), Number(prev.slice(5, 7))) && (!x.exit || x.exit >= prev))) {
        if (p.key === 'ueli' && prev === lastClosed) continue;
        const d = this.workdayFrom(first, this.chance(0.9) ? this.between(0, 3) : this.between(4, 9));
        this.schedule(d, () => this.handIn(p, prev));
      }
    }
    if (m === 1) {
      this.schedule(this.workdayFrom(`${y}-01-26`), () => this.closeYear(y - 1), 'org');
      this.schedule(this.workdayFrom(`${y}-02-24`), () => this.closeYear(y - 1), 'org');
    }
    for (const p of this.working(first).filter((x) => x.key !== 'alice')) {
      if (this.chance(0.04)) this.schedule(addDays(first, this.between(0, 27)), () => this.askDataChange(p));
      if (p.key !== 'super' && this.chance(0.08)) this.schedule(this.workdayFrom(addDays(first, this.between(0, 25))), () => this.orderHardware(p));
      const ahead = addDays(first, this.between(14, 60));
      const summer = ['07', '08'].includes(ahead.slice(5, 7));
      if (this.chance(summer ? 0.55 : ahead.slice(5, 7) === '12' ? 0.4 : 0.17)) this.schedule(addDays(first, this.between(0, 25)), () => this.askVacation(p, ahead, summer));
    }
  }

  async live(d: string) {
    const a = this.agenda.get(d);
    this.agenda.delete(d);
    this.agendaRan = d;
    for (const fn of a?.org ?? []) await fn();
    for (const fn of a?.person ?? []) await fn();
    if (!this.isWorkday(d)) return;
    for (const p of this.working(d)) await this.workDay(p, d);
    const people = this.working(d).filter((p) => p.key !== 'alice' && p.key !== 'super');
    for (let i = this.between(0, 2); i > 0 && people.length; i--) if (this.chance(0.5)) await this.askFlow(this.pick(people));
    await this.takeOver();
  }

  // ---------------------------------------------------------------- people's days

  async workDay(p: Person, d: string) {
    if (p.key === 'super') return;
    const off = p.off?.get(d);
    if (off === 'full') return;
    if (!off && this.chance(0.012)) {
      const days = this.between(1, 3);
      let end = d;
      for (let i = 1; i < days; i++) end = this.workdayFrom(addDays(end, 1));
      const r = await this.call('absences.submit', () => (this.c(AbsencesController) as any).submit(this.org, { dateStart: d, dateEnd: end, absenceType: 'sickness' }, as(p.userId)));
      if (r.ok) {
        p.off ??= new Map();
        for (let x = d; x <= end; x = addDays(x, 1)) p.off.set(x, 'full');
        return;
      }
    }
    if (this.chance(0.004)) {
      p.forgot ??= new Map();
      p.forgot.set(d.slice(0, 7), [...(p.forgot.get(d.slice(0, 7)) ?? []), d]);
      return;
    }
    const minutes = off === 'half' ? this.between(225, 255) : this.between(465, 510);
    const checkIn = at(d, this.between(7, 8), this.pick([0, 15, 30, 45]));
    const checkOut = new Date(Date.parse(checkIn) + minutes * 60_000).toISOString();
    await this.call('work.addEntry', () => (this.c(WorkTimeController) as any).addEntry(this.org, p.userId, { checkIn, checkOut, comment: off === 'half' ? 'Halber Tag' : undefined }, as(p.userId)));
    const booking = this.bookingFor(p);
    if (booking) {
      const end = new Date(Date.parse(checkIn) + Math.round(minutes * (0.6 + this.random() * 0.3)) * 60_000).toISOString();
      const customer = !!booking.project.customer;
      await this.call('projectTime.create', () => (this.c(ProjectTimeController) as any).create(this.org, {
        projectId: booking.project.id, subprojectId: booking.subprojectId, startTime: checkIn, endTime: end,
        description: customer ? this.pick(booking.texts) : undefined, comment: customer ? undefined : this.pick(['Analyse', 'Entwicklung', 'Sitzungen', 'Dokumentation', 'Review']),
      }, as(p.userId)));
    }
    await this.each((x) => x.workDay?.(p, d, booking));
  }

  /** What a person books on: R&D the relaunch (design first, then the implementation), Marta the M365 assessment, the rest internal. */
  bookingFor(p: Person): DemoBooking | null {
    const internal = this.projects.find((x) => !x.customer);
    const fifa = this.projects.find((x) => x.customer === 'fifa');
    const bank = this.projects.find((x) => x.customer === 'bank');
    if (fifa && ['adam', 'marco', 'uma', 'ueli'].includes(p.key) && this.chance(0.85)) {
      const design = this.current < addDays(fifa.from, 75);
      return {
        project: fifa, subprojectId: fifa.subprojects[design ? 'Design phase' : 'Implementation phase'] ?? null,
        texts: design ? ['Wireframes Startseite', 'Workshop mit dem Kunden', 'Designentwurf Spielplan', 'Abstimmung Corporate Design'] : ['Frontend-Umsetzung', 'Anbindung Ticketing', 'Tests und Bugfixing', 'Deployment Testumgebung'],
      };
    }
    if (bank && p.key === 'marta' && this.chance(0.6)) {
      return { project: bank, subprojectId: bank.subprojects['365 Status Assessment'] ?? null, texts: ['Interviews mit den Fachbereichen', 'Analyse der Lizenzen', 'Bericht Status Assessment', 'Präsentation beim Kunden'] };
    }
    for (const part of this.parts) {
      const b = part.booking?.(p);
      if (b) return b;
    }
    return internal ? { project: internal, subprojectId: null, texts: [] } : null;
  }

  async askVacation(p: Person, from: string, summer: boolean) {
    if (p.exit && p.exit <= from) return;
    const len = this.between(1, summer ? 10 : 5);
    const span: string[] = [];
    for (let d = this.workdayFrom(from); span.length < len; d = this.workdayFrom(addDays(d, 1))) span.push(d);
    if (span.some((d) => p.off?.has(d))) return;
    const half = len === 1 && this.chance(0.3);
    const r = await this.call('absences.submit', () => (this.c(AbsencesController) as any).submit(this.org, { dateStart: span[0], dateEnd: span[span.length - 1], absenceType: 'vacation', halfDay: half, note: summer ? 'Sommerferien' : 'Ferien' }, as(p.userId)));
    if (!r.ok) return;
    p.off ??= new Map();
    for (const d of span) p.off.set(d, half ? 'half' : 'full');
    this.schedule(this.workdayFrom(addDays(this.current, this.between(1, 3))), async () => {
      if ((await this.decide('absences', r.id, 0.05)) === 'rejected') for (const d of span) p.off?.delete(d);
    });
  }

  async handIn(p: Person, periodStart: string) {
    const timesheets = this.c(TimesheetsController) as any;
    const projectTimesheets = this.c(ProjectTimesheetsController) as any;
    const submitted = await this.call('timesheet.submit', () => timesheets.submit(this.org, { periodStart, note: null }, as(p.userId)));
    if (submitted.ok) {
      const id = submitted.id ?? submitted.period?.id;
      const forgot = p.forgot?.get(periodStart.slice(0, 7)) ?? [];
      this.schedule(this.workdayFrom(addDays(this.current, this.between(1, 3))), async () => {
        if ((await this.decide('timesheet_periods', id, forgot.length ? 0.9 : 0.03)) === 'rejected') this.schedule(this.workdayFrom(addDays(this.current, 1)), () => this.complete(p, periodStart, forgot));
      });
    }
    const projectMonth = await this.call('projectTimesheet.submit', () => projectTimesheets.submit(this.org, { periodStart, note: null }, as(p.userId)));
    if (projectMonth.ok) {
      this.schedule(this.workdayFrom(addDays(this.current, this.between(1, 4))), async () => {
        for (const r of await this.q(`SELECT id FROM project_time_periods WHERE organization_id = $1 AND user_id = $2 AND period_start = $3::date`, [this.org, p.userId, periodStart])) await this.decide('project_time_periods', r.id, 0.02);
      });
    }
    await this.each((x) => x.handedIn?.(p, periodStart));
  }

  async complete(p: Person, periodStart: string, forgot: string[]) {
    for (const d of forgot.splice(0)) {
      const checkIn = at(d, 8, 0);
      await this.call('work.addEntry', () => (this.c(WorkTimeController) as any).addEntry(this.org, p.userId, { checkIn, checkOut: new Date(Date.parse(checkIn) + 504 * 60_000).toISOString(), comment: 'Nachgetragen' }, as(p.userId)));
    }
    const again = await this.call('timesheet.submit', () => (this.c(TimesheetsController) as any).submit(this.org, { periodStart, note: 'Ergänzt' }, as(p.userId)));
    if (again.ok) this.schedule(this.workdayFrom(addDays(this.current, this.between(1, 2))), () => this.decide('timesheet_periods', again.id ?? again.period?.id, 0));
  }

  async followUp(periodStart: string) {
    const [y, m] = periodStart.split('-').map(Number);
    const lastClosed = addMonths(this.today.slice(0, 7) + '-01', -1);
    for (const p of this.people.filter((x) => x.hired && x.start <= monthEnd(y, m) && (!x.exit || x.exit >= periodStart))) {
      if (p.key === 'ueli' && periodStart === lastClosed) continue;
      const [t] = await this.q(`SELECT id, status FROM timesheet_periods WHERE organization_id = $1 AND user_id = $2 AND period_start = $3::date`, [this.org, p.userId, periodStart]);
      if (t?.status === 'approved') continue;
      if (!t || t.status === 'open') {
        const sent = await this.call('followUp.submit', () => (this.c(TimesheetsController) as any).submit(this.org, { periodStart, note: 'Nach Erinnerung von HR eingereicht' }, as(p.userId)));
        if (sent.ok) await this.decide('timesheet_periods', sent.id ?? sent.period?.id, 0);
      } else if (t.status === 'submitted') await this.decide('timesheet_periods', t.id, 0);
      else if (t.status === 'rejected') await this.complete(p, periodStart, p.forgot?.get(periodStart.slice(0, 7)) ?? []);
      for (const r of await this.q(`SELECT id FROM project_time_periods WHERE organization_id = $1 AND user_id = $2 AND period_start = $3::date AND status = 'submitted'`, [this.org, p.userId, periodStart])) await this.decide('project_time_periods', r.id, 0);
    }
  }

  /** HR closes the year for everyone who worked in it; HR's own year by someone else (four eyes). */
  async closeYear(y: number) {
    const people = this.people.filter((p) => p.hired && p.start <= `${y}-12-31`);
    const byActor = new Map<string, string[]>();
    for (const p of people) byActor.set(this.hrFor(p), [...(byActor.get(this.hrFor(p)) ?? []), p.userId]);
    for (const [actor, userIds] of byActor) {
      await this.call('balances.closeYears', () => (this.c(BalancesController) as any).closeYears(this.org, { year: y, userIds }, as(actor)));
    }
  }

  async askDataChange(p: Person) {
    const r = await this.call('basicdata.request', () => (this.c(BasicDataController) as any).requestChange(this.org, p.userId, {
      patch: { street: `${this.pick(['Dorfstrasse', 'Seeweg', 'Lindenweg', 'Hauptgasse'])} ${this.between(1, 80)}`, postalCode: String(this.between(8000, 8099)), city: 'Zürich' },
    }, as(p.userId)));
    if (r.ok) this.schedule(this.workdayFrom(addDays(this.current, this.between(1, 3))), () => this.decide('basicdata', p.userId, 0.05));
  }


  // ---------------------------------------------------------------- Flow-Designer, Auslöser, HR-Prozesse, more

  /** The company's own flow type "Hardware bestellen": the manager approves, then IT (Administration) orders it. */
  async hardwareFlowType() {
    const alice = this.person('alice').userId;
    const designer = this.c(WorkflowConfigsController) as any;
    await this.call('flowTypes.save', () => designer.saveType(this.org, 'hardware', { names: { de: 'Hardware bestellen', en: 'Order hardware', fr: 'Commander du matériel', it: 'Ordinare hardware' }, confidential: false }, as(alice)));
    await this.call('workflowConfigs.save', () => designer.save(this.org, 'flows.flow', { config: { version: 1, steps: [
      { key: 'approve', do: ['review'], assignTo: 'manager', reject: 'back', label: { de: 'Bewilligen', en: 'Approve', fr: 'Approuver', it: 'Approvare' } },
      { key: 'order', do: ['task'], assignTo: 'department:administration', label: { de: 'Bestellen', en: 'Order', fr: 'Commander', it: 'Ordinare' } },
    ] } }, as(alice), 'hardware'));
  }

  /** Someone orders hardware; the manager and then IT decide in the next days (the last ones still wait). */
  async orderHardware(p: Person) {
    const what = this.pick(['Zweiter Bildschirm', 'Headset', 'Docking-Station', 'Ergonomische Maus', 'Neuer Laptop']);
    const r = await this.call('flows.hardware', () => (this.c(FlowsController) as any).create(this.org, { subject: what, message: `Ich brauche bitte: ${what}.`, type: 'hardware' }, [], as(p.userId)));
    if (!r.ok) return;
    const id = r.id ?? r.flow?.id;
    const decideAt = this.workdayFrom(addDays(this.current, this.between(1, 4)));
    if (decideAt >= addDays(this.today, -6)) return;
    this.schedule(decideAt, () => this.decideFlow(id));
  }

  /** Each open step of a flow with set steps, decided by whoever it waits for (a department's step taken first). */
  async decideFlow(flowId: string) {
    const workflows = this.c(WorkflowsController) as any;
    for (let guard = 0; guard < 6; guard++) {
      const [w] = await this.q(`SELECT workflow_id, assigned_to_user_id FROM workflows WHERE source_table_uuid = $1 AND step_status = 'pending' ORDER BY workflow_started DESC LIMIT 1`, [flowId]);
      if (!w?.assigned_to_user_id?.length) return;
      const decider = w.assigned_to_user_id[0];
      let r = await this.call('flow.approve', () => workflows.approve(w.workflow_id, {}, as(decider)));
      if (r?.error === 'take-first') {
        await this.call('flow.take', () => workflows.take(w.workflow_id, {}, as(decider)));
        r = await this.call('flow.approve', () => workflows.approve(w.workflow_id, {}, as(decider)));
      }
      if (r?.ok === false) return;
    }
  }

  /**
   * What happens in the last weeks, by days before today: the dates (Termine), Marco's permit (the Auslöser), and the
   * modules' stories (notes, ...).
   */
  planStory() {
    const at = (daysAgo: number, fn: () => Promise<unknown>) => this.schedule(this.workdayFrom(addDays(this.today, -daysAgo)), fn, 'org');
    at(21, () => this.events());
    at(2, () => this.permitTrigger());
    for (const part of this.parts) part.story?.(at);
  }

  /**
   * Termine: the weekly team meeting on Mondays (for everyone, no answers asked; some already past) and the Christmas
   * dinner on a Friday ahead, which most have answered (Uma maybe, Fido no: he has left by then, Marco not yet).
   */
  async events() {
    const alice = this.person('alice');
    const ctrl = this.c(EventsController) as any;
    const weekday = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
    const next = (from: string, dow: number) => { let d = from; while (weekday(d) !== dow) d = addDays(d, 1); return d; };
    await this.call('events.meeting', () => ctrl.create(this.org, {
      title: 'Teamsitzung', description: 'Wochenstart: Prioritäten, Abwesenheiten, Kundentermine.', location: 'Sitzungszimmer 2. OG',
      date: next(this.current, 1), start: '09:00', end: '09:30', allDay: false, teamIds: [], askResponse: false, mailInvite: false, repeatUntil: addDays(this.today, 56),
    }, as(alice.userId)));
    const dinner = await this.call('events.dinner', () => ctrl.create(this.org, {
      title: 'Weihnachtsessen', description: 'Apéro ab 18:30, Essen um 19:15. Partnerinnen und Partner sind willkommen.', location: 'Zunfthaus zur Waag, Zürich',
      date: next(addDays(this.today, 16), 5), start: '18:30', end: '23:00', allDay: false, teamIds: [], askResponse: true, mailInvite: false, repeatUntil: '',
    }, as(alice.userId)));
    const id = dinner?.ids?.[0];
    if (!id) return;
    const answers: [string, string, string, number][] = [
      ['alice', 'yes', '', 0], ['marta', 'yes', '', 2], ['ueli', 'yes', '', 3], ['adam', 'yes', '', 6],
      ['uma', 'maybe', 'Kinderbetreuung noch offen', 8], ['fido', 'no', 'Bin dann schon weg.', 9],
    ];
    for (const [key, answer, reason, after] of answers) {
      const p = this.hired(key);
      if (p) this.schedule(this.workdayFrom(addDays(this.current, after)), () => this.call('events.answer', () => ctrl.respond(this.org, id, { answer, reason }, as(p.userId))));
    }
  }

  /** The Auslöser for permits (HR's template "Bewilligung erneuern"): Marco's permit ends soon, so a flow opens for HR. */
  async permitTrigger() {
    const ulla = this.hired('ulla');
    if (ulla) await this.call('triggers.template', () => (this.c(FlowTriggersController) as any).template(this.org, { event: 'permitExpires' }, as(ulla.userId)));
  }

  // ---------------------------------------------------------------- Free Flows

  async askFlow(p: Person) {
    const flows = this.c(FlowsController) as any;
    const staffed = new Set(this.working(this.current).map((x) => x.dept));
    const options = FLOW_TOPICS.filter(([, to]) => to !== p.dept && (to === 'manager' || staffed.has(to)));
    if (!options.length) return;
    const [subject, to] = this.pick(options);
    const dept = to === 'manager' ? null : this.departments[to];
    const type = ({ hr: 'hr', administration: 'support', finance: 'service', manager: 'other' } as Record<string, string>)[to];
    const r = await this.call('flows.create', () => flows.create(this.org, {
      subject, type, message: `${subject}: Könnt ihr mir bitte helfen? Danke, ${p.first}`,
      ...(dept ? { target: 'department', departmentId: dept.id } : { target: 'manager' }),
      ...(this.chance(0.3) ? { dueDate: addDays(this.current, this.between(3, 20)) } : {}),
    }, [], as(p.userId)));
    if (!r.ok) return;
    const id = r.id ?? r.flow?.id;
    const open = { id, to, asker: p, last: this.current, handler: null as Person | null };
    this.openFlows.set(id, open);
    if (this.chance(0.2)) return;
    this.schedule(this.workdayFrom(addDays(this.current, this.between(1, 4))), async () => {
      const h = to === 'manager'
        ? this.people.find((x) => x.key === p.manager && x.hired) ?? this.person('alice')
        : this.working(this.current).find((x) => x.dept === to && x !== p);
      if (!h || !this.openFlows.has(id)) return;
      if (dept) await this.call('flows.take', () => flows.take(this.org, id, {}, as(h.userId)));
      const a = await this.call('flows.reply', () => flows.reply(this.org, id, { body: this.pick(REPLIES) }, [], as(h.userId)));
      if (!a?.ok) return;
      open.last = this.current;
      open.handler = h;
      if (this.chance(0.85)) this.schedule(this.workdayFrom(addDays(this.current, this.between(0, 4))), () => this.resolveFlow(id, h));
    });
  }

  async resolveFlow(id: string, h: Person) {
    if (!this.openFlows.has(id)) return;
    const r = await this.call('flows.resolve', () => (this.c(FlowsController) as any).setStatus(this.org, id, { status: 'resolved' }, as(h.userId)));
    if (r?.ok) this.openFlows.delete(id);
  }

  /** A flow that waited two weeks is taken over by a colleague of its department now and then. */
  async takeOver() {
    for (const open of [...this.openFlows.values()]) {
      const waited = (Date.parse(this.current) - Date.parse(open.last)) / 86_400_000;
      if (waited < 14 || open.to === 'manager' || !this.chance(0.3)) continue;
      const who = this.working(this.current).find((x) => x.dept === open.to && x !== open.asker && x !== open.handler);
      if (!who) continue;
      const flows = this.c(FlowsController) as any;
      const t = await this.call('flows.takeOver', () => flows.take(this.org, open.id, {}, as(who.userId)));
      if (!t?.ok) continue;
      await this.call('flows.reply', () => flows.reply(this.org, open.id, { body: 'Entschuldigung für die Wartezeit, ich übernehme.' }, [], as(who.userId)));
      open.last = this.current;
      open.handler = who;
      this.schedule(this.workdayFrom(addDays(this.current, this.between(0, 3))), () => this.resolveFlow(open.id, who));
    }
  }
}

/** The business time during a simulated day: from 8:00 on, a real second ten simulated minutes, at most until 18:00. */
function dayTime(d: string): () => Date {
  const start = Date.parse(at(d, 8, 0));
  const real = Date.now(); // real time: how far the simulated day has run on
  return () => new Date(Math.min(start + (Date.now() - real) * 600, start + 10 * 3_600_000)); // real time: as above
}

function hash(s: string): number {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h;
}

/**
 * Removes a demo company with its people (their accounts belong to it alone: the copy's own domain). True when there
 * was one. SQL: no service deletes an organization (there is no such action for anyone, on purpose).
 */
export async function dropDemoCompany(pool: Pool, name: string): Promise<boolean> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const org = (await client.query(`SELECT id FROM organizations WHERE slug = $1 AND settings->'demo'->>'name' = $2`, [name.toLowerCase(), name])).rows[0] as { id: string } | undefined;
    const users = (await client.query(`SELECT id FROM users WHERE email LIKE $1`, [`%@${demoDomain(name)}`])).rows.map((r: { id: string }) => r.id);
    if (!org && !users.length) {
      await client.query('ROLLBACK');
      return false;
    }
    const ids = (list: string[]) => `ARRAY[${list.map((x) => `'${x.replace(/[^0-9a-f-]/gi, '')}'`).join(',')}]::uuid[]`;
    if (org) await deleteWithDependents(client, 'public', 'organizations', `id = '${org.id.replace(/[^0-9a-f-]/gi, '')}'`);
    // An organization a founder that failed halfway left without its demo mark.
    if (users.length) {
      await deleteWithDependents(client, 'public', 'organizations', `slug = '${name.toLowerCase().replace(/[^a-z0-9]/g, '')}' AND created_by_user_id = ANY(${ids(users)})`);
      await deleteWithDependents(client, 'public', 'users', `id = ANY(${ids(users)})`);
    }
    await client.query('COMMIT');
    return true;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/**
 * The shared demo organizations of the seed, dropped so that the seed makes them again as new (the demo instance's
 * timer, `demo-company.js reset-shared`, docs/dev/DEMO_DATA.md): every organization one of the login screen's demo
 * accounts (`login.demo_accounts`) is an active member of (Acme, Globx, Social, the modules' own), what hangs on them,
 * and their people (the rows of those organizations, and rows of the accounts' domains in none); never a demo company
 * of a visitor (`demo_companies`) or the Admin organization. Returns the organizations' names.
 */
export async function dropSharedDemoOrganizations(pool: Pool): Promise<string[]> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const [setting] = (await client.query(`SELECT "values" FROM instance_settings WHERE key = 'login.demo_accounts'`)).rows as { values?: unknown }[];
    const emails = [...new Set(parseDemoAccounts(setting?.values).map((a) => a.user.toLowerCase()))];
    const domains = [...new Set(emails.map((e) => e.split('@')[1]).filter(Boolean))];
    const orgs = emails.length ? (await client.query(
      `SELECT DISTINCT o.id, o.name FROM organizations o
         JOIN organization_memberships m ON m.organization_id = o.id AND m.status = 'active'
         JOIN users u ON u.id = m.user_id
       WHERE lower(u.email) = ANY($1) AND o.id <> $2 AND NOT EXISTS (SELECT 1 FROM demo_companies d WHERE d.organization_id = o.id)`,
      [emails, OPERATOR_ORG_ID])).rows as { id: string; name: string }[] : [];
    const orgIds = orgs.map((o) => o.id);
    const users = (await client.query(
      `SELECT id FROM users WHERE organization_id = ANY($1::uuid[]) OR (organization_id IS NULL AND split_part(lower(email), '@', 2) = ANY($2))`,
      [orgIds, domains])).rows.map((r: { id: string }) => r.id);
    const ids = (list: string[]) => `ARRAY[${list.map((x) => `'${x.replace(/[^0-9a-f-]/gi, '')}'`).join(',')}]::uuid[]`;
    // The people first: an organization going first would set their rows' organization to none, and two rows of one
    // address (Admin in Acme and Globx) would then collide; so the organizations no longer name their founder.
    if (orgIds.length) await client.query(`UPDATE organizations SET created_by_user_id = NULL WHERE id = ANY($1::uuid[])`, [orgIds]);
    if (users.length) await deleteWithDependents(client, 'public', 'users', `id = ANY(${ids(users)})`);
    if (orgIds.length) await deleteWithDependents(client, 'public', 'organizations', `id = ANY(${ids(orgIds)})`);
    await client.query('COMMIT');
    return orgs.map((o) => o.name);
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/**
 * The demo seed's organizations (fixed ids): Acme, Globx, Social, Acme DE and Social DE (infra/postgres/seeds/seed.sql),
 * the modules' own, Assess (plugin cases) and Vendo (plugin sales).
 */
export const SEED_DEMO_ORGANIZATIONS = [
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '5c5c5c5c-5c5c-5c5c-5c5c-5c5c5c5c5c5c',
  'a55e55a5-0000-4000-8000-000000000000', '5a1e5000-0000-4000-8000-000000000000',
  'acde0000-0000-4000-8000-000000000000', '5cde0000-0000-4000-8000-000000000000',
] as const;

/**
 * Removes the demo seed's organizations from an instance that should not have them (production, seeded once by
 * mistake: their people have the published passwords): the organizations (by their fixed ids), what hangs on them,
 * their people (the rows of those organizations) and the login screen's demo accounts (`login.demo_accounts`).
 * Refuses, changing nothing, when one of those people is an active member of another organization. `dryRun` only
 * says what would go.
 */
export async function dropSeedDemoOrganizations(pool: Pool, dryRun: boolean): Promise<{ organizations: string[]; people: number }> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const orgs = (await client.query(`SELECT id, name FROM organizations WHERE id = ANY($1::uuid[])`, [[...SEED_DEMO_ORGANIZATIONS]])).rows as { id: string; name: string }[];
    const orgIds = orgs.map((o) => o.id);
    const users = (await client.query(`SELECT id FROM users WHERE organization_id = ANY($1::uuid[])`, [orgIds])).rows.map((r: { id: string }) => r.id);
    const elsewhere = (await client.query(`SELECT DISTINCT o.name FROM organization_memberships m JOIN organizations o ON o.id = m.organization_id
      WHERE m.user_id = ANY($1::uuid[]) AND m.status = 'active' AND NOT (m.organization_id = ANY($2::uuid[]))`, [users, orgIds])).rows as { name: string }[];
    if (elsewhere.length) throw new Error(`demo-company: people of the demo organizations are also in ${elsewhere.map((e) => e.name).join(', ')}: nothing dropped`);
    if (!dryRun && orgIds.length) {
      const ids = (list: string[]) => `ARRAY[${list.map((x) => `'${x.replace(/[^0-9a-f-]/gi, '')}'`).join(',')}]::uuid[]`;
      await client.query(`UPDATE organizations SET created_by_user_id = NULL WHERE id = ANY($1::uuid[])`, [orgIds]);
      if (users.length) await deleteWithDependents(client, 'public', 'users', `id = ANY(${ids(users)})`);
      await deleteWithDependents(client, 'public', 'organizations', `id = ANY(${ids(orgIds)})`);
    }
    if (!dryRun) await client.query(`DELETE FROM instance_settings WHERE key = 'login.demo_accounts'`);
    await client.query(dryRun ? 'ROLLBACK' : 'COMMIT');
    return { organizations: orgs.map((o) => o.name), people: users.length };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/**
 * Deletes the rows of a table that match `where` (SQL written here, ids sanitized), and first, wherever a foreign key
 * without ON DELETE refuses, the rows that refer to them (followed as deep as needed).
 */
async function deleteWithDependents(client: { query: (text: string, params?: unknown[]) => Promise<any> }, schema: string, table: string, where: string, depth = 0): Promise<void> {
  if (depth > 12) throw new Error(`demo-company: too deep deleting ${schema}.${table}`);
  for (let attempt = 0; attempt < 60; attempt++) {
    await client.query('SAVEPOINT demo_drop');
    try {
      await client.query(`DELETE FROM "${schema}"."${table}" WHERE ${where}`);
      await client.query('RELEASE SAVEPOINT demo_drop');
      return;
    } catch (e) {
      await client.query('ROLLBACK TO SAVEPOINT demo_drop');
      const err = e as { code?: string; constraint?: string };
      if (err.code !== '23503' || !err.constraint) throw e;
      // The refusing constraint: which table refers, with which columns, to which of ours.
      const [fk] = (await client.query(`
        SELECT cn.nspname AS child_schema, c.relname AS child, pn.nspname AS parent_schema, p.relname AS parent,
          (SELECT array_agg(a.attname::text ORDER BY k.n) FROM unnest(con.conkey) WITH ORDINALITY k(attnum, n) JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.attnum) AS cols,
          (SELECT array_agg(a.attname::text ORDER BY k.n) FROM unnest(con.confkey) WITH ORDINALITY k(attnum, n) JOIN pg_attribute a ON a.attrelid = con.confrelid AND a.attnum = k.attnum) AS refs
        FROM pg_constraint con JOIN pg_class c ON c.oid = con.conrelid JOIN pg_namespace cn ON cn.oid = c.relnamespace
        JOIN pg_class p ON p.oid = con.confrelid JOIN pg_namespace pn ON pn.oid = p.relnamespace
        WHERE con.conname = $1 LIMIT 1`, [err.constraint])).rows as { child_schema: string; child: string; parent_schema: string; parent: string; cols: string[]; refs: string[] }[];
      if (!fk || fk.cols.length !== 1) throw e;
      // The rows of the referring table whose key points at rows that go (of this table, or cascading from it).
      const parentWhere = fk.parent === table && fk.parent_schema === schema ? where : null;
      const childWhere = parentWhere
        ? `"${fk.cols[0]}" IN (SELECT "${fk.refs[0]}" FROM "${schema}"."${table}" WHERE ${where})`
        : `"${fk.cols[0]}" IN (SELECT "${fk.refs[0]}" FROM "${fk.parent_schema}"."${fk.parent}" WHERE ${await cascadeWhere(client, fk.parent_schema, fk.parent, schema, table, where)})`;
      await deleteWithDependents(client, fk.child_schema, fk.child, childWhere, depth + 1);
    }
  }
  throw new Error(`demo-company: could not delete from ${schema}.${table}`);
}

/** The rows of `schema.table` that a delete of `rootTable WHERE where` removes by cascade: those of the organization or its people. */
async function cascadeWhere(client: { query: (text: string, params?: unknown[]) => Promise<any> }, schema: string, table: string, rootSchema: string, rootTable: string, where: string): Promise<string> {
  const cols = (await client.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2`, [schema, table])).rows.map((r: { column_name: string }) => r.column_name);
  const key = rootTable === 'organizations' ? 'organization_id' : 'user_id';
  if (!cols.includes(key)) throw new Error(`demo-company: ${schema}.${table} has no ${key}`);
  return `"${key}" IN (SELECT id FROM "${rootSchema}"."${rootTable}" WHERE ${where})`;
}
