import { Tooltip } from '@mui/material';
import type { DocumentLock } from '@apensum/shared/vault';
import { useT } from './i18n';
import { LockIcon } from './icons';

/**
 * The lock of a confidential document (docs/VAULT.md "Confidential documents"), its color by the key the caller opens
 * it with: their own (green), their department's (blue: leader and HR), the organization's (violet: HR), none (grey).
 */
export const LOCK_COLOR: Record<DocumentLock, 'success' | 'info' | 'secondary' | 'disabled'> = {
  own: 'success',
  department: 'info',
  org: 'secondary',
  none: 'disabled',
};

export function DocumentLockIcon({ lock }: { lock?: DocumentLock | null }) {
  const t = useT();
  if (!lock) return null;
  const title = t(`confidential.lock.${lock}`);
  return (
    <Tooltip title={title}>
      <LockIcon fontSize="small" color={LOCK_COLOR[lock]} aria-label={title} role="img" sx={{ verticalAlign: 'middle' }} />
    </Tooltip>
  );
}

/**
 * Marks an encrypted field: `sealed` encrypted at rest and opened only after the access check (`sealValue`), `e2e`
 * end-to-end (only the browsers holding its key read it). Quiet: a small grey lock beside the label.
 */
export function EncryptedFieldMark({ kind = 'sealed' }: { kind?: 'sealed' | 'e2e' }) {
  const t = useT();
  const title = t(`confidential.field.${kind}`);
  return (
    <Tooltip title={title}>
      <LockIcon color={kind === 'e2e' ? 'success' : 'action'} aria-label={title} role="img" sx={{ fontSize: '0.9em', verticalAlign: 'middle', ml: 0.5, opacity: kind === 'e2e' ? 1 : 0.7 }} />
    </Tooltip>
  );
}
