// The demo instance's own companies (docs/dev/DEMO_DATA.md "Demo companies", the API's `DEMO_POOL`): "Demo starten" gets a
// company of one's own (BlueBird9) and signs in as its user Ueli; "Demo fortsetzen" (or the link #/demo/BlueBird9) finds
// it again by its name; the user menu switches between its people and reads its mail (Demo-Postfach).
import type { Session } from './Login';
import { SHOW_DEMO_ACCOUNTS, type DemoPerson } from './demoAccounts';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';
const NAME_KEY = 'worktime.demoName';

let status: Promise<boolean> | null = null;

/** Whether this instance hands out demo companies (asked once). */
export function demoCompaniesEnabled(): Promise<boolean> {
  if (!SHOW_DEMO_ACCOUNTS) return Promise.resolve(false);
  status ??= fetch(`${API}/demo/status`).then((r) => r.json()).then((d) => d?.enabled === true).catch(() => {
    status = null;
    return false;
  });
  return status;
}

async function post(path: string, body?: unknown): Promise<{ ok: true; session: Session; name: string } | { ok: false; error: string }> {
  try {
    const res = await fetch(`${API}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
    const data = await res.json().catch(() => null);
    if (!data?.ok || typeof data.token !== 'string') return { ok: false, error: data?.error ?? `http-${res.status}` };
    rememberDemoName(data.demoName);
    return { ok: true, session: data as Session, name: data.demoName };
  } catch {
    return { ok: false, error: 'cannot-reach-api' };
  }
}

/** A company of one's own: signed in as its Ueli. */
export const startDemo = () => post('demo/start');
/** One's company again, by its name. */
export const resumeDemo = (name: string) => post('demo/resume', { name });

/** The name of the demo company this browser uses (shown to remember and share). */
export function rememberedDemoName(): string | null {
  try {
    return localStorage.getItem(NAME_KEY);
  } catch {
    return null;
  }
}

function rememberDemoName(name: unknown) {
  try {
    if (typeof name === 'string') localStorage.setItem(NAME_KEY, name);
  } catch {
    // Without storage the name is still in the header (the company's name).
  }
}

/** The name a link carries (#/demo/BlueBird9), or null. */
export function demoNameOfHash(hash = window.location.hash): string | null {
  const m = /^#\/demo\/([A-Za-z]+[0-9]|acme)\/?$/i.exec(hash);
  return m ? m[1] : null;
}

/** The link that opens a demo company (to share with a colleague). */
export const demoLink = (name: string) => `${window.location.origin}${window.location.pathname}#/demo/${name}`;

/** The people of the signed-in person's demo company, to switch to; [] when it is not one. */
export async function loadDemoPeopleOf(orgId: string, authHeaders: () => Promise<Record<string, string>>): Promise<{ name: string | null; people: DemoPerson[] }> {
  try {
    const res = await fetch(`${API}/organizations/${orgId}/demo-people`, { headers: await authHeaders() });
    const data = await res.json();
    return { name: typeof data?.name === 'string' ? data.name : null, people: Array.isArray(data?.people) ? data.people : [] };
  } catch {
    return { name: null, people: [] };
  }
}
