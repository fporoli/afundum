import { useEffect, useMemo, useState } from 'react';
import { Alert, Box, IconButton, MenuItem, Paper, TextField, Tooltip, Typography } from '@mui/material';
import { Button } from './Button';
import { ApiErrorAlert } from './ApiErrorAlert';
import { apiRequest } from './apiRequest';
import { useT } from './i18n';
import { useNavMenu, type NavMenuEntry, type NavMenuGroup } from './navMenu';
import { applyNavLayout } from './navigation';
import { AddIcon, ArrowDownwardIcon, ArrowUpwardIcon, DeleteIcon, VisibilityIcon, VisibilityOffIcon } from './icons';
import { isOwnNavGroup, MAX_NAV_GROUP_TITLE, MAX_NAV_GROUPS, NAV_ALWAYS_SHOWN, type NavLayout } from '@apensum/shared/navLayout';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

/** A group being edited: its id, the title typed ('' = the default one), its default title, its entries. */
interface DraftGroup {
  id: string;
  title: string;
  header: string;
  items: NavMenuEntry[];
}

/** The menu as the organization's layout makes it, from the default one as the caller sees it. */
function draftOf(defaults: NavMenuGroup[], layout: NavLayout | null): DraftGroup[] {
  const entries = new Map(defaults.flatMap((g) => g.items.map((i) => [i.section, i] as const)));
  const tree = defaults.map((g) => ({ id: g.id, header: g.header, items: g.items.map((i) => ({ page: { section: i.section }, children: [] })) }));
  return applyNavLayout(tree, layout).map((g) => ({
    id: g.id,
    title: g.title ?? '',
    header: defaults.find((d) => d.id === g.id)?.header ?? '',
    items: g.items.map((i) => entries.get(i.page.section)!).filter(Boolean),
  }));
}

function move<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list;
  const next = [...list];
  const [x] = next.splice(from, 1);
  next.splice(to, 0, x);
  return next;
}

/**
 * Organization settings -> Menü: the organization's own menu. Its areas in order (renamed, new ones added, empty ones
 * removed) and the pages in each (moved up, down or to another area, renamed, left out of the menu); a page not
 * named stays where the default menu puts it, and who may not open a page still does not see it. It lists every page
 * of the modules that are on, those the caller may not open in light red (NavMenuEntry.disabled), to be arranged too. Saved for everyone (PUT nav-layout); "Reset" goes back
 * to the default menu.
 */
