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
 * Marks an encrypted field: `sealed` encrypted at rest and opened only after the access check (`sealValue`): a small
 * grey lock beside the label; `e2e` end-to-end (only the browsers holding its key read it): the lock in the colors of
 * confidential documents, by the key the caller opens it with (`lock`, default their own). Grey means no key of one's
 * own, everywhere (docs/VAULT.md "What is encrypted how").
 */
export function EncryptedFieldMark({ kind = 'sealed', lock = 'own' }: { kind?: 'sealed' | 'e2e'; lock?: DocumentLock }) {
  const t = useT();
  const title = kind === 'e2e' ? `${t('confidential.field.e2e')} ${t(`confidential.lock.${lock}`)}` : t('confidential.field.sealed');
  return (
    <Tooltip title={title}>
      <LockIcon color={kind === 'e2e' ? LOCK_COLOR[lock] : 'action'} aria-label={title} role="img" sx={{ fontSize: '0.9em', verticalAlign: 'middle', ml: 0.5, opacity: kind === 'e2e' ? 1 : 0.7 }} />
    </Tooltip>
  );
}
