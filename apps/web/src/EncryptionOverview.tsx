import { Alert, Box, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material';
import { useI18n } from './i18n';
import { useApi } from './useApi';
import { EncryptedFieldMark } from './ConfidentialMarks';
import { CORE_ENCRYPTED_FIELDS, modulesOn, shownEncryptedFields, type EncryptionLevel } from './encryption';
import { PLUGIN_ENCRYPTED_FIELDS } from './plugins';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

/** The lock of a level as the fields carry it: grey at rest, green end to end, both when it is chosen. */
function LevelMarks({ level }: { level: EncryptionLevel }) {
  return (
    <>
      {level !== 'e2e' && <EncryptedFieldMark kind="sealed" />}
      {level !== 'sealed' && <EncryptedFieldMark kind="e2e" />}
    </>
  );
}

/**
 * Organization settings -> What is encrypted how (docs/VAULT.md "What is encrypted how"): read only. The core's
 * entries and those of the modules that are on, each with its level, its lock as the forms show it, and why the server
 * may or may not read it; and what is not encrypted field by field.
 */
export function EncryptionOverview({ orgId, authHeaders }: { orgId: string; authHeaders: () => Promise<Record<string, string>> }) {
  const { t } = useI18n();
  const { data } = useApi<{ catalogue?: { id: string; defaultEnabled: boolean }[]; modules?: Record<string, boolean> }>(`${API}/organizations/${orgId}/modules`, authHeaders);
  const on = data?.catalogue ? modulesOn(data.catalogue, data.modules ?? {}) : null;
  const rows = shownEncryptedFields([...CORE_ENCRYPTED_FIELDS, ...PLUGIN_ENCRYPTED_FIELDS], on);
  return (
    <Box sx={{ display: 'grid', gap: 1.5 }}>
      <Typography variant="body2" color="text.secondary">
        <EncryptedFieldMark kind="sealed" /> {t('encryption.legend.sealed')}
        <br />
        <EncryptedFieldMark kind="e2e" /> {t('encryption.legend.e2e')}
      </Typography>
      <TableContainer>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>{t('encryption.col.what')}</TableCell>
              <TableCell>{t('encryption.col.level')}</TableCell>
              <TableCell>{t('encryption.col.why')}</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((f) => (
              <TableRow key={f.id}>
                <TableCell sx={{ fontWeight: 500 }}>{t(f.label)}</TableCell>
                <TableCell sx={{ whiteSpace: 'nowrap' }}><LevelMarks level={f.level} /> {t(`encryption.level.${f.level}`)}</TableCell>
                <TableCell>{t(f.why)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      <Alert severity="info">{t('encryption.plain')}</Alert>
    </Box>
  );
}