export default function NavLayoutSettings({ orgId, authHeaders }: { orgId: string; authHeaders: () => Promise<Record<string, string>> }) {
  const t = useT();
  const { defaults, layout, setLayout } = useNavMenu();
  const initial = useMemo(() => draftOf(defaults, layout), [defaults, layout]);
  const [draft, setDraft] = useState<DraftGroup[]>(initial);
  const [hidden, setHidden] = useState<string[]>(layout?.hidden ?? []);
  const [names, setNames] = useState<Record<string, string>>(layout?.labels ?? {});
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ error: string; ref?: string } | null>(null);
  const [saved, setSaved] = useState(false);
  // Until edited, follow the menu (its pages load with the permissions).
  useEffect(() => {
    if (dirty) return;
    setDraft(initial);
    setHidden(layout?.hidden ?? []);
    setNames(layout?.labels ?? {});
  }, [initial, layout, dirty]);

  const edited = () => {
    setDirty(true);
    setSaved(false);
  };
  const change = (next: DraftGroup[]) => {
    setDraft(next);
    setDirty(true);
    setSaved(false);
  };
  const missingTitle = draft.some((g) => isOwnNavGroup(g.id) && !g.title.trim());

  const send = async (next: NavLayout | null) => {
    setBusy(true);
    setError(null);
    const answer = await apiRequest<{ layout: NavLayout | null }>(`${API}/organizations/${orgId}/nav-layout`, {
      method: 'PUT', headers: await authHeaders(), body: { layout: next },
    });
    setBusy(false);
    if (!answer.ok) return setError({ error: answer.error, ref: answer.ref });
    setDirty(false);
    setSaved(true);
    setLayout(answer.data.layout);
  };
  const save = () => {
    const shown = new Set(draft.flatMap((g) => g.items.map((i) => i.section)));
    const defaultLabel = new Map(draft.flatMap((g) => g.items.map((i) => [i.section, i.label] as const)));
    // An entry this person cannot see keeps what the layout says about it.
    const labels = Object.fromEntries(Object.entries(names)
      .map(([s, n]) => [s, n.trim()] as const)
      .filter(([s, n]) => n && (!shown.has(s) || n !== defaultLabel.get(s))));
    void send({
      groups: draft.map((g) => ({ id: g.id, ...(g.title.trim() ? { title: g.title.trim() } : {}), items: g.items.map((i) => i.section) })),
      hidden,
      labels,
    });
  };

  const label = (g: DraftGroup) => g.title.trim() || g.header || t('navLayout.newGroup');

  return (
    <Box sx={{ display: 'grid', gap: 2 }}>
      <Typography variant="body2" color="text.secondary">{t('navLayout.intro')}</Typography>
      {layout && !dirty && <Alert severity="info" sx={{ py: 0 }}>{t('navLayout.custom')}</Alert>}
      {draft.some((g) => g.items.some((i) => i.disabled)) && (
        <Typography variant="body2" sx={{ color: 'error.light' }}>{t('navLayout.notForYouHint')}</Typography>
      )}
      <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', md: 'repeat(auto-fill, minmax(360px, 1fr))' }, alignItems: 'start' }}>
        {draft.map((g, gi) => (
          <Paper key={g.id} variant="outlined" sx={{ p: 1.5, display: 'grid', gap: 1 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              <TextField
                size="small"
                label={t('navLayout.groupTitle')}
                value={g.title}
                placeholder={g.header || undefined}
                required={isOwnNavGroup(g.id)}
                error={isOwnNavGroup(g.id) && !g.title.trim()}
                slotProps={{ htmlInput: { maxLength: MAX_NAV_GROUP_TITLE }, inputLabel: { shrink: true } }}
                onChange={(e) => change(draft.map((x) => (x.id === g.id ? { ...x, title: e.target.value } : x)))}
                sx={{ flexGrow: 1 }}
              />
              <Tooltip title={t('navLayout.up')}>
                <span><IconButton size="small" disabled={gi === 0} onClick={() => change(move(draft, gi, gi - 1))}><ArrowUpwardIcon fontSize="small" /></IconButton></span>
              </Tooltip>
              <Tooltip title={t('navLayout.down')}>
                <span><IconButton size="small" disabled={gi === draft.length - 1} onClick={() => change(move(draft, gi, gi + 1))}><ArrowDownwardIcon fontSize="small" /></IconButton></span>
              </Tooltip>
              <Tooltip title={t('navLayout.removeGroupHint')}>
                <span><IconButton size="small" disabled={g.items.length > 0} onClick={() => change(draft.filter((x) => x.id !== g.id))}><DeleteIcon fontSize="small" /></IconButton></span>
              </Tooltip>
            </Box>
            {g.items.length === 0 && <Typography variant="caption" color="text.secondary">{t('navLayout.empty')}</Typography>}
            {g.items.map((item, ii) => {
              const off = hidden.includes(item.section);
              const always = NAV_ALWAYS_SHOWN.includes(item.section);
              // A page the caller may not open: shown in light red, arranged like the others.
              const notMine = !!item.disabled;
              return (
              <Box key={item.section} title={notMine ? t('navLayout.notForYou') : undefined} sx={{ display: 'flex', alignItems: 'center', gap: 0.5, pl: 0.5 }}>
                <Box sx={{ display: 'flex', color: notMine ? 'error.light' : 'text.secondary', width: 24, opacity: off ? 0.4 : 1 }}>{item.icon}</Box>
                <TextField variant="standard" size="small" value={names[item.section] ?? ''} placeholder={item.label}
                  aria-label={t('navLayout.entryName')}
                  slotProps={{ input: { disableUnderline: true }, htmlInput: { maxLength: MAX_NAV_GROUP_TITLE, title: t('navLayout.entryName') } }}
                  onChange={(e) => { setNames({ ...names, [item.section]: e.target.value }); edited(); }}
                  sx={{ flexGrow: 1, minWidth: 0, opacity: off ? 0.5 : 1,
                    '& .MuiInputBase-root': { borderRadius: 1, px: 0.5, '&:hover, &.Mui-focused': { bgcolor: 'action.hover' } },
                    '& input': { fontSize: '0.875rem', py: 0.25, textDecoration: off ? 'line-through' : 'none', color: notMine ? 'error.light' : undefined },
                    '& input::placeholder': { opacity: 1, color: notMine ? 'error.light' : 'text.primary' } }} />
                <Tooltip title={t(always ? 'navLayout.alwaysShown' : off ? 'navLayout.show' : 'navLayout.hide')}>
                  <span>
                    <IconButton size="small" disabled={always}
                      onClick={() => { setHidden(off ? hidden.filter((s) => s !== item.section) : [...hidden, item.section]); edited(); }}>
                      {off ? <VisibilityOffIcon sx={{ fontSize: 16 }} /> : <VisibilityIcon sx={{ fontSize: 16 }} />}
                    </IconButton>
                  </span>
                </Tooltip>
                <IconButton size="small" aria-label={t('navLayout.up')} disabled={ii === 0}
                  onClick={() => change(draft.map((x) => (x.id === g.id ? { ...x, items: move(x.items, ii, ii - 1) } : x)))}>
                  <ArrowUpwardIcon sx={{ fontSize: 16 }} />
                </IconButton>
                <IconButton size="small" aria-label={t('navLayout.down')} disabled={ii === g.items.length - 1}
                  onClick={() => change(draft.map((x) => (x.id === g.id ? { ...x, items: move(x.items, ii, ii + 1) } : x)))}>
                  <ArrowDownwardIcon sx={{ fontSize: 16 }} />
                </IconButton>
                <TextField select size="small" value={g.id} aria-label={t('navLayout.moveTo')} sx={{ width: 120, flexShrink: 0, '& .MuiSelect-select': { py: 0.5, fontSize: '0.8rem' } }}
                  onChange={(e) => {
                    const to = e.target.value;
                    change(draft.map((x) => (x.id === g.id ? { ...x, items: x.items.filter((i) => i.section !== item.section) }
                      : x.id === to ? { ...x, items: [...x.items, item] } : x)));
                  }}>
                  {draft.map((x) => <MenuItem key={x.id} value={x.id} sx={{ fontSize: '0.85rem' }}>{label(x)}</MenuItem>)}
                </TextField>
              </Box>
              );
            })}
          </Paper>
        ))}
      </Box>
      {missingTitle && <Alert severity="warning">{t('navLayout.titleNeeded')}</Alert>}
      <ApiErrorAlert error={error?.error} errorRef={error?.ref} onClose={() => setError(null)} />
      {saved && <Alert severity="success" onClose={() => setSaved(false)}>{t('navLayout.saved')}</Alert>}
      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
        <Button startIcon={<AddIcon />} disabled={draft.length >= MAX_NAV_GROUPS}
          onClick={() => change([...draft, { id: `own-${crypto.randomUUID().slice(0, 8)}`, title: t('navLayout.newGroup'), header: '', items: [] }])}>
          {t('navLayout.addGroup')}
        </Button>
        <Button disabled={busy || (!layout && !dirty)} onClick={() => { setDirty(false); void send(null); }}>
          {t('navLayout.reset')}
        </Button>
        <Button variant="contained" disabled={busy || !dirty || missingTitle} onClick={save}>{t('common.save')}</Button>
      </Box>
    </Box>
  );
}
