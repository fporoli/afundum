import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Chip,
  LinearProgress,
  Paper,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  Typography,
  alpha,
  useTheme,
} from '@mui/material';
import { Button } from './Button';
import { useI18n } from './i18n';
import { formatDurationMinutes, formatMoney, formatSignedMinutes, regionalLocale } from './localeFormat';
import { PageHeader } from './components';
import { errorText } from './errorText';
import { apiRequest } from './apiRequest';
import { ImportDialog, type ImportAnswer, type ImportColumn, type ImportFile, type ImportRowError } from './ImportDialog';
import {
  DownloadIcon,
  UploadIcon,
  PaymentsIcon,
  PeopleIcon,
} from './icons';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

interface PayrollPreviewRow {
  userId: string;
  name?: string;
  displayName?: string;
  email: string;
  personnelNumber?: string;
  department?: string;
  departmentName?: string;
  targetMinutes?: number;
  actualMinutes?: number;
  deltaMinutes?: number;
  overtimeBalanceMinutes?: number;
  adjustmentMinutes?: number;
  legalOvertimeMinutes?: number;
  targetHours?: number;
  actualHours?: number;
  deltaHours?: number;
  overtimeBalanceHours?: number;
  overtimePayoutHours?: number;
  legalOvertimeHours?: number;
  vacationDaysTaken?: number;
  /** The plugins' payroll items by key (e.g. expenses). */
  items?: Record<string, { amount: number; currency: string }>;
}

/** A plugin's payroll column (the API's `items`): its key in each row's `items` and the caption's text key. */
interface PayrollItemColumn {
  key: string;
  caption: string;
}

function toMinutes(minutesVal?: number, hoursVal?: number): number {
  if (typeof minutesVal === 'number' && Number.isFinite(minutesVal)) return minutesVal;
  if (typeof hoursVal === 'number' && Number.isFinite(hoursVal)) return Math.round(hoursVal * 60);
  return 0;
}

/** A row's outcome in the server's check (`import/employees/preview`): its status and the codes of what is wrong. */
interface EmployeePreviewResult {
  status: 'new' | 'update' | 'error';
  errors?: string[];
  row: { email?: string; displayName?: string };
}

/** The columns of the employee import, in the order of the template; the keys are what the server reads. */
const EMPLOYEE_COLUMNS: { key: string; required?: boolean; words: string[] }[] = [
  { key: 'email', required: true, words: ['Email', 'E-Mail', 'Mail', 'E-Mail-Adresse', 'Email address', 'Courriel', 'Adresse e-mail', 'Indirizzo e-mail'] },
  { key: 'displayName', words: ['Name', 'Full name', 'Vollständiger Name', 'Nom complet', 'Nome completo'] },
  { key: 'firstName', words: ['First name', 'Vorname', 'Prénom', 'Nome proprio'] },
  { key: 'lastName', words: ['Last name', 'Nachname', 'Familienname', 'Nom de famille', 'Cognome'] },
  { key: 'personnelNumber', words: ['Personalnummer', 'Pers-Nr', 'Personnel number', 'Employee ID', 'Numéro du personnel', 'Matricule', 'Numero del personale'] },
  { key: 'socialSecurityNumber', words: ['AHV', 'AHV-Nr', 'AHV-Nummer', 'AVS', 'No AVS', 'SSN', 'Social security number'] },
  { key: 'department', words: ['Department', 'Abteilung', 'Service', 'Département', 'Reparto'] },
  { key: 'jobFunction', words: ['Function', 'Funktion', 'Job function', 'Role', 'Rolle', 'Fonction', 'Funzione'] },
  { key: 'workloadPercent', words: ['Workload', 'Pensum', 'Arbeitspensum', 'Taux', 'Taux d’activité', 'Grado d’occupazione'] },
  { key: 'startDate', words: ['Start date', 'Eintritt', 'Eintrittsdatum', 'Entry date', 'Date d’entrée', 'Data d’entrata'] },
  { key: 'managerEmail', words: ['Manager', 'Vorgesetzte', 'Vorgesetzter', 'Vorgesetzte/r', 'Responsable', 'Responsabile'] },
];

