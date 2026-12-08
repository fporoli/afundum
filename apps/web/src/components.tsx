import { useEffect, useState, type ReactNode } from 'react';
import {
  Box,
  MenuItem,
  TextField,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  TableCell,
  TableRow,
  Typography,
  alpha,
  useTheme,
  Collapse,
  IconButton,
  Paper,
  Stack,
} from '@mui/material';
import { Button } from './Button';
import { useT } from './i18n';
import { ExpandLessIcon, ExpandMoreIcon } from './icons';
import { exitedCount, withoutExited } from './exited';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

/** Consistent top-of-page header with title, optional subtitle, and right-aligned badges/actions. */
export function PageHeader({
  title,
  subtitle,
  end,
}: {
  title: string;
  subtitle?: string;
  end?: ReactNode;
}) {
  return (
    <Box
      sx={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        gap: 2,
        flexWrap: 'wrap',
        mb: 0.5,
      }}
    >
      <Box>
        <Typography variant="h5" component="h1" sx={{ fontSize: { xs: '1.25rem', sm: '1.4rem' } }}>
          {title}
        </Typography>
        {subtitle && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
            {subtitle}
          </Typography>
        )}
      </Box>
      {end && <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>{end}</Box>}
    </Box>
  );
}

/** Shared confirmation modal so destructive actions are always confirmed cleanly. */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  confirmColor = 'error',
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  confirmColor?: 'error' | 'primary' | 'warning';
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
}) {
  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <DialogContentText>{message}</DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{cancelLabel}</Button>
        <Button
          color={confirmColor}
          variant="contained"
          onClick={async () => {
            onClose();
            await onConfirm();
          }}
        >
          {confirmLabel}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** Centered empty-state box for empty lists and tables. */
export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <Box
      sx={{
        py: 4,
        px: 2,
        textAlign: 'center',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 1,
        color: 'text.secondary',
      }}
    >
      {icon && <Box sx={{ color: 'text.disabled', fontSize: 36, lineHeight: 0 }}>{icon}</Box>}
      <Typography variant="body2" sx={{ fontWeight: 600, color: 'text.primary' }}>
        {title}
      </Typography>
      {description && (
        <Typography variant="caption" color="text.secondary" sx={{ maxWidth: 420 }}>
          {description}
        </Typography>
      )}
      {action && <Box sx={{ mt: 0.5 }}>{action}</Box>}
    </Box>
  );
}

/** Table-row wrapper around EmptyState so empty tables look clean and centered. */
export function TableEmptyRow({
  colSpan,
  icon,
  title,
  description,
  action,
}: {
  colSpan: number;
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <TableRow>
      <TableCell colSpan={colSpan} sx={{ borderBottom: 'none' }}>
        <EmptyState icon={icon} title={title} description={description} action={action} />
      </TableCell>
    </TableRow>
  );
}

/** The picker's last entry, which shows or hides who left instead of choosing a person. */
const EXITED_TOGGLE = '__exited';

/**
 * Whose time records a page shows: the caller, or someone whose records they may see (everyone
 * below them in the reporting line; everyone for HR), from `time-record-people`. Each person comes
 * with `editable`; `onEditableChange` tells the page whether it may offer changes for the person
 * shown (self, direct reports, HR) or is read-only. Renders nothing when there is no one else.
 */
