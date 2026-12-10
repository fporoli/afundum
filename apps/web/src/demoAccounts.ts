// The seed's demo accounts (global static data `login` / `demo_accounts`, public `GET auth/demo-accounts`): the
// login screen's dropdown and the demo start page's shared organizations; the user menu's switcher lists the people
// of the organization one is in.
// Switching is an ordinary sign-in with that account's published demo password, never a token for another
// account; only instances that show demo accounts (VITE_SHOW_DEMO_ACCOUNTS) offer it.
import type { Session } from './Login';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';
export const SHOW_DEMO_ACCOUNTS = import.meta.env.VITE_SHOW_DEMO_ACCOUNTS !== 'false';

export interface DemoAccount {
  /** The role it shows, e.g. "Manager (Acme)". */
  name: string;
  user: string;
  password: string;
  /** The kind of organization it shows: the demo start page's lists (`club`, `sme`, `assessment`, `crm`, ...). */
  group?: string;
  /** The organization (slug) to open after signing in. */
  org?: string;
}

/** A person of the organization one is in to switch to (from the database: roles and department in force). */
export interface DemoPerson extends DemoAccount {
  roles: string[];
  department: string | null;
  /** The name of the person's manager, if any (shown when hovering, to switch to them faster). */
  manager?: string | null;
  /** The person's profile picture (a URL the browser loads), else null: shown in the switcher. */
  avatarUrl?: string | null;
}

export interface DemoAccounts {
  /** The login screen's list and the start page's shared organizations. */
  accounts: DemoAccount[];
}

const NONE: DemoAccounts = { accounts: [] };
let loading: Promise<DemoAccounts> | null = null;

export function loadDemoAccounts(): Promise<DemoAccounts> {
  if (!SHOW_DEMO_ACCOUNTS) return Promise.resolve(NONE);
  loading ??= fetch(`${API}/auth/demo-accounts`)
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => ({ accounts: Array.isArray(data?.accounts) ? (data.accounts as DemoAccount[]) : [] }))
    .catch(() => {
      loading = null;
      return NONE;
    });
  return loading;
}

/** Signs in with a demo account's password; throws the API's error code. */
export async function signInAsDemo(account: DemoAccount): Promise<Session> {
  const res = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: account.user, password: account.password }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok || typeof data.token !== 'string') throw new Error(data?.error ?? 'request-failed');
  return data as Session;
}

// The plain login page instead of the demo start page, for this tab: what the site's screenshot and video scripts
// set (apps/site/videos), to sign in by typing. Not `worktime.demoAutoLoginOff`, which the auto-login before the start
// page set on every logout and which would still hide it in such a tab.
const START_PAGE_OFF = 'worktime.plainLogin';

export function demoStartPageOff(): boolean {
  try {
    return sessionStorage.getItem(START_PAGE_OFF) === '1';
  } catch {
    return false;
  }
}

const BUILTIN_ROLES = new Set(['owner', 'admin', 'manager', 'member', 'hr', 'developer', 'billing_admin', 'guest']);

/** A demo person's roles as the app names them, e.g. "Manager, HR". */
export function demoRoles(person: DemoPerson, t: (key: string) => string): string {
  return person.roles.map((r) => (BUILTIN_ROLES.has(r) ? t(`roles.builtin.${r}`) : r.charAt(0).toUpperCase() + r.slice(1))).join(', ');
}

// The organization to open once after a demo account's sign-in and the reload that follows (#/demo-as/…/globx).
const ORG_TO_OPEN = 'worktime.demoOpenOrg';

export function rememberOrgToOpen(slug: string | undefined): void {
  try {
    if (slug) sessionStorage.setItem(ORG_TO_OPEN, slug);
  } catch {
    // Without storage the first organization opens.
  }
}

/** The organization to open (read only: a render may run twice), forgotten by `forgetOrgToOpen` once the app is up. */
export function orgToOpen(): string | null {
  try {
    return sessionStorage.getItem(ORG_TO_OPEN);
  } catch {
    return null;
  }
}

export function forgetOrgToOpen(): void {
  try {
    sessionStorage.removeItem(ORG_TO_OPEN);
  } catch {
    // Nothing kept then.
  }
}
