import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AppBar,
  Box,
  Chip,
  Collapse,
  Container,
  Drawer,
  IconButton,
  LinearProgress,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  ListSubheader,
  MenuItem,
  Select,
  Tab,
  Tabs,
  Toolbar,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import { Button } from './Button';
import { ApiErrorAlert } from './ApiErrorAlert';
import { apiRequest } from './apiRequest';
import { takeSiteLogin } from './siteLoginHash';
import { takeMcpConnect } from './mcpConnectHash';
const McpConnectDialog = lazy(() => import('./McpConnectDialog'));
import { useI18n, type Locale } from './i18n';
import { useBranding } from './theme';
import { navColor } from './colorful';
import Login, { clearSession, loadSession, saveSession, type Session } from './Login';
import { OPERATOR_ORG_ID } from '@apensum/shared/operator';
import { TwoFactorRequired } from './TwoFactor';
import UserMenu from './UserMenu';
import { SHOW_DEMO_ACCOUNTS, demoStartPageOff, loadDemoAccounts, forgetOrgToOpen, orgToOpen, rememberOrgToOpen, signInAsDemo, type DemoPerson } from './demoAccounts';
import { ScreenSharer, ScreenViewer, type ShareRequest } from './ScreenShare';
import { DesignModeNotice, DesignModeProvider, useDesignAccess } from './designMode';
import NotificationBell from './NotificationBell';
import { useNotifications, type Notification } from './useNotifications';
import { ORG_PLACE_EVENT, formatDurationMinutes, notifyFormatPlace, setFormatPlace, type OrgPlaceDetail } from './localeFormat';
import { PLUGIN_NAV_ADOPTIONS, PLUGIN_NAV_GROUPS, PLUGIN_NOTIFICATION_PAGES, PLUGIN_NOTIFICATION_SECTIONS, PLUGIN_PAGE_MODULES, PLUGIN_PAGES, PLUGIN_WORKFLOW_KINDS } from './plugins';
import { MODULES } from '@apensum/shared/modules';
import { ProductMark } from './ProductMark';
import InstanceInfo from './InstanceInfo';
import { ReadOnlyModuleNotice } from './ReadOnlyModuleNotice';
import { ErrorBoundary } from './ErrorBoundary';
import { VaultIndicator } from './VaultIndicator';
import { lockKeyring } from './vaultKeyring';
import { loadCustomerTerm, termKeyOf, useCustomerTerm } from './customerTerm';
import { kindKeyOf, loadOrgKind, useOrgKind } from './orgKind';
import { CORE_NAV_GROUPS, CORE_PAGES, type AppPage, type CorePageContext } from './corePages';
import { adoptPages, applyNavLayout, buildNavTree, placeForCaller, placeForKind, sectionHashes, type NavTreeGroup } from './navigation';
import { NavMenuContext, type NavMenuValue } from './navMenu';
import { normalizeNavLayout, type NavLayout } from '@apensum/shared/navLayout';
import { resolveRoleFlags, type RoleFlags } from './roleFlags';
import { holdsAny, holdsBeyondOwn, isBasicDataReviewer } from '@apensum/shared/permissions';
import {
  AutoAwesomeIcon,
  ExpandLessIcon,
  ExpandMoreIcon,
  MenuIcon,
  TimerIcon,
  BusinessIcon,
} from './icons';
import type { FlowFocus } from './flowRows';
import { markSessionEnded, SESSION_ENDED_EVENT, watchSession } from './sessionWatch';
import { useLive } from './liveEvents';
import { NAV_HASH_EVENT } from './navHash';
import type { NavLink } from './plugin';
import { demoNameOfHash, demoStartPage, loadDemoPeopleOf, loadDemoStatus, resumeDemo, type DemoStatus } from './demoCompanies';
import { demoAsOfHash } from './demoLinks';
import { setInSharedDemo } from './demoReset';
import DemoStart, { DemoWelcome } from './DemoStart';
import { CopyNotice } from './CopyNotice';
import { TestModeNotice } from './TestMailbox';

const Assistant = lazy(() => import('./Assistant'));

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';
const DRAWER_WIDTH = 240;

/** Every page: the core's (corePages.tsx), then the plugins' (plugins.ts). */
const PAGES: readonly AppPage[] = [...CORE_PAGES, ...PLUGIN_PAGES];
const NAV_GROUP_DEFS = [...CORE_NAV_GROUPS, ...PLUGIN_NAV_GROUPS];
const DEFAULT_NAV_TREE = buildNavTree(NAV_GROUP_DEFS, PAGES);
const navTrees = new WeakMap<Set<string>, Map<string, ReturnType<typeof buildNavTree<AppPage>>>>();
/**
 * The navbar's tree for the caller's permissions and the organization's modules, which load together (built once per
 * set; the default until they have loaded): a module's group takes in the core's pages it adopts (PluginNavGroup.adopts).
 */
function navTreeFor(permissions: Set<string> | null, modules: Set<string> | null, kind: string) {
  if (!permissions) return DEFAULT_NAV_TREE;
  let trees = navTrees.get(permissions);
  if (!trees) navTrees.set(permissions, (trees = new Map()));
  let tree = trees.get(kind);
  if (!tree) {
    const ownOnly = (p: AppPage) => !!p.object && holdsAny(permissions, p.object) && !holdsBeyondOwn(permissions, p.object, 'see');
    // A club's places first (PageNav.club), then the caller's own (ownOnly).
    tree = buildNavTree(NAV_GROUP_DEFS, placeForCaller(placeForKind(adoptPages(PAGES, PLUGIN_NAV_ADOPTIONS, modules), kind), ownOnly));
    trees.set(kind, tree);
  }
  return tree;
}
/** The module a page belongs to: its plugin's, else the core module that holds its object; none: always there. */
const CORE_OBJECT_MODULES = new Map(MODULES.flatMap((m) => m.objects.map((o) => [o, m.id] as const)));
function moduleOfPage(section: string): string | undefined {
  const page = PAGES.find((p) => p.section === section);
  return PLUGIN_PAGE_MODULES[section] ?? (page?.object ? CORE_OBJECT_MODULES.get(page.object) : undefined);
}
const { toHash: SECTION_TO_HASH, toSection: HASH_TO_SECTION } = sectionHashes(PAGES);

/** A page's section id (core or plugin). */
type Section = string;

function pageOf(section: Section): AppPage | undefined {
  return PAGES.find((p) => p.section === section);
}

function sectionFromHash(): Section {
  if (typeof window === 'undefined') return 'home';
  const clean = window.location.hash.split('?')[0];
  return HASH_TO_SECTION[clean] ?? 'home';
}

const ASSISTANT_PANEL_WIDTH = 380;

/**
 * Whether the caller may open a page. Uses their permissions in the current organization
 * (GET organizations/:orgId/me/permissions) on the page's object; until those have loaded, or when the
 * API is offline, falls back to the page's role check.
 */
function isSectionAllowed(sec: Section, flags: RoleFlags, permissions: Set<string> | null): boolean {
  const page = pageOf(sec);
  if (!page) return false;
  // A page without an object of its own may still need one of others (alsoNeeds), e.g. the booking export.
  if (!page.object && !page.alsoNeeds) return true;
  if (permissions) {
    const also = typeof page.alsoNeeds === 'function' ? page.alsoNeeds() : page.alsoNeeds ? [page.alsoNeeds] : null;
    return (!page.object || holdsAny(permissions, page.object)) && (!also || also.some((o) => holdsAny(permissions, o)));
  }
  return page.allowedByRole ? page.allowedByRole(flags) : true;
}