export function PersonPicker({
  orgId,
  kind,
  selfId,
  value,
  onChange,
  authHeaders,
  highlight = false,
  onEditableChange,
}: {
  orgId: string;
  kind: 'workTime' | 'time' | 'timesheet' | 'projectTimesheet';
  selfId: string;
  value: string;
  onChange: (userId: string) => void;
  authHeaders: () => Promise<Record<string, string>>;
  /** Pulses the field briefly, e.g. after the team overview opened a person. */
  highlight?: boolean;
  /** Called once the people are known and whenever the person changes: may the caller change their records? */
  onEditableChange?: (editable: boolean) => void;
}) {
  const t = useT();
  const theme = useTheme();
  const [people, setPeople] = useState<{ id: string; name: string; email: string; editable?: boolean; exited?: boolean }[] | null>(null);
  const [showExited, setShowExited] = useState(false);

  useEffect(() => {
    if (!onEditableChange) return;
    if (value === selfId) onEditableChange(true);
    else if (people) onEditableChange(people.find((p) => p.id === value)?.editable === true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [people, value, selfId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API}/organizations/${orgId}/time-record-people?kind=${kind}`, { headers: await authHeaders() });
        const data = await res.json();
        if (!cancelled) setPeople(Array.isArray(data.people) ? data.people : []);
      } catch {
        if (!cancelled) setPeople([]);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, kind]);

  if (!people || !people.some((p) => p.id !== selfId)) return null;
  // Who left is offered on request (their last months may still need a correction); the person shown always stays.
  const shown = withoutExited(people, showExited, (p) => p.id === value || p.id === selfId);
  const exited = exitedCount(people);
  return (
    <TextField
      select
      size="small"
      label={t('people.person')}
      value={value}
      onChange={(e) => {
        if (e.target.value === EXITED_TOGGLE) setShowExited((v) => !v);
        else onChange(e.target.value);
      }}
      sx={{
        minWidth: 220,
        ...(highlight && {
          '@keyframes personPickerPulse': {
            '0%, 100%': { boxShadow: '0 0 0 0 transparent' },
            '50%': { boxShadow: `0 0 0 5px ${alpha(theme.palette.primary.main, 0.4)}` },
          },
          '& .MuiOutlinedInput-root': { borderRadius: 1, animation: 'personPickerPulse 0.7s ease-in-out 3' },
        }),
      }}
    >
      {shown.map((p) => (
        <MenuItem key={p.id} value={p.id} sx={p.exited ? { color: 'text.secondary' } : undefined}>
          {p.id === selfId ? t('people.me', { name: p.name }) : p.name}
        </MenuItem>
      ))}
      {exited > 0 && (
        <MenuItem value={EXITED_TOGGLE} sx={{ fontStyle: 'italic', color: 'text.secondary', borderTop: 1, borderColor: 'divider' }}>
          {showExited ? t('people.hideExited') : t('people.showExited', { count: exited })}
        </MenuItem>
      )}
    </TextField>
  );
}

/** The folded cards of one page (`storageKey`), in this browser only; nothing breaks without storage. */
function readFolded(storageKey: string): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * A card with a title that folds to its title line when `collapseId` is given (chevron or a click on the title),
 * remembered per browser under `storageKey` (one key per page). `end` (actions) hides while folded.
 * `defaultCollapsed`: folded until someone opens it (remembered as `+<id>`); `variant="outlined"`: a block inside
 * another card; `openSignal`: whenever it changes (and is set) the card opens, e.g. when a click elsewhere fills its form.
 */
export function CollapsibleCard({ title, end, collapseId, storageKey = 'cards.collapsed', defaultCollapsed = false, variant, openSignal, id, children }: {
  title?: ReactNode;
  end?: ReactNode;
  collapseId?: string;
  storageKey?: string;
  defaultCollapsed?: boolean;
  variant?: 'outlined';
  openSignal?: unknown;
  id?: string;
  children: ReactNode;
}) {
  const t = useT();
  const [collapsed, setCollapsed] = useState(() => {
    if (!collapseId) return false;
    const stored = readFolded(storageKey);
    return defaultCollapsed ? !stored.includes(`+${collapseId}`) : stored.includes(collapseId);
  });
  useEffect(() => {
    if (openSignal) setCollapsed(false);
  }, [openSignal]);
  const toggle = () => {
    if (!collapseId) return;
    const next = !collapsed;
    setCollapsed(next);
    try {
      const rest = readFolded(storageKey).filter((x) => x !== collapseId && x !== `+${collapseId}`);
      const mark = defaultCollapsed ? (next ? [] : [`+${collapseId}`]) : (next ? [collapseId] : []);
      localStorage.setItem(storageKey, JSON.stringify([...rest, ...mark]));
    } catch {
      /* remembered for this visit only */
    }
  };
  return (
    <Paper id={id} variant={variant} sx={{ p: variant === 'outlined' ? 1.5 : 2, minWidth: 0 }}>
      {(title || end) && (
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap', mb: collapsed ? 0 : 1 }}>
          {title && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
              {collapseId && (
                <IconButton size="small" sx={{ ml: -0.75 }} aria-expanded={!collapsed} aria-label={collapsed ? t('common.expand') : t('common.collapse')} onClick={toggle}>
                  {collapsed ? <ExpandMoreIcon fontSize="small" /> : <ExpandLessIcon fontSize="small" />}
                </IconButton>
              )}
              <Typography variant="subtitle1" component="div" sx={{ fontWeight: 600, cursor: collapseId ? 'pointer' : undefined }} onClick={collapseId ? toggle : undefined}>
                {title}
              </Typography>
            </Box>
          )}
          {!collapsed && end}
        </Box>
      )}
      <Collapse in={!collapsed}>
        <Stack spacing={0}>{children}</Stack>
      </Collapse>
    </Paper>
  );
}