/** The column a check's error code is about. */
const EMPLOYEE_ERROR_COLUMN: Record<string, string> = {
  'invalid-email': 'email', 'display-name-required': 'displayName', 'invalid-start-date': 'startDate', 'unknown-manager-email': 'managerEmail',
};

export interface ImportExportProps {
  orgId: string;
  isAdmin: boolean;
  isHr: boolean;
  authHeaders: () => Promise<Record<string, string>>;
}

export default function ImportExport({ orgId, authHeaders }: ImportExportProps) {
  const { t, locale } = useI18n();
  const theme = useTheme();

  const [activeTab, setActiveTab] = useState(0);

  // --- Tab 0: Payroll Export State ---
  const [selectedMonth, setSelectedMonth] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });
  const [payrollRows, setPayrollRows] = useState<PayrollPreviewRow[]>([]);
  const [payrollItems, setPayrollItems] = useState<PayrollItemColumn[]>([]);
  // The country's own payroll formats (its pack's `payrollExports`: Switzerland's Abacus and Bexio).
  const [countryFormats, setCountryFormats] = useState<string[]>([]);
  const [payrollLoading, setPayrollLoading] = useState(false);
  const [payrollError, setPayrollError] = useState<string | null>(null);
  const [downloadingFormat, setDownloadingFormat] = useState<string | null>(null);

  // Fetch monthly payroll preview
  const fetchPayroll = useCallback(async (month: string) => {
    setPayrollLoading(true);
    setPayrollError(null);
    try {
      const headers = await authHeaders();
      const res = await fetch(`${API}/organizations/${orgId}/export/payroll?month=${month}`, { headers });
      const data = await res.json();
      if (data.ok) {
        setPayrollRows(data.rows ?? []);
        setPayrollItems(Array.isArray(data.items) ? data.items : []);
        setCountryFormats(Array.isArray(data.formats) ? data.formats : []);
      } else {
        setPayrollError(errorText(t, data));
      }
    } catch {
      setPayrollError('Network error loading payroll');
    } finally {
      setPayrollLoading(false);
    }
  }, [orgId, authHeaders]);

  useEffect(() => {
    if (activeTab === 0) {
      void fetchPayroll(selectedMonth);
    }
  }, [activeTab, selectedMonth, fetchPayroll]);

  // Download helper for payroll endpoints
  const handleDownloadPayroll = async (endpoint: string, formatId: string, filename: string) => {
    setDownloadingFormat(formatId);
    try {
      const headers = await authHeaders();
      const res = await fetch(`${API}/organizations/${orgId}/export/payroll/${endpoint}?month=${selectedMonth}`, { headers });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
    } catch (e: any) {
      setPayrollError(e?.message ?? 'Download failed');
    } finally {
      setDownloadingFormat(null);
    }
  };

  // --- Tab 1: the employee import (the core's ImportDialog, checked by import/employees/preview) ---
  const [importOpen, setImportOpen] = useState(false);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);
  // The last check's rows (who is new, who changes), shown in the dialog until the file or its columns change.
  const [previewRows, setPreviewRows] = useState<{ of: string; results: EmployeePreviewResult[] } | null>(null);
  const fileKey = (file: ImportFile, targets: readonly string[]) => `${file.name}|${file.rows.length}|${targets.join(',')}`;
  // The import's notes beyond the counts (invitations to people with an account elsewhere, names left as they are).
  const committed = useRef<{ invited: number; namesKept: number }>({ invited: 0, namesKept: 0 });
  const employeeColumns: ImportColumn[] = EMPLOYEE_COLUMNS.map((c) => ({ key: c.key, label: t(`importExport.employees.col.${c.key}`), required: c.required, words: c.words }));
  const employeeError = (code: string) => {
    const own = t(`importExport.employees.error.${code}`);
    return own === `importExport.employees.error.${code}` ? errorText(t, code) : own;
  };

  async function sendEmployees(file: ImportFile, targets: readonly string[], dryRun: boolean): Promise<ImportAnswer> {
    const rows = file.rows.map((cells) => Object.fromEntries(targets.flatMap((key, i) => (key && cells[i]?.trim() ? [[key, cells[i].trim()]] : []))));
    const headers = await authHeaders();
    if (dryRun) {
      const r = await apiRequest<{ summary: { newCount: number; updateCount: number; errorCount: number }; results: EmployeePreviewResult[] }>(
        `${API}/organizations/${orgId}/import/employees/preview`, { method: 'POST', headers, body: { rows } });
      if (!r.ok) return { ok: false, error: r.error };
      const results = r.data.results ?? [];
      setPreviewRows({ of: fileKey(file, targets), results });
      const refusedRows: ImportRowError[] = results.flatMap((x, i) => (x.status === 'error' ? (x.errors ?? []).map((error) => ({ row: i + 1, error, column: EMPLOYEE_ERROR_COLUMN[error] })) : []));
      return { ok: true, created: r.data.summary.newCount, updated: r.data.summary.updateCount, refused: r.data.summary.errorCount, rows: refusedRows };
    }
    const r = await apiRequest<{ created?: number; updated?: number; invited?: number; namesKept?: number; errors?: string[] }>(
      `${API}/organizations/${orgId}/import/employees/commit`, { method: 'POST', headers, body: { rows } });
    if (!r.ok) return { ok: false, error: r.error };
    if (r.data.errors?.length && !r.data.created && !r.data.updated) return { ok: false, error: r.data.errors[0] };
    committed.current = { invited: r.data.invited ?? 0, namesKept: r.data.namesKept ?? 0 };
    return { ok: true, created: r.data.created ?? 0, updated: r.data.updated ?? 0 };
  }

  function employeesImported(created: number, updated: number) {
    setImportOpen(false);
    setPreviewRows(null);
    const notes = [t('importExport.employees.commitSuccess', { created: String(created), updated: String(updated) })];
    if (committed.current.invited) notes.push(t('importExport.invitedExisting', { count: committed.current.invited }));
    if (committed.current.namesKept) notes.push(t('importExport.namesKept', { count: committed.current.namesKept }));
    setImportSuccess(notes.join(' '));
  }

  return (
    <Box sx={{ width: '100%', py: 2 }}>
      <PageHeader
        title={t('importExport.title')}
        subtitle={t('importExport.subtitle')}
      />

      <Paper
        elevation={0}
        sx={{
          mt: 2.5,
          border: '1px solid',
          borderColor: 'divider',
          borderRadius: 2,
          overflow: 'hidden',
        }}
      >
        <Tabs
          value={activeTab}
          onChange={(_, next) => setActiveTab(next)}
          textColor="primary"
          indicatorColor="primary"
          sx={{
            px: 2,
            borderBottom: '1px solid',
            borderColor: 'divider',
            bgcolor: (th) => alpha(th.palette.background.paper, 0.6),
            '& .MuiTab-root': {
              minHeight: 48,
              textTransform: 'none',
              fontWeight: 600,
              fontSize: '0.875rem',
            },
          }}
        >
          <Tab
            icon={<PaymentsIcon fontSize="small" />}
            iconPosition="start"
            label={t('importExport.tabPayroll')}
          />
          <Tab
            icon={<PeopleIcon fontSize="small" />}
            iconPosition="start"
            label={t('importExport.tabEmployees')}
          />
        </Tabs>

        {/* ============================================================== */}
        {/* TAB 0: PAYROLL EXPORT (Abacus, Bexio, Excel, Generic CSV)       */}
        {/* ============================================================== */}
        {activeTab === 0 && (
          <Box sx={{ p: { xs: 2, sm: 3 } }}>
            <Box
              sx={{
                display: 'flex',
                alignItems: { xs: 'stretch', sm: 'center' },
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 2,
                mb: 3,
              }}
            >
              <TextField
                type="month"
                size="small"
                label={t('importExport.payroll.period')}
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                InputLabelProps={{ shrink: true }}
                sx={{ minWidth: 200 }}
              />

              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.25 }}>
                {countryFormats.includes('abacus') && (
                  <Button
                    variant="contained"
                    color="primary"
                    size="small"
                    startIcon={<DownloadIcon fontSize="small" />}
                    disabled={downloadingFormat !== null}
                    onClick={() =>
                      handleDownloadPayroll('abacus', 'abacus', `payroll_abacus_${selectedMonth}.csv`)
                    }
                    sx={{ fontWeight: 600 }}
                  >
                    {t('importExport.payroll.downloadAbacus')}
                  </Button>
                )}
                {countryFormats.includes('bexio') && (
                  <Button
                    variant="outlined"
                    size="small"
                    startIcon={<DownloadIcon fontSize="small" />}
                    disabled={downloadingFormat !== null}
                    onClick={() =>
                      handleDownloadPayroll('bexio', 'bexio', `payroll_bexio_${selectedMonth}.csv`)
                    }
                  >
                    {t('importExport.payroll.downloadBexio')}
                  </Button>
                )}
                <Button
                  variant="outlined"
                  size="small"
                  startIcon={<DownloadIcon fontSize="small" />}
                  disabled={downloadingFormat !== null}
                  onClick={() =>
                    handleDownloadPayroll('xlsx', 'xlsx', `payroll_${selectedMonth}.xlsx`)
                  }
                >
                  {t('importExport.payroll.downloadExcel')}
                </Button>
                <Button
                  variant="outlined"
                  size="small"
                  startIcon={<DownloadIcon fontSize="small" />}
                  disabled={downloadingFormat !== null}
                  onClick={() =>
                    handleDownloadPayroll('csv', 'csv', `payroll_summary_${selectedMonth}.csv`)
                  }
                >
                  {t('importExport.payroll.downloadGenericCsv')}
                </Button>
              </Box>
            </Box>

            {countryFormats.includes('abacus') && (
              <Alert severity="info" sx={{ mb: 2.5, borderRadius: 1.5, fontSize: '0.85rem' }}>
                {t('importExport.payroll.abacusHint')}
              </Alert>
            )}

            {payrollError && (
              <Alert severity="error" sx={{ mb: 2.5, borderRadius: 1.5 }}>
                {payrollError}
              </Alert>
            )}

            {payrollLoading && <LinearProgress sx={{ mb: 2, borderRadius: 1 }} />}

            <TableContainer
              component={Paper}
              variant="outlined"
              sx={{ borderRadius: 1.5, overflow: 'hidden' }}
            >
              <Table size="small" sx={{ minWidth: 800 }}>
                <TableHead>
                  <TableRow>
                    <TableCell sx={{ fontWeight: 700 }}>{t('importExport.payroll.colEmployee')}</TableCell>
                    <TableCell sx={{ fontWeight: 700 }}>{t('importExport.payroll.colPersonnelNr')}</TableCell>
                    <TableCell align="right" sx={{ fontWeight: 700 }}>{t('importExport.payroll.colTargetHours')}</TableCell>
                    <TableCell align="right" sx={{ fontWeight: 700 }}>{t('importExport.payroll.colActualHours')}</TableCell>
                    <TableCell align="right" sx={{ fontWeight: 700 }}>{t('importExport.payroll.colDeltaHours')}</TableCell>
                    <TableCell align="right" sx={{ fontWeight: 700 }}>{t('importExport.payroll.colOvertimeBalance')}</TableCell>
                    <TableCell align="right" sx={{ fontWeight: 700 }}>{t('importExport.payroll.colAdjustmentPayout')}</TableCell>
                    <TableCell align="right" sx={{ fontWeight: 700 }}>{t('importExport.payroll.colVacationDays')}</TableCell>
                    {payrollItems.map((item) => (
                      <TableCell key={item.key} align="right" sx={{ fontWeight: 700 }}>{t(item.caption)}</TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {payrollRows.length === 0 && !payrollLoading ? (
                    <TableRow>
                      <TableCell colSpan={8 + payrollItems.length} align="center" sx={{ py: 4, color: 'text.secondary' }}>
                        {t('importExport.payroll.noData')}
                      </TableCell>
                    </TableRow>
                  ) : (
                    payrollRows.map((row) => {
                      const targetMin = toMinutes(row.targetMinutes, row.targetHours);
                      const actualMin = toMinutes(row.actualMinutes, row.actualHours);
                      const deltaMin = toMinutes(row.deltaMinutes, row.deltaHours);
                      const overtimeBalMin = toMinutes(row.overtimeBalanceMinutes, row.overtimeBalanceHours);
                      const payoutMin = toMinutes(row.adjustmentMinutes, row.overtimePayoutHours ? -row.overtimePayoutHours : undefined);

                      const deltaColor =
                        deltaMin > 0
                          ? theme.palette.success.main
                          : deltaMin < 0
                            ? theme.palette.error.main
                            : 'inherit';

                      const vacationDays =
                        typeof row.vacationDaysTaken === 'number' && Number.isFinite(row.vacationDaysTaken)
                          ? row.vacationDaysTaken
                          : 0;

                      const empName = row.displayName || row.name || row.email;
                      const empDept = row.department || row.departmentName || '';

                      return (
                        <TableRow key={row.userId} hover>
                          <TableCell>
                            <Typography variant="body2" sx={{ fontWeight: 600 }}>
                              {empName}
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                              {row.email}
                              {empDept ? ` • ${empDept}` : ''}
                            </Typography>
                          </TableCell>
                          <TableCell sx={{ fontVariantNumeric: 'tabular-nums' }}>
                            {row.personnelNumber || '—'}
                          </TableCell>
                          <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                            {formatDurationMinutes(targetMin)}
                          </TableCell>
                          <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                            {formatDurationMinutes(actualMin)}
                          </TableCell>
                          <TableCell
                            align="right"
                            sx={{ fontVariantNumeric: 'tabular-nums', color: deltaColor, fontWeight: 600 }}
                          >
                            {formatSignedMinutes(deltaMin)}
                          </TableCell>
                          <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                            {formatSignedMinutes(overtimeBalMin)}
                          </TableCell>
                          <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                            {payoutMin !== 0 ? formatSignedMinutes(payoutMin) : '—'}
                          </TableCell>
                          <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                            {vacationDays.toLocaleString(regionalLocale(locale), {
                              maximumFractionDigits: 1,
                            })}
                          </TableCell>
                          {payrollItems.map((item) => {
                            const value = row.items?.[item.key];
                            const amount = value && Number.isFinite(value.amount) ? value.amount : 0;
                            return (
                              <TableCell key={item.key} align="right" sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
                                {value?.currency ?? ''} {formatMoney(amount, locale)}
                              </TableCell>
                            );
                          })}
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </TableContainer>
          </Box>
        )}

        {/* ============================================================== */}
        {/* TAB 1: BULK EMPLOYEE IMPORT                                    */}
        {/* ============================================================== */}
        {activeTab === 1 && (
          <Box sx={{ p: { xs: 2, sm: 3 }, display: 'grid', gap: 2 }}>
            <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: 2 }}>
              <Box sx={{ maxWidth: 650 }}>
                <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>{t('importExport.employees.title')}</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>{t('importExport.employees.description')}</Typography>
              </Box>
              <Button variant="contained" startIcon={<UploadIcon />} onClick={() => { setImportSuccess(null); setPreviewRows(null); setImportOpen(true); }}>
                {t('importExport.employees.open')}
              </Button>
            </Box>
            {importSuccess && <Alert severity="success" onClose={() => setImportSuccess(null)}>{importSuccess}</Alert>}
            {importOpen && (
              <ImportDialog
                title={t('importExport.employees.title')}
                hint={t('importExport.employees.description')}
                columns={employeeColumns}
                dateColumns={['startDate']}
                send={sendEmployees}
                errorText={employeeError}
                extra={(file, targets) => previewRows?.of === fileKey(file, targets) && previewRows.results.some((x) => x.status !== 'error') ? (
                  <Box>
                    <Typography variant="subtitle2" sx={{ mb: 0.5 }}>{t('importExport.employees.preview')}</Typography>
                    <TableContainer sx={{ maxHeight: 240 }}>
                      <Table size="small" stickyHeader>
                        <TableBody>
                          {previewRows.results.filter((x) => x.status !== 'error').map((x, i) => (
                            <TableRow key={i}>
                              <TableCell sx={{ width: 110 }}>
                                <Chip size="small" variant="outlined" color={x.status === 'new' ? 'success' : 'warning'}
                                  label={t(x.status === 'new' ? 'importExport.employees.statusNew' : 'importExport.employees.statusUpdate')} />
                              </TableCell>
                              <TableCell>{x.row.displayName || '—'}</TableCell>
                              <TableCell sx={{ color: 'text.secondary' }}>{x.row.email}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  </Box>
                ) : null}
                onClose={() => { setImportOpen(false); setPreviewRows(null); }}
                onImported={employeesImported}
              />
            )}
          </Box>
        )}
      </Paper>
    </Box>
  );
}
