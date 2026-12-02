import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Switch,
  Tooltip,
  Typography,
} from '@mui/material';
import type { HomeLayoutPref, HomeSlot, ResolvedHomeWidget } from '@worktime3/shared/homeLayout';
import { Button } from './Button';
import { ArrowDownwardIcon, ArrowUpwardIcon, TuneIcon } from './icons';
import { useI18n } from './i18n';

export interface HomeWidgetMeta {
  id: string;
  label: string;
  slot: HomeSlot;
}

const SLOTS: readonly HomeSlot[] = ['top', 'main', 'side'];

interface Props {
  open: boolean;
  onClose: () => void;
  resolved: ResolvedHomeWidget<HomeWidgetMeta>[];
  hasUserOverride: boolean;
  canSetOrgDefault: boolean;
  busy: boolean;
  error: string | null;
  onSaveUser: (layout: HomeLayoutPref) => Promise<void>;
  onResetUser: () => Promise<void>;
  onSaveOrgDefault: (layout: HomeLayoutPref) => Promise<void>;
}

/**
 * Dialog allowing each user to show/hide and reorder the Home widgets their role and active
 * modules allow, reset back to org/system defaults, or (for org admins) publish an org default.
 */
export function HomeCustomizeDialog({
  open,
  onClose,
  resolved,
  hasUserOverride,
  canSetOrgDefault,
  busy,
  error,
  onSaveUser,
  onResetUser,
  onSaveOrgDefault,
}: Props) {
  const { t } = useI18n();
  const [items, setItems] = useState<Array<HomeWidgetMeta & { visible: boolean }>>([]);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (open && !wasOpen.current) {
      setItems(resolved.map((r) => ({ ...r.widget, visible: r.visible })));
    }
    wasOpen.current = open;
  }, [open, resolved]);

  function toggle(id: string) {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, visible: !it.visible } : it)));
  }

  function moveWithinSlot(slot: HomeSlot, id: string, dir: -1 | 1) {
    setItems((prev) => {
      const slotItems = prev.filter((x) => x.slot === slot);
      const pos = slotItems.findIndex((x) => x.id === id);
      const target = pos + dir;
      if (pos < 0 || target < 0 || target >= slotItems.length) return prev;
      const reordered = [...slotItems];
      [reordered[pos], reordered[target]] = [reordered[target], reordered[pos]];
      let cursor = 0;
      return prev.map((it) => (it.slot === slot ? reordered[cursor++] : it));
    });
  }

  function buildPref(): HomeLayoutPref {
    return {
      hidden: items.filter((i) => !i.visible).map((i) => i.id),
      order: items.map((i) => i.id),
    };
  }

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <TuneIcon fontSize="small" color="primary" />
        <span>{t('home.customize.title')}</span>
      </DialogTitle>
      <DialogContent dividers sx={{ display: 'grid', gap: 2 }}>
        <Typography variant="body2" color="text.secondary">{t('home.customize.subtitle')}</Typography>
        {error && <Alert severity="error">{error}</Alert>}

        {SLOTS.map((slot) => {
          const group = items.filter((i) => i.slot === slot);
          if (group.length === 0) return null;
          return (
            <Box key={slot} sx={{ display: 'grid', gap: 0.75 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <Typography variant="caption" sx={{ fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }} color="text.secondary">
                  {t(`home.customize.slot.${slot}`)}
                </Typography>
              </Box>
              {group.map((item, idx) => (
                <Box
                  key={item.id}
                  sx={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1,
                    px: 1.25, py: 0.5, border: 1, borderColor: 'divider', borderRadius: 1,
                    opacity: item.visible ? 1 : 0.65,
                  }}
                >
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
                    <Switch
                      size="small"
                      checked={item.visible}
                      onChange={() => toggle(item.id)}
                      inputProps={{ 'aria-label': item.label }}
                    />
                    <Typography variant="body2" sx={{ fontWeight: 500 }} noWrap>{item.label}</Typography>
                    {!item.visible && <Chip size="small" label={t('home.customize.hidden')} />}
                  </Box>
                  <Box sx={{ display: 'flex', alignItems: 'center', flexShrink: 0 }}>
                    <Tooltip title={t('home.customize.moveUp')}>
                      <span>
                        <IconButton
                          size="small"
                          disabled={idx === 0 || busy}
                          onClick={() => moveWithinSlot(slot, item.id, -1)}
                          aria-label={t('home.customize.moveUp')}
                        >
                          <ArrowUpwardIcon fontSize="small" />
                        </IconButton>
                      </span>
                    </Tooltip>
                    <Tooltip title={t('home.customize.moveDown')}>
                      <span>
                        <IconButton
                          size="small"
                          disabled={idx === group.length - 1 || busy}
                          onClick={() => moveWithinSlot(slot, item.id, 1)}
                          aria-label={t('home.customize.moveDown')}
                        >
                          <ArrowDownwardIcon fontSize="small" />
                        </IconButton>
                      </span>
                    </Tooltip>
                  </Box>
                </Box>
              ))}
            </Box>
          );
        })}
      </DialogContent>
      <DialogActions sx={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 1, px: 3, py: 1.5 }}>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          {hasUserOverride && (
            <Button size="small" color="inherit" disabled={busy} onClick={() => void onResetUser()}>
              {t('home.customize.reset')}
            </Button>
          )}
          {canSetOrgDefault && (
            <Button size="small" variant="outlined" disabled={busy} onClick={() => void onSaveOrgDefault(buildPref())}>
              {t('home.customize.saveOrgDefault')}
            </Button>
          )}
        </Box>
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button onClick={onClose} disabled={busy}>{t('common.cancel')}</Button>
          <Button variant="contained" disabled={busy} onClick={() => void onSaveUser(buildPref())}>
            {t('common.save')}
          </Button>
        </Box>
      </DialogActions>
    </Dialog>
  );
}
