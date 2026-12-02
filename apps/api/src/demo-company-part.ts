/**
 * A module's part in the simulated demo company (demo-company.ts, ApiPlugin.demoCompany): the core simulates the
 * company's life (people, customers, projects, time, absences, flows) and asks each installed plugin what its module
 * adds to it (settings when it is founded, a step when someone starts or leaves, a month's or a day's work, the story
 * of the last weeks). Everything goes through the controllers as the person who does it, so the same checks run as in
 * the app; a plugin never writes the core's tables itself. docs/PLUGINS.md "Demo company".
 */

/** Someone of the demo company's cast (their key is the one in the demo seed and the docs: alice, ulla, fido, ...). */
export interface DemoPerson {
  key: string;
  userId: string;
  /** Department code (e.g. 'research-development', 'sales'). */
  dept: string;
  /** The key of the person they report to. */
  manager: string | null;
  /** First day, ISO date. */
  start: string;
  /** Last day, once HR has recorded it. */
  exit?: string;
}

export interface DemoProject {
  id: string;
  name: string;
  /** The owner's key. */
  owner: string;
  from: string;
  /** The customer's key (fifa, bank, or one a plugin added); none for an internal project. */
  customer?: string;
  /** Subproject ids by name. */
  subprojects: Record<string, string>;
}

/** What someone books a day's project time on. */
export interface DemoBooking {
  project: DemoProject;
  subprojectId: string | null;
  /** The descriptions picked from for a customer project. */
  texts: string[];
}

/** The simulation, as a plugin's part sees it. Dates are ISO days; `current` is the day being simulated. */
export interface DemoCompanyContext {
  readonly orgId: string;
  /** The company's name (e.g. Whale). */
  readonly name: string;
  /** The day the history ends (it runs up to the day before). */
  readonly today: string;
  /** The day being simulated. */
  readonly current: string;
  /** The customer projects and the internal one, as far as they exist. */
  readonly projects: readonly DemoProject[];
  /** The customers by key: their id and their contacts' ids. */
  readonly customers: Readonly<Record<string, { id: string; contacts: string[] }>>;

  /** A request made for that user, for a controller method's `req`. */
  as(userId: string): any;
  /** A controller or provider instance (the plugin's own, by its class). */
  get<T>(cls: new (...args: any[]) => T): T;
  /** Runs a call that may refuse: a refusal or an exception is logged, never fatal; returns the answer (or `{ ok: false }`). */
  call(label: string, fn: () => Promise<any>): Promise<any>;
  log(line: string): void;

  /** Anyone of the cast (throws for an unknown key), hired or not yet. */
  person(key: string): DemoPerson;
  /** Someone of the cast once they have started, else null. */
  hired(key: string): DemoPerson | null;
  /** Everyone who has started so far. */
  people(): DemoPerson[];
  /** Who works on that day. */
  working(date: string): DemoPerson[];
  /** Who does HR's work (Ulla, before her the founder). */
  hr(): string;
  /** Who does HR's work on `p`'s records (never `p` themselves). */
  hrFor(p: DemoPerson): string;

  /** The simulation's random numbers (repeatable for a name): use these, never Math.random. */
  random(): number;
  chance(p: number): boolean;
  pick<T>(list: readonly T[]): T;
  between(lo: number, hi: number): number;
  isWorkday(date: string): boolean;
  /** The first working day from `date` on, then `n` more. */
  workdayFrom(date: string, n?: number): string;
  addDays(date: string, n: number): string;
  /** The same day `n` months later or earlier (the month's last day when it has fewer). */
  shiftMonths(date: string, n: number): string;
  /** The last day of the month of `date`. */
  monthEnd(date: string): string;
  /** Runs `fn` on that day ('org': before the people's days); never on or after today. */
  schedule(date: string, fn: () => Promise<unknown>, kind?: 'org' | 'person'): void;

  /** Whoever a record's open workflow step waits for decides it, step by step (now and then sent back). */
  decide(sourceTable: string, id: string, rejectChance?: number): Promise<'approved' | 'rejected' | 'none'>;
  /** Who a record's open workflow step waits for (the first assignee), or null. */
  approver(sourceTable: string, id: string): Promise<string | null>;
  /** A customer (the core's CustomersController.create body) under a key, by the founder. */
  addCustomer(key: string, body: Record<string, unknown>): Promise<void>;
  /** A project (with a customer: its key, reference, which contact, rate and subprojects). */
  newProject(name: string, ownerKey: string, from: string, customer: { customer: string; reference: string; contact: number; rate: number; subprojects: string[] } | null): Promise<DemoProject | null>;
  /** One of the organization's static data lists (StaticDataController.create), by the founder. */
  staticData(body: { entity: string; enumName: string; values: Record<string, unknown>; translation: Record<string, Record<string, string>> }): Promise<void>;
  /** Sets up an Auslöser from its template (Flow-Designer -> Auslöser -> Vorlagen) as that user. */
  triggerTemplate(event: string, byUserId: string): Promise<void>;
  /** The vault as its users do it (VaultController): a user's key pair, sharing an object's key. */
  vault: {
    createMyKeys(userId: string, record: unknown): Promise<any>;
    grantKey(kind: string, objectId: string, toUserId: string, byUserId: string, wrappedKey: string): Promise<any>;
  };
}

/** What a module adds; every hook is optional and may do nothing. */
export interface DemoCompanyPart {
  /** Permissions the module adds to the company's own roles (by name, e.g. `finance`), when they are created. */
  rolePermissions?: Record<string, string[]>;
  /** After the company is founded (customers, the internal project, the founder): the module's settings. */
  founded?(): Promise<void>;
  /** After someone has started (their assignment, teams and projects are set). */
  hired?(p: DemoPerson): Promise<void>;
  /** After a project was created, with the rate the customer pays (none for internal ones). */
  projectCreated?(project: DemoProject, rate: number | null): Promise<void>;
  /** When a month is planned (on its first day): schedule the module's work; `prev` is the month before, null in the first. */
  month?(first: string, prev: string | null): void;
  /** Where someone books a day's project time, asked after the core's customer projects and before the internal one. */
  booking?(p: DemoPerson): DemoBooking | null;
  /** After someone's working day (its project time booked on `booking`, if any). */
  workDay?(p: DemoPerson, date: string, booking: DemoBooking | null): Promise<void>;
  /** After someone handed in a month (`periodStart`). */
  handedIn?(p: DemoPerson, periodStart: string): Promise<void>;
  /** After HR recorded someone's last day. */
  leaving?(p: DemoPerson): Promise<void>;
  /** The last weeks' story: `at(daysBeforeToday, fn)` runs `fn` on that working day. */
  story?(at: (daysAgo: number, fn: () => Promise<unknown>) => void): void;
}