export default function App() {
  const { t, locale, setLocale } = useI18n();
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [appBarNode, setAppBarNode] = useState<HTMLElement | null>(null);
  const [appBarHeight, setAppBarHeight] = useState(64);
  const [expandedNav, setExpandedNav] = useState<Record<string, boolean>>({});
  // The menu on top: the area last shown, kept while a page in none of them is open (the settings, a notification).
  const lastNavGroup = useRef<string | null>(null);

  useEffect(() => {
    if (!appBarNode) return;
    const observer = new ResizeObserver((entries) => {
      const height = entries[0]?.contentRect.height;
      if (height) setAppBarHeight(height);
    });
    observer.observe(appBarNode);
    return () => observer.disconnect();
  }, [appBarNode]);

  const [session, setSession] = useState<Session | null>(() => loadSession());
  // A link into Super Admin (the support push, `#/super-admin/support?id=`) opens in the Admin organization.
  const [currentOrgId, setCurrentOrgId] = useState<string | null>(() => {
    const operator = window.location.hash.startsWith('#/super-admin/') && session?.memberships.some((m) => m.organizationId === OPERATOR_ORG_ID);
    if (operator) return OPERATOR_ORG_ID;
    // A shared demo account's organization (#/demo-as/…/globx), once after its sign-in.
    const slug = orgToOpen();
    return (session?.memberships.find((m) => m.slug === slug) ?? session?.memberships[0])?.organizationId ?? null;
  });
  const [section, setSectionState] = useState<Section>(() => sectionFromHash());
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [shareRequest, setShareRequest] = useState<ShareRequest | null>(null);
  const [watchedShare, setWatchedShare] = useState<{ orgId: string; id: string; title: string } | null>(null);
  const [assistantPinned, setAssistantPinned] = useState(false);
  const [assistantEverOpened, setAssistantEverOpened] = useState(false);
  useEffect(() => { if (assistantOpen) setAssistantEverOpened(true); }, [assistantOpen]);

  const [projectsVersion, setProjectsVersion] = useState(0);
  const [workTimeVersion, setWorkTimeVersion] = useState(0);
  const [activeCheckIn, setActiveCheckIn] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  // Navbar counts per section (PageNav.badge).
  const [badges, setBadges] = useState<Record<string, number>>({});
  // Entries' own sub-entries (PageNav.links, e.g. each list) and the address they are marked by.
  const [navLinks, setNavLinks] = useState<Record<string, NavLink[]>>({});
  const [currentHash, setCurrentHash] = useState(() => (typeof window === 'undefined' ? '' : window.location.hash));
  // A request to open on the Requests page (from a notification).
  const [flowFocus, setFlowFocus] = useState<FlowFocus | null>(null);
  // Bumped when an organization's modules change, so the permissions (and navbar) reload.
  const [permissionsVersion, setPermissionsVersion] = useState(0);

  const orgId = currentOrgId;
  const flags = useMemo(() => resolveRoleFlags(session, orgId), [session, orgId]);
  // The organization's country and time zone: numbers and dates as it writes them, its days (localeFormat.ts). Set
  // while rendering, so its pages format right at once; who subscribed (the date pickers) hears it after.
  const currentMembership = session?.memberships.find((m) => m.organizationId === orgId);
  setFormatPlace(currentMembership?.country, currentMembership?.timeZone, false);
  useEffect(() => notifyFormatPlace(), [currentMembership?.country, currentMembership?.timeZone]);
  // Organization settings changed its country or time zone: the session's membership follows (and is kept).
  useEffect(() => {
    const changed = (e: Event) => {
      const d = (e as CustomEvent<OrgPlaceDetail>).detail;
      setSession((s) => {
        if (!s) return s;
        const next = { ...s, memberships: s.memberships.map((m) => (m.organizationId === d.orgId ? { ...m, country: d.country, timeZone: d.timeZone } : m)) };
        saveSession(next);
        return next;
      });
    };
    window.addEventListener(ORG_PLACE_EVENT, changed);
    return () => window.removeEventListener(ORG_PLACE_EVENT, changed);
  }, []);
  // A person belongs to an organization through a row of their own (docs/dev/ACCESS.md "Logins"): in another
  // organization than the session's row's, the session of that row comes first (auth/switch), and nothing of the
  // organization loads before it is there. Refused, the session's own organization stays.
  const switching = !!session && !!currentMembership?.userId && currentMembership.userId !== session.userId;
  useEffect(() => {
    if (!switching || !session?.token || !currentOrgId) return;
    let cancelled = false;
    void (async () => {
      const answer = await fetch(`${API}/auth/switch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.token}` },
        body: JSON.stringify({ organizationId: currentOrgId }),
      }).then((r) => r.json()).catch(() => null) as (Session & { ok?: boolean }) | null;
      if (cancelled) return;
      if (!answer?.ok || !answer.token) {
        setCurrentOrgId(session.memberships.find((m) => m.userId === session.userId)?.organizationId ?? null);
        return;
      }
      // The vault's keys are the row's: the other row unlocks its own.
      lockKeyring();
      const { ok: _ok, ...next } = answer;
      const switched: Session = { ...next, sso: session.sso, locale: session.locale };
      saveSession(switched);
      setSession(switched);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [switching, currentOrgId, session?.token]);
  // Several organizations after a login: the person picks one (Login's `onLoggedIn`).
  const [choosingOrg, setChoosingOrg] = useState(false);
  // The caller's permission ids in the current org; null until loaded (or offline). Re-fetched per org.
  const [loadedPermissions, setPermissions] = useState<{ orgId: string; ids: Set<string>; modules: Set<string> | null } | null>(null);
  const permissions = loadedPermissions && loadedPermissions.orgId === orgId ? loadedPermissions.ids : null;
  // The organization's modules that are on (with the permissions; null until loaded, or from an older API).
  const modules = loadedPermissions && loadedPermissions.orgId === orgId ? loadedPermissions.modules : null;
  const allowed = useCallback((sec: Section) => isSectionAllowed(sec, flags, permissions), [flags, permissions]);
  // Until the permissions arrived (or failed), a page the role fallback denies is not sent home yet: a link to a page
  // only permissions open (Super Admin) would otherwise land on home.
  const [permissionsSettledFor, setPermissionsSettledFor] = useState<string | null>(null);
  const permissionsPending = !!session && !!orgId && permissionsSettledFor !== orgId;
  // Edits (and reviews change requests for) other people's personal details: HR/admin by default.
  const isReviewer = permissions ? isBasicDataReviewer(permissions) : flags.isAdmin || flags.isHr;

  // `query` (e.g. `user=<id>`) goes after the page's hash: the page opens that person.
  const navigate = useCallback((next: Section, query?: string) => {
    setSectionState(next);
    const targetHash = query ? `${SECTION_TO_HASH[next]}?${query}` : SECTION_TO_HASH[next];
    if (typeof window !== 'undefined' && window.location.hash !== targetHash) {
      window.history.pushState(null, '', targetHash);
    }
    setCurrentHash(targetHash);
  }, []);

  useEffect(() => {
    const onHash = () => setCurrentHash(window.location.hash);
    window.addEventListener('hashchange', onHash);
    window.addEventListener('popstate', onHash);
    window.addEventListener(NAV_HASH_EVENT, onHash);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('popstate', onHash);
      window.removeEventListener(NAV_HASH_EVENT, onHash);
    };
  }, []);

  // A link to one request (`#/flows?id=...`, e.g. from a forwarded e-mail) opens it.
  useEffect(() => {
    const focusFromHash = () => {
      const [path, query] = window.location.hash.split('?');
      const id = path === '#/requests' || path === '#/flows' ? new URLSearchParams(query ?? '').get('id') : null;
      if (id) setFlowFocus({ source: 'flow', id, at: Date.now() });
    };
    focusFromHash();
    window.addEventListener('hashchange', focusFromHash);
    return () => window.removeEventListener('hashchange', focusFromHash);
  }, []);

  useEffect(() => {
    const onHash = () => {
      const parsed = sectionFromHash();
      setSectionState(allowed(parsed) || permissionsPending ? parsed : 'home');
    };
    window.addEventListener('hashchange', onHash);
    window.addEventListener('popstate', onHash);
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('popstate', onHash);
    };
  }, [allowed, permissionsPending]);

  useEffect(() => {
    if (!allowed(section) && !permissionsPending) {
      navigate('home');
    }
  }, [section, allowed, navigate, permissionsPending]);

  // The API ended the session (expired, password changed, account deactivated): sign out, the login page says why.
  useEffect(() => {
    watchSession(API);
    const ended = () => {
      if (!loadSession()) return;
      markSessionEnded();
      clearSession();
      setSession(null);
    };
    window.addEventListener(SESSION_ENDED_EVENT, ended);
    return () => window.removeEventListener(SESSION_ENDED_EVENT, ended);
  }, []);

  const authHeaders = useCallback(async (): Promise<Record<string, string>> => {
    if (!session) return {};
    const token = session.token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  }, [session]);

  // An AI client sent someone here to connect it (#/mcp-connect/<id>, kept by main.tsx): once signed in, they choose.
  const [mcpConnect, setMcpConnect] = useState<string | null>(null);
  useEffect(() => {
    if (!session) return;
    let store: Storage | null = null;
    try { store = window.sessionStorage; } catch { /* private browsing */ }
    const pending = store ? takeMcpConnect(store) : null;
    if (pending) setMcpConnect(pending);
  }, [session?.userId]);

  // A website only for members sent someone here (#/site-login/<name>, kept by main.tsx): once signed in, back to it
  // with a ticket; who is not a member of its organization is told so.
  const [siteLoginError, setSiteLoginError] = useState<string | null>(null);
  useEffect(() => {
    if (!session) return;
    let store: Storage | null = null;
    try { store = window.sessionStorage; } catch { /* private browsing */ }
    const pending = store ? takeSiteLogin(store) : null;
    if (!pending) return;
    void (async () => {
      const r = await apiRequest<{ ok: true; url: string }>(`${API}/website-login`, { method: 'POST', headers: await authHeaders(), body: { site: pending.site, to: pending.to } });
      if (r.ok && r.data.url) window.location.replace(r.data.url);
      else setSiteLoginError(r.ok ? 'website-not-member' : r.error);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.userId]);

  useEffect(() => {
    setPermissions(null);
    if (!session || !orgId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API}/organizations/${orgId}/me/permissions`, { headers: await authHeaders() });
        const data = await res.json();
        if (!cancelled && data?.ok && !data.offline && Array.isArray(data.permissions)) {
          setPermissions({ orgId, ids: new Set<string>(data.permissions), modules: Array.isArray(data.modules) ? new Set<string>(data.modules) : null });
        }
      } catch { /* offline: keep the role-based fallback */ }
      if (!cancelled) setPermissionsSettledFor(orgId);
    })();
    return () => {
      cancelled = true;
    };
    // authHeaders changes with the session object; only a new person or organization refetches permissions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.userId, orgId, permissionsVersion]);

  // The organization's look and feel (theme colors, app bar logo); the default theme when signed out.
  const { branding, setBranding } = useBranding();
  const colorful = branding.colorful === true;
  // The organization's own menu (Organization settings -> Menü; null: the default one).
  const [navLayout, setNavLayout] = useState<NavLayout | null>(null);
  useEffect(() => {
    setNavLayout(null);
    if (!session || !orgId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API}/organizations/${orgId}/nav-layout`, { headers: await authHeaders() });
        const data = (await res.json()) as { layout?: unknown };
        if (!cancelled) setNavLayout(normalizeNavLayout(data.layout));
      } catch {
        // The default menu.
      }
    })();
    return () => { cancelled = true; };
  }, [session?.userId, orgId]); // eslint-disable-line react-hooks/exhaustive-deps
  // What the organization calls its customers (Kunde, Auftraggeber, Mandant): the navbar and texts name them so.
  const customerTerm = useCustomerTerm();
  useEffect(() => {
    if (session && orgId) void loadCustomerTerm(orgId, authHeaders);
  }, [session?.userId, orgId]); // eslint-disable-line react-hooks/exhaustive-deps
  // What kind of organization it is (a club calls its people members): the navbar names them so.
  const orgKind = useOrgKind();
  useEffect(() => {
    if (session && orgId) void loadOrgKind(orgId, authHeaders);
  }, [session?.userId, orgId, permissionsVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setBranding({});
    if (!session || !orgId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API}/organizations/${orgId}/branding`, { headers: await authHeaders() });
        const data = await res.json();
        if (!cancelled && data?.ok && data.branding) setBranding(data.branding);
      } catch { /* offline: default look */ }
    })();
    return () => {
      cancelled = true;
    };
    // Same as permissions: a token refresh must not refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.userId, orgId]);

  const designAccess = useDesignAccess(orgId, authHeaders);
  const { items: notifications, unreadCount, live: liveNotification, clearLive, markRead, markAllRead } = useNotifications(session, authHeaders);

  const refreshBadges = useCallback(async () => {
    if (!session || !orgId) {
      setBadges({});
      setNavLinks({});
      return;
    }
    const ctx = { orgId, authHeaders, permissions, roles: flags };
    const [counted, linked] = await Promise.all([
      Promise.all(PAGES.filter((p) => p.nav?.badge && allowed(p.section)).map(async (p) => {
        try {
          return [p.section, await p.nav!.badge!(ctx)] as const;
        } catch {
          return [p.section, 0] as const; // offline
        }
      })),
      Promise.all(PAGES.filter((p) => p.nav?.links && allowed(p.section)).map(async (p) => {
        try {
          return [p.section, await p.nav!.links!(ctx)] as const;
        } catch {
          return [p.section, [] as NavLink[]] as const; // offline
        }
      })),
    ]);
    setBadges(Object.fromEntries(counted));
    setNavLinks(Object.fromEntries(linked));
  }, [session, orgId, flags, permissions, authHeaders, allowed]);

  const refreshWorkStatus = useCallback(async () => {
    if (!session) {
      setActiveCheckIn(null);
      return;
    }
    try {
      const res = await fetch(`${API}/work-time/status`, { headers: await authHeaders() });
      const data = await res.json();
      setActiveCheckIn(data && data.check_in && !data.check_out ? data.check_in : null);
    } catch { /* offline fallback */ }
  }, [session, authHeaders]);

  // The navbar's counts load again on a new notification, on a page change, and whenever a record that concerns the
  // person changed (the API's live pushes, as the lists use them: e.g. a payment run just paid, a step decided).
  useEffect(() => {
    void refreshBadges();
  }, [refreshBadges, liveNotification, section]);
  useLive(() => void refreshBadges(), session ? true : null);

  useEffect(() => {
    void refreshWorkStatus();
  }, [refreshWorkStatus, workTimeVersion, orgId]);

  useEffect(() => {
    if (!activeCheckIn) return;
    const timer = setInterval(() => setNowMs(Date.now()), 15000);
    return () => clearInterval(timer);
  }, [activeCheckIn]);

  // Ctrl+/ or Cmd+/ opens or closes the assistant (the header's sparkle button does the same).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === '/') {
        e.preventDefault();
        setAssistantOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!session || (session.locale && session.settings)) return;
    (async () => {
      try {
        const res = await fetch(`${API}/users/me`, { headers: await authHeaders() });
        const data = await res.json();
        if (data.ok) {
          setSession((prev) => {
            if (!prev) return prev;
            const updated = { ...prev, locale: data.locale ?? prev.locale, settings: data.settings ?? prev.settings ?? {} };
            saveSession(updated);
            return updated;
          });
        }
      } catch { /* offline demo */ }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.userId]);

  useEffect(() => {
    if (session?.locale && session.locale !== locale) setLocale(session.locale as Locale);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.locale]);

  function navigateToNotification(n: Notification) {
    // A step to do: the Flows page on "To do", with that flow open (a free flow or one of an own type by its row,
    // anything else, an absence or an expense report, by its workflow).
    if (n.type === 'workflow.assigned') {
      // A plugin's kind done on its own page (PluginWorkflowKind.page, e.g. a payment run) opens there.
      const ownPage = PLUGIN_WORKFLOW_KINDS.find((k) => k.page?.sourceTable === n.source_table && !k.page.ownOnly)?.page;
      if (ownPage && n.source_table_uuid) {
        window.location.hash = ownPage.hash(n.source_table_uuid);
        return;
      }
      if (n.source_table === 'flows') setFlowFocus({ source: 'flow', id: n.source_table_uuid, tab: 'todo', at: Date.now() });
      else if (n.workflow_id) setFlowFocus({ source: 'workflow', id: n.workflow_id, tab: 'todo', at: Date.now() });
      navigate('flows');
      return;
    }
    if (n.source_table === 'personnel_documents' || n.source_table === 'report_runs') {
      navigate('documents');
      return;
    }
    if (n.source_table === 'screen_shares') {
      setWatchedShare({ orgId: n.organization_id, id: n.source_table_uuid, title: n.title });
      return;
    }
    if (n.source_table === 'screen_share_asks') {
      setShareRequest({ orgId: n.organization_id, viewerId: n.source_table_uuid });
      return;
    }
    if (n.source_table === 'list_entries') {
      const listId = typeof n.data?.listId === 'string' ? n.data.listId : '';
      window.location.hash = `#/lists?list=${listId}&entry=${n.source_table_uuid}`;
      return;
    }
    if (n.source_table === 'news_posts') {
      window.location.hash = `#/news?id=${n.source_table_uuid}`;
      return;
    }
    if (n.source_table === 'flows') {
      setFlowFocus({ source: 'flow', id: n.source_table_uuid, at: Date.now() });
      navigate('flows');
      return;
    }
    // A record with a page of its own (a plugin's kind, e.g. a payment run): that page with the record, whatever
    // the notification says (approved, sent back, done).
    const recordPage = PLUGIN_WORKFLOW_KINDS.find((k) => k.page?.sourceTable === n.source_table)?.page;
    if (recordPage && n.source_table_uuid) {
      window.location.hash = recordPage.hash(n.source_table_uuid);
      return;
    }
    // A plugin's record with a page that opens it by id (e.g. a performance review).
    const pluginPage = PLUGIN_NOTIFICATION_PAGES[n.source_table];
    if (pluginPage && n.source_table_uuid) {
      window.location.hash = pluginPage(n.source_table_uuid);
      return;
    }
    const pluginSection = PLUGIN_NOTIFICATION_SECTIONS[n.source_table];
    if (pluginSection) navigate(pluginSection);
    // A month whose recorded times need a look (rulebook-months.service.ts): the working-time law report with the person.
    else if (n.source_table === 'rulebook_circumstances') {
      if (n.organization_id !== currentOrgId && session?.memberships.some((m) => m.organizationId === n.organization_id)) setCurrentOrgId(n.organization_id);
      navigate('reports', `rulebook=${String(n.data?.rulebook ?? '')}&month=${String(n.data?.month ?? '')}&person=${n.source_table_uuid}`);
    }
    else if (n.source_table === 'timesheet_periods') navigate('timesheet');
    else if (n.source_table === 'absences') navigate('absences');
    // One's own year closed or reopened (balances.controller.ts) opens Work time, which shows one's balances.
    else if (n.source_table === 'balance_years') navigate('workTime');
    // A colleague's residence permit ending (HR): their personal data on the Employees page; one's own: My Data.
    else if (n.type === 'basicdata.permit' && n.source_table_uuid !== session?.userId) window.location.hash = `#/users?basicdata=${n.source_table_uuid}`;
    else if (n.source_table === 'basicdata' || n.source_table === 'users') navigate('myData');
    // A message through the website's contact form (public-site.controller.ts): the website, whose contact address got it.
    else if (n.source_table === 'websites') navigate('website');
    // Support (support.service.ts): an operator gets the conversation on Super Admin -> Support, the person who
    // asked the assistant gets the assistant, which shows the answer.
    else if (n.source_table === 'support_conversations') {
      if (n.organization_id !== currentOrgId && session?.memberships.some((m) => m.organizationId === n.organization_id)) setCurrentOrgId(n.organization_id);
      if (n.type === 'operator.support') navigate('superAdminSupport', `id=${n.source_table_uuid}`);
      else setAssistantOpen(true);
    }
    // A license ending soon (license-reminders.service.ts): Organization settings, where it is renewed.
    else if (n.source_table === 'organization_licenses') {
      if (n.organization_id !== currentOrgId && session?.memberships.some((m) => m.organizationId === n.organization_id)) setCurrentOrgId(n.organization_id);
      navigate('orgSettings');
    }
    // Operators: a new registration (registration-notice.ts) opens the organizations under Super Admin.
    else if (n.source_table === 'organizations') navigate('superAdminLicenses');
    // Operators: a finding of the inside monitor (monitor.service.ts) opens the instance overview.
    else if (n.source_table === 'operator_monitor') navigate('superAdminInstance');
    // Anything else that came from a flow: the Flows page with it open, rather than nothing.
    else if (n.workflow_id) {
      setFlowFocus({ source: 'workflow', id: n.workflow_id, at: Date.now() });
      navigate('flows');
    }
  }

  function switchOrg(newOrgId: string) {
    setCurrentOrgId(newOrgId);
    const nextFlags = resolveRoleFlags(session, newOrgId);
    // The new org's permissions load afterwards (and re-check the page); until then, use its roles.
    if (!isSectionAllowed(section, nextFlags, null)) navigate('home');
    if (isMobile) setMobileNavOpen(false);
  }

  function closeAssistant() {
    setAssistantOpen(false);
    setAssistantPinned(false);
  }



  useEffect(() => forgetOrgToOpen(), []);
  const [demoPeople, setDemoPeople] = useState<DemoPerson[]>([]);
  // The demo start page (DemoStart.tsx) for a visitor without a session, where the instance has demo organizations
  // (its own or another's, production's: the demo's); a demo company's name for the user menu; the welcome after
  // "Demo starten".
  const [demoStatus, setDemoStatus] = useState<DemoStatus | null>(null);
  const [demoName, setDemoName] = useState<string | null>(null);
  const [demoWelcome, setDemoWelcome] = useState<string | null>(null);
  useEffect(() => {
    void loadDemoStatus().then(setDemoStatus);
  }, []);
  // The people of the organization one is in to switch to (a demo company's, a shared demo organization's), oneself first.
  useEffect(() => {
    if (!session || !SHOW_DEMO_ACCOUNTS || !currentOrgId) return;
    let cancelled = false;
    void (async () => {
      const d = await loadDemoPeopleOf(currentOrgId, authHeaders);
      const me = session.email?.toLowerCase();
      if (cancelled) return;
      setDemoPeople([...d.people.filter((p) => p.user.toLowerCase() === me), ...d.people.filter((p) => p.user.toLowerCase() !== me)]);
      setDemoName(d.name);
      setInSharedDemo(d.shared);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.userId, currentOrgId]);
  // A link from another instance's start page (#/demo-as/admin@acme.com/globx): signed in as that listed demo account,
  // in that organization, afresh (whoever was signed in before).
  useEffect(() => {
    const as = demoAsOfHash(window.location.hash);
    if (!as) return;
    void loadDemoAccounts().then(async ({ accounts }) => {
      const account = accounts.find((a) => a.user.toLowerCase() === as.user && (a.org ?? null) === (as.org ?? null))
        ?? accounts.find((a) => a.user.toLowerCase() === as.user);
      if (!account) {
        window.location.hash = '';
        return;
      }
      try {
        saveSession(await signInAsDemo(account));
        rememberOrgToOpen(account.org);
      } catch {
        // The start page then.
      }
      window.location.hash = '';
      window.location.reload();
    });
  }, []);
  // A link to a demo company (#/demo/BlueBird9) while signed in: that company, afresh.
  useEffect(() => {
    const name = demoNameOfHash();
    if (!session || !name) return;
    void resumeDemo(name).then((r) => {
      if (!r.ok) return;
      saveSession(r.session);
      window.location.hash = '';
      window.location.reload();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Signs in as another demo account and starts the app afresh, so nothing of the previous person stays in memory. */
  async function switchDemoUser(account: DemoPerson): Promise<string | null> {
    try {
      const s = await signInAsDemo(account);
      saveSession(s);
      window.location.hash = '';
      window.location.reload();
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : 'error';
    }
  }

  async function logout() {
    // The vault's unlocked keys are forgotten with the session.
    lockKeyring();
    setInSharedDemo(false);
    clearSession();
    setSession(null);
  }

  // The navbar shows the page's entry: opened by a link, a bookmark or a notification, a page low in a long navbar
  // would be highlighted out of sight. Only when it is out of view ('nearest'), after an opening group has unfolded.
  const navRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const selected = navRef.current?.querySelector('.Mui-selected');
      if (selected instanceof HTMLElement) selected.scrollIntoView({ block: 'nearest' });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [section, currentHash, permissionsVersion, mobileNavOpen]);

  if (session?.twoFactorSetupRequired) {
    return (
      <TwoFactorRequired
        session={session}
        onDone={(s) => {
          setSession(s);
          saveSession(s);
        }}
        onSignOut={logout}
      />
    );
  }

  // Until the instance has said what it offers (a moment), nothing rather than the wrong page.
  if (!session && !demoStatus) return null;

  function loggedIn(s: Session) {
    setSession(s);
    saveSession(s);
    const firstOrg = s.memberships[0]?.organizationId ?? null;
    setCurrentOrgId(firstOrg);
    setChoosingOrg(s.memberships.length > 1);
    navigate('home');
  }

  if (!session && demoStatus && demoStartPage(demoStatus) && !demoStartPageOff()) {
    return (
      <DemoStart
        status={demoStatus}
        login={<Login embedded onLoggedIn={loggedIn} />}
        onSignedIn={(s, name, fresh, org) => {
          saveSession(s);
          setSession(s);
          // A shared demo organization: the one the account names (another of its address's organizations is switched to).
          setCurrentOrgId((s.memberships.find((m) => m.slug === org) ?? s.memberships[0])?.organizationId ?? null);
          if (fresh && name) setDemoWelcome(name);
          window.location.hash = '';
          navigate('home');
        }}
      />
    );
  }
  if (!session) return <Login onLoggedIn={loggedIn} />;

  if (choosingOrg && session.memberships.length > 1) {
    return (
      <Container maxWidth="xs" sx={{ mt: 10 }}>
        <Typography variant="h6" sx={{ mb: 2 }}>{t('login.chooseOrganization')}</Typography>
        <List>
          {session.memberships.map((m) => (
            <ListItemButton
              key={m.organizationId}
              onClick={() => {
                setCurrentOrgId(m.organizationId);
                setChoosingOrg(false);
              }}
            >
              <ListItemText primary={m.name} secondary={m.slug} />
            </ListItemButton>
          ))}
        </List>
      </Container>
    );
  }

  if (switching) return <LinearProgress />;

  interface NavSubItem {
    id: string;
    section: Section;
    label: string;
    icon?: ReactNode;
    visible: boolean;
    badge?: number;
    /** A link of the entry's own (PageNav.links): opens this address, marked while it is shown. */
    hash?: string;
  }

  interface NavItem extends NavSubItem {
    children?: NavSubItem[];
  }

  const toNavItem = (p: AppPage): NavSubItem => ({
    id: p.section,
    section: p.section,
    label: t(kindKeyOf(termKeyOf(p.nav!.label, customerTerm), orgKind)),
    icon: p.nav!.icon,
    // Flows with the module off (a club): the page stays only while something waits there (an approval).
    visible: allowed(p.section) && !(p.section === 'flows' && permissions && !holdsAny(permissions, 'nav.flows') && !badges.flows),
    badge: badges[p.section],
  });
  // The navbar for this caller: a page they hold only for themselves may sit elsewhere (PageNav.ownOnly).
  const NAV_TREE = navTreeFor(permissions, modules, orgKind);
  // With `own`, the organization's own names and the entries it leaves out (with the pages under them) apply.
  const navGroupsOf = (tree: NavTreeGroup<AppPage>[], own?: NavLayout | null): Array<{ id: string; header: string; items: NavItem[] }> => tree.map((g) => ({
    id: g.id,
    header: g.title ?? (g.header ? t(g.header) : ''),
    items: g.items.map(({ page, children }): NavItem => {
      const shown = toNavItem(page);
      const item = own?.hidden?.includes(page.section) ? { ...shown, visible: false } : shown;
      if (own?.labels?.[page.section]) item.label = own.labels[page.section];
      const subItems = [
        ...children.map(toNavItem),
        ...(navLinks[page.section] ?? []).map((l): NavSubItem => ({
          id: `${page.section}:${l.id}`, section: item.section, label: l.label, icon: l.icon, visible: item.visible, hash: l.hash,
        })),
      ];
      if (item !== shown) subItems.forEach((c) => { c.visible = false; });
      return {
        ...item,
        visible: item.visible || (!!page.nav!.showForChildren && subItems.some((c) => c.visible)),
        children: subItems.length > 0 ? subItems : undefined,
      };
    }),
  }));
  // Laid out by the organization's own menu, if it has one.
  const NAV_GROUPS = navGroupsOf(applyNavLayout(NAV_TREE, navLayout), navLayout);
  // The editor of the organization's menu shows every page of the modules that are on, those the caller may not open
  // marked (`disabled`): whoever arranges the menu arranges it for everyone.
  const moduleOn = (section: string) => { const m = moduleOfPage(section); return !m || !modules || modules.has(m); };
  const navMenu: NavMenuValue = {
    defaults: navGroupsOf(NAV_TREE)
      .map((g) => ({ id: g.id, header: g.header, items: g.items.filter((n) => n.visible || moduleOn(n.section))
        .map((n) => ({ section: n.section, label: n.label, icon: n.icon, ...(n.visible ? {} : { disabled: true }) })) }))
      .filter((g) => g.items.length > 0),
    layout: navLayout,
    setLayout: setNavLayout,
  };

  // The menu on top (Look and feel, branding.menu; never on a phone): the areas (the groups) in a row under the app
  // bar, on the left only the pages of the chosen one: the area of the page shown, else the one shown last.
  const topMenu = branding.menu === 'top' && !isMobile;
  const shownGroups = NAV_GROUPS
    .map((g) => ({ ...g, items: g.items.filter((n) => n.visible) }))
    .filter((g) => g.items.length > 0);
  const groupHere = shownGroups.find((g) => g.items.some((n) => n.section === section
    || n.children?.some((c) => c.visible && (c.hash ? c.hash === currentHash : c.section === section))))?.id;
  if (groupHere) lastNavGroup.current = groupHere;
  const activeGroup = shownGroups.find((g) => g.id === (groupHere ?? lastNavGroup.current)) ?? shownGroups[0];
  /** An area's first page the caller may open (an entry they see only for its pages: its first of those). */
  const openGroup = (g: (typeof shownGroups)[number]) => {
    lastNavGroup.current = g.id;
    for (const n of g.items) {
      if (allowed(n.section)) return navigate(n.section);
      const child = n.children?.find((c) => c.visible);
      if (child) return child.hash ? void (window.location.hash = child.hash) : navigate(child.section);
    }
  };
  const groupBadge = (g: (typeof shownGroups)[number]) =>
    g.items.reduce((sum, n) => sum + (n.badge ?? 0) + (n.children ?? []).reduce((s, c) => s + (c.visible ? c.badge ?? 0 : 0), 0), 0);

  const pageContext: CorePageContext | null = orgId
    ? {
        orgId,
        userId: session.userId,
        authHeaders,
        permissions,
        roles: flags,
        navigate,
        session,
        isReviewer,
        onBadgesChanged: () => void refreshBadges(),
        onWorkTimeChanged: () => setWorkTimeVersion((v) => v + 1),
        projectsVersion,
        onProjectsChanged: () => setProjectsVersion((v) => v + 1),
        flowFocus,
        liveNotification,
        onModulesChanged: () => setPermissionsVersion((v) => v + 1),
        modules,
        onUserSettingsChanged: (nextSettings) => {
          setSession((prev) => {
            if (!prev) return prev;
            const updated = { ...prev, settings: nextSettings };
            saveSession(updated);
            return updated;
          });
        },
        homeActions: PAGES.filter((p) => p.homeAction && allowed(p.section)).map((p) => ({
          section: p.section,
          label: t(p.homeAction!.label),
          icon: p.homeAction!.icon,
          after: p.homeAction!.after,
        })),
      }
    : null;
  const currentPage = pageContext && allowed(section) ? pageOf(section) : undefined;

  const navList = (
    <List dense>
      {(topMenu ? (activeGroup ? [activeGroup] : []) : NAV_GROUPS).map((group) => {
        const visibleItems = group.items.filter((n) => n.visible);
        if (visibleItems.length === 0) return null;
        return (
          <li key={group.id}>
            <ul style={{ padding: 0 }}>
              {group.header && (
                <ListSubheader
                  disableSticky
                  sx={{
                    bgcolor: 'transparent',
                    color: 'text.secondary',
                    fontSize: '0.7rem',
                    fontWeight: 700,
                    letterSpacing: '0.06em',
                    textTransform: 'uppercase',
                    lineHeight: '24px',
                    mx: 1.5,
                    mt: 1,
                    mb: 0.25,
                  }}
                >
                  {group.header}
                </ListSubheader>
              )}
              {visibleItems.map((n) => {
                const visibleChildren = n.children?.filter((c) => c.visible) ?? [];
                const hasChildren = visibleChildren.length > 0;
                const childActive = (c: NavSubItem) => (c.hash ? c.hash === currentHash : c.section === section);
                const isChildActive = visibleChildren.some(childActive);
                const linkActive = visibleChildren.some((c) => c.hash && c.hash === currentHash);
                const isExpanded =
                  expandedNav[n.id] !== undefined
                    ? expandedNav[n.id]
                    : (section === n.section || isChildActive);

                return (
                  <li key={n.id} style={{ listStyle: 'none' }}>
                    <ListItemButton
                      sx={{ py: '1px', minHeight: 32 }}
                      selected={section === n.section && !linkActive}
                      onClick={() => {
                        if (allowed(n.section)) {
                          navigate(n.section);
                          if (hasChildren) {
                            if (section === n.section) {
                              setExpandedNav((prev) => ({ ...prev, [n.id]: !isExpanded }));
                            } else {
                              setExpandedNav((prev) => ({ ...prev, [n.id]: true }));
                            }
                          }
                          if (isMobile) setMobileNavOpen(false);
                        } else if (hasChildren) {
                          setExpandedNav((prev) => ({ ...prev, [n.id]: !isExpanded }));
                        }
                      }}
                    >
                      {n.icon && (
                        <ListItemIcon sx={{ minWidth: 32, color: colorful ? navColor(n.section) : 'inherit' }}>
                          {n.icon}
                        </ListItemIcon>
                      )}
                      <ListItemText
                        primary={n.label}
                        slotProps={{ primary: { fontSize: '0.9rem' } }}
                      />
                      {!!n.badge && n.badge > 0 && (
                        <Chip
                          size="small"
                          label={n.badge}
                          color="warning"
                          sx={{ height: 20, fontSize: '0.72rem', ml: 0.5 }}
                        />
                      )}
                      {hasChildren && (
                        <Box
                          component="span"
                          role="button"
                          tabIndex={0}
                          aria-label={isExpanded ? 'collapse' : 'expand'}
                          onClick={(e) => {
                            e.stopPropagation();
                            setExpandedNav((prev) => ({ ...prev, [n.id]: !isExpanded }));
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              e.stopPropagation();
                              setExpandedNav((prev) => ({ ...prev, [n.id]: !isExpanded }));
                            }
                          }}
                          sx={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            p: 0.25,
                            ml: 0.5,
                            borderRadius: 1,
                            color: 'text.secondary',
                            cursor: 'pointer',
                            '&:hover': {
                              bgcolor: 'action.hover',
                              color: 'text.primary',
                            },
                          }}
                        >
                          {isExpanded ? <ExpandLessIcon fontSize="small" /> : <ExpandMoreIcon fontSize="small" />}
                        </Box>
                      )}
                    </ListItemButton>
                    {hasChildren && (
                      <Collapse in={isExpanded} timeout="auto" unmountOnExit>
                        <List component="div" disablePadding dense>
                          {visibleChildren.map((child) => (
                            <ListItemButton
                              key={child.id}
                              selected={childActive(child)}
                              onClick={() => {
                                if (child.hash) window.location.hash = child.hash;
                                else navigate(child.section);
                                if (isMobile) setMobileNavOpen(false);
                              }}
                              sx={{
                                pl: 4,
                                py: '0px',
                                minHeight: 28,
                              }}
                            >
                              {child.icon && (
                                <ListItemIcon sx={{ minWidth: 28, color: colorful ? navColor(child.section) : 'inherit' }}>
                                  {child.icon}
                                </ListItemIcon>
                              )}
                              <ListItemText
                                primary={child.label}
                                slotProps={{
                                  primary: {
                                    fontSize: '0.84rem',
                                    fontWeight: childActive(child) ? 600 : 400,
                                  },
                                }}
                              />
                              {!!child.badge && child.badge > 0 && (
                                <Chip
                                  size="small"
                                  label={child.badge}
                                  color="warning"
                                  sx={{ height: 18, fontSize: '0.7rem', ml: 0.5 }}
                                />
                              )}
                            </ListItemButton>
                          ))}
                        </List>
                      </Collapse>
                    )}
                  </li>
                );
              })}
            </ul>
          </li>
        );
      })}
    </List>
  );

  // The assistant takes no room while closed; open it overlays the page, pinned (desktop) it is docked
  // and the page makes room for it.
  const assistantDocked = !isMobile && !!orgId && assistantOpen && assistantPinned;
  const assistantReservedWidth = assistantDocked ? ASSISTANT_PANEL_WIDTH : 0;
  const designMode = { ...designAccess, panelTop: appBarHeight, panelRight: assistantReservedWidth };
  const activeElapsed = activeCheckIn ? Math.max(0, Math.round((nowMs - new Date(activeCheckIn).getTime()) / 60000)) : 0;

  return (
    <NavMenuContext.Provider value={navMenu}>
    <DesignModeProvider value={designMode}>
      {currentOrgId === OPERATOR_ORG_ID && (
        // The Admin organization: a thick red frame around everything, so nobody mistakes it for a customer's.
        <Box
          aria-hidden
          sx={{ position: 'fixed', inset: 0, border: '6px solid', borderColor: 'error.main', pointerEvents: 'none', zIndex: (th) => th.zIndex.tooltip + 1 }}
        />
      )}
      <Box sx={{ display: 'flex', minHeight: '100vh' }}>
        <AppBar ref={setAppBarNode} position="fixed" sx={{ zIndex: (th) => th.zIndex.drawer + 1 }}>
          <Toolbar sx={{ gap: 1.5, flexWrap: 'wrap', py: 1 }}>
            {isMobile && (
              <IconButton color="inherit" edge="start" onClick={() => setMobileNavOpen(true)} aria-label={t('app.openNavigation')}>
                <MenuIcon />
              </IconButton>
            )}
            <Box
              onClick={() => navigate('home')}
              sx={{ display: 'flex', alignItems: 'center', gap: 1.25, flexGrow: 1, cursor: 'pointer' }}
            >
              {/* The product's mark on the left; the organization's logo is in its pill on the right. */}
              <ProductMark size={28} variant="onColor" sx={{ display: { xs: 'none', sm: 'block' } }} />
              <Typography variant="h6" sx={{ fontWeight: 700 }}>{t('appbar.title')}</Typography>
              <VaultIndicator />
              <InstanceInfo />
            </Box>

            {activeCheckIn && (
              <Chip
                size="small"
                color="success"
                icon={<TimerIcon fontSize="small" />}
                label={t('app.checkedInBadge', { elapsed: formatDurationMinutes(activeElapsed) })}
                onClick={() => navigate('workTime')}
                sx={{
                  bgcolor: 'rgba(255,255,255,0.18)',
                  color: 'inherit',
                  fontWeight: 600,
                  border: '1px solid rgba(255,255,255,0.22)',
                  backdropFilter: 'blur(4px)',
                  cursor: 'pointer',
                  '&:hover': { bgcolor: 'rgba(255,255,255,0.26)' },
                  '& .MuiChip-icon': { color: '#86efac' },
                  display: { xs: 'none', md: 'inline-flex' },
                }}
              />
            )}

            {/* The organization as a tag like the instance's (DEVELOPMENT: square corners, the same border and tint), as high
                as the assistant's pill: its logo (else a building) and full name (… only when long), a menu with several. */}
            {session.memberships.length > 1 ? (
              <Select
                size="small"
                value={currentOrgId ?? ''}
                onChange={(e) => switchOrg(e.target.value)}
                inputProps={{ 'aria-label': t('app.orgSwitcher') }}
                renderValue={(id) => (
                  <Box component="span" sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
                    <OrgMark logo={branding.logo} />
                    <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {session.memberships.find((m) => m.organizationId === id)?.name ?? ''}
                    </Box>
                  </Box>
                )}
                sx={{
                  color: 'inherit',
                  fontWeight: 600,
                  height: 36,
                  borderRadius: 1,
                  bgcolor: 'rgba(255,255,255,0.16)',
                  maxWidth: { xs: 160, sm: 260, md: 320 },
                  '& .MuiSelect-select': { py: 0, pl: 0.75, display: 'flex', alignItems: 'center' },
                  '& .MuiOutlinedInput-notchedOutline': { borderColor: 'rgba(255,255,255,0.45)' },
                  '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: 'common.white' },
                  '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: 'common.white', borderWidth: 1 },
                  '& .MuiSelect-icon': { color: 'inherit' },
                  '&:hover': { bgcolor: 'rgba(255,255,255,0.24)' },
                }}
              >
                {session.memberships.map((m) => (
                  <MenuItem key={m.organizationId} value={m.organizationId}>{m.name}</MenuItem>
                ))}
              </Select>
            ) : (
              session.memberships[0] && (
                <Box
                  sx={{
                    display: { xs: 'none', sm: 'flex' }, alignItems: 'center', gap: 0.75, minWidth: 0, maxWidth: 320, height: 36,
                    pl: 0.75, pr: 1.5, boxSizing: 'border-box', borderRadius: 1, border: '1px solid rgba(255,255,255,0.45)',
                    bgcolor: 'rgba(255,255,255,0.16)', fontWeight: 600,
                  }}
                >
                  <OrgMark logo={branding.logo} />
                  <Typography variant="body2" sx={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {session.memberships[0].name}
                  </Typography>
                </Box>
              )
            )}

            {orgId && (
              <Tooltip title={`${t('assistant.title')} (Ctrl+/)`}>
                {/* A labelled pill, not a bare icon, so the assistant is found; just the icon on a phone. */}
                <Button
                  color="inherit"
                  variant="outlined"
                  aria-label={t('assistant.title')}
                  aria-pressed={assistantOpen}
                  onClick={() => setAssistantOpen((open) => !open)}
                  startIcon={<AutoAwesomeIcon />}
                  sx={{
                    borderRadius: 999,
                    borderColor: 'rgba(255,255,255,0.6)',
                    bgcolor: assistantOpen ? 'rgba(255,255,255,0.24)' : 'rgba(255,255,255,0.1)',
                    textTransform: 'none',
                    fontWeight: 600,
                    minWidth: 0,
                    px: { xs: 1, sm: 1.75 },
                    '& .MuiButton-startIcon': { mr: { xs: 0, sm: 0.75 }, ml: { xs: 0, sm: -0.25 } },
                    '&:hover': { bgcolor: 'rgba(255,255,255,0.28)', borderColor: 'common.white' },
                  }}
                >
                  <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>{t('assistant.title')}</Box>
                </Button>
              </Tooltip>
            )}

            <NotificationBell
              items={notifications}
              unreadCount={unreadCount}
              live={liveNotification}
              clearLive={clearLive}
              markRead={markRead}
              markAllRead={markAllRead}
              onItemClick={navigateToNotification}
            />

            <UserMenu
              session={session}
              authHeaders={authHeaders}
              currentOrgId={currentOrgId}
              canDesign={designAccess.canDesign}
              designMode={designAccess.enabled}
              onDesignModeChange={designAccess.setEnabled}
              onShareScreen={currentOrgId ? () => setShareRequest({ orgId: currentOrgId }) : undefined}
              onLogout={logout}
              demo={demoPeople.length > 0 ? { people: demoPeople, onSwitch: switchDemoUser, company: demoName } : undefined}
              onLocaleChange={(newLocale) => {
                const updated = { ...session, locale: newLocale };
                setSession(updated);
                saveSession(updated);
              }}
              onSettingsChange={(newSettings) => {
                const updated = { ...session, settings: newSettings };
                setSession(updated);
                saveSession(updated);
              }}
            />
          </Toolbar>
          {topMenu && activeGroup && (
            <Tabs
              value={activeGroup.id}
              variant="scrollable"
              scrollButtons="auto"
              textColor="inherit"
              TabIndicatorProps={{ sx: { bgcolor: 'common.white', height: 3 } }}
              sx={{
                minHeight: 40, px: 1, borderTop: '1px solid rgba(255,255,255,0.18)',
                '& .MuiTab-root': { minHeight: 40, py: 0, px: 1.75, textTransform: 'none', fontWeight: 600, fontSize: '0.9rem', opacity: 0.85 },
                '& .MuiTab-root.Mui-selected': { opacity: 1 },
                '& .MuiTab-iconWrapper': { mr: 0.75 },
              }}
            >
              {shownGroups.map((g) => {
                const badge = groupBadge(g);
                return (
                  <Tab
                    key={g.id}
                    value={g.id}
                    icon={g.items[0].icon as React.ReactElement | undefined}
                    iconPosition="start"
                    onClick={() => openGroup(g)}
                    label={(
                      <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
                        {g.header}
                        {badge > 0 && <Chip size="small" label={badge} color="warning" sx={{ height: 18, fontSize: '0.7rem' }} />}
                      </Box>
                    )}
                  />
                );
              })}
            </Tabs>
          )}
        </AppBar>
        <ScreenSharer request={shareRequest} userId={session.userId} authHeaders={authHeaders} onClose={() => setShareRequest(null)} />
        <ScreenViewer share={watchedShare} authHeaders={authHeaders} onClose={() => setWatchedShare(null)} />

        <Drawer
          variant={isMobile ? 'temporary' : 'permanent'}
          open={isMobile ? mobileNavOpen : true}
          onClose={() => setMobileNavOpen(false)}
          ModalProps={{ keepMounted: true }}
          sx={{
            width: DRAWER_WIDTH,
            flexShrink: 0,
            '& .MuiDrawer-paper': {
              width: DRAWER_WIDTH,
              boxSizing: 'border-box',
              ...(isMobile ? { top: appBarHeight, height: `calc(100% - ${appBarHeight}px)` } : {}),
            },
          }}
        >
          {!isMobile && <Box sx={{ height: appBarHeight, flexShrink: 0 }} />}
          <Box ref={navRef}>{navList}</Box>
        </Drawer>

        <Box component="main" sx={{ flexGrow: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <Box sx={{ height: appBarHeight, flexShrink: 0 }} />
          {/* minmax(0, 1fr): without it the grid's one column grows to its widest child (a table, a row
              of tabs) and pushes the whole page wider than a phone screen. */}
          <Container maxWidth="xl" sx={{ py: 3, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 2 }}>
            {demoWelcome && <DemoWelcome name={demoWelcome} onClose={() => setDemoWelcome(null)} />}
            {siteLoginError && <ApiErrorAlert error={siteLoginError} onClose={() => setSiteLoginError(null)} />}
            {mcpConnect && (
              <Suspense fallback={null}><McpConnectDialog requestId={mcpConnect} authHeaders={authHeaders} onClose={() => setMcpConnect(null)} /></Suspense>
            )}
            <CopyNotice />
            <TestModeNotice orgId={orgId} authHeaders={authHeaders} />
            <DesignModeNotice />
            {/* A licensed module whose license ended: its pages stay readable, nothing can be changed. */}
            {currentPage && <ReadOnlyModuleNotice orgId={orgId} object={currentPage.object} authHeaders={authHeaders} version={permissionsVersion} />}
            {/* A page that crashes shows what happened instead of a white screen; the navigation stays. */}
            <ErrorBoundary resetKey={`${section}:${orgId ?? ''}`}>
              <Suspense fallback={<LinearProgress sx={{ my: 2 }} />}>
                {currentPage && pageContext && currentPage.render(pageContext)}
              </Suspense>
            </ErrorBoundary>
          </Container>
        </Box>

        {!isMobile && (
          <Box sx={{ width: assistantReservedWidth, flexShrink: 0, transition: 'width 0.2s ease' }} />
        )}

        {/* The assistant: slides in from the right below the header (full screen on a phone); overlay while
            open, docked when pinned. Mounted once opened, so a conversation survives closing it. */}
        {orgId && (
          <Box
            role="complementary"
            aria-label={t('assistant.title')}
            aria-hidden={!assistantOpen}
            sx={{
              position: 'fixed',
              top: appBarHeight,
              right: 0,
              bottom: 0,
              width: isMobile ? '100vw' : ASSISTANT_PANEL_WIDTH,
              maxWidth: '100vw',
              transform: assistantOpen ? 'none' : 'translateX(100%)',
              visibility: assistantOpen ? 'visible' : 'hidden',
              transition: 'transform 0.2s ease, visibility 0.2s',
              zIndex: (th) => th.zIndex.drawer + 2,
              boxShadow: assistantOpen && !assistantDocked ? '-4px 0 20px rgba(16,24,40,0.14)' : 'none',
            }}
          >
            {assistantEverOpened && (
              <Suspense fallback={<LinearProgress sx={{ m: 2 }} />}>
                <Assistant
                  orgId={orgId}
                  authHeaders={authHeaders}
                  onClose={closeAssistant}
                  pinned={isMobile ? undefined : assistantPinned}
                  onTogglePin={isMobile ? undefined : () => setAssistantPinned((pinned) => !pinned)}
                />
              </Suspense>
            )}
          </Box>
        )}
      </Box>
    </DesignModeProvider>
    </NavMenuContext.Provider>
  );
}

/**
 * The organization's mark in its tag in the app bar: its logo (Organization settings -> Look and feel) on a white tile,
 * so a dark or transparent logo stays readable on the bar's color; else a building.
 */
function OrgMark({ logo }: { logo?: string | null }) {
  if (!logo) return <Box component="span" sx={{ display: 'flex', pl: 0.5 }}><BusinessIcon fontSize="small" /></Box>;
  return (
    <Box component="span" sx={{ display: 'flex', alignItems: 'center', height: 26, px: 0.5, borderRadius: 0.5, bgcolor: 'common.white', flexShrink: 0 }}>
      <Box component="img" src={logo} alt="" sx={{ height: 20, maxWidth: 64, objectFit: 'contain', display: 'block' }} />
    </Box>
  );
}
