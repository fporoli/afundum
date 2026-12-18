import { useState } from 'react';
import { BarChart } from '@mui/x-charts/BarChart';
import { Box, Paper, Stack, Table, TableBody, TableCell, TableHead, TableRow, ToggleButton, ToggleButtonGroup, Typography, useTheme } from '@mui/material';
import { ApiErrorAlert } from './ApiErrorAlert';
import { useI18n } from './i18n';
import { formatLocaleNumber, regionalLocale } from './localeFormat';
import { useApi } from './useApi';

type Range = '30d' | '12m';

interface ViewsReport {
  range: Range;
  /** Each day (`YYYY-MM-DD`) or month (`YYYY-MM`) of the range, oldest first. */
  buckets: { label: string; views: number }[];
  total: number;
  before: number;
  pages: { path: string; views: number }[];
}

/**
 * The website's visitor counts (website-views.service.ts, docs/dev/FEATURES.md "Website"): the views of the last 30
 * days by day or of the last 12 months by month as bars, the total against the range before, the most viewed pages.
 * Counted on the server without cookies and without anything of the visitor; loaded when the page opens.
 */
export function WebsiteViews({ base, authHeaders, titles }: {
  /** The website's API address (`…/organizations/:orgId/website`). */
  base: string;
  authHeaders: () => Promise<Record<string, string>>;
  /** The live pages' titles by path ('' the home page). */
  titles: Map<string, string>;
}) {
  const { t, locale } = useI18n();
  const theme = useTheme();
  const [range, setRange] = useState<Range>('30d');
  const { data, error, errorRef, reload, clearError } = useApi<ViewsReport>(`${base}/views?range=${range}`, authHeaders);
  const region = regionalLocale(locale);
  const label = (b: string) => {
    const [y, m, d] = b.split('-').map(Number);
    return d
      ? new Date(y, m - 1, d).toLocaleDateString(region, { day: 'numeric', month: 'numeric' })
      : new Date(y, m - 1, 1).toLocaleDateString(region, { month: 'short', year: '2-digit' });
  };
  const report = data && data.range === range ? data : null;
  const change = report && report.before > 0 ? Math.round(((report.total - report.before) / report.before) * 100) : null;
  return (
    <Paper sx={{ p: 2 }}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'flex-start' }} justifyContent="space-between">
        <Box>
          <Typography variant="h6">{t('website.views.title')}</Typography>
          <Typography variant="body2" color="text.secondary">{t('website.views.hint')}</Typography>
        </Box>
        <ToggleButtonGroup value={range} exclusive size="small" onChange={(_, v: Range | null) => v && setRange(v)} sx={{ flexShrink: 0 }}>
          <ToggleButton value="30d">{t('website.views.days')}</ToggleButton>
          <ToggleButton value="12m">{t('website.views.months')}</ToggleButton>
        </ToggleButtonGroup>
      </Stack>
      <ApiErrorAlert error={error} errorRef={errorRef} onRetry={() => void reload()} onClose={clearError} />
      {report && (
        report.total === 0 && report.before === 0 ? (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>{t('website.views.none')}</Typography>
        ) : (
          <>
            <Stack direction="row" spacing={2} alignItems="baseline" sx={{ mt: 2 }}>
              <Typography variant="h4" component="p">{formatLocaleNumber(report.total, locale)}</Typography>
              <Typography variant="body2" color="text.secondary">
                {t(range === '30d' ? 'website.views.totalDays' : 'website.views.totalMonths')}
                {change !== null && ` · ${t(range === '30d' ? 'website.views.vsDays' : 'website.views.vsMonths', { change: `${change > 0 ? '+' : ''}${change}%` })}`}
              </Typography>
            </Stack>
            <BarChart
              height={200}
              dataset={report.buckets.map((b) => ({ label: label(b.label), views: b.views }))}
              xAxis={[{ scaleType: 'band', dataKey: 'label' }]}
              yAxis={[{ min: 0, tickMinStep: 1 }]}
              series={[{ dataKey: 'views', label: t('website.views.count'), color: theme.palette.primary.main, valueFormatter: (v) => (v == null ? '' : formatLocaleNumber(v, locale)) }]}
              slotProps={{ legend: { hidden: true } }}
              borderRadius={4}
              margin={{ top: 12, right: 8, bottom: 28, left: 44 }}
            />
            {report.pages.length > 0 && (
              <Table size="small" aria-label={t('website.views.pages')}>
                <TableHead>
                  <TableRow>
                    <TableCell>{t('website.views.page')}</TableCell>
                    <TableCell align="right">{t('website.views.count')}</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {report.pages.map((p) => (
                    <TableRow key={p.path}>
                      <TableCell>
                        {titles.get(p.path) ?? (p.path === '' ? t('website.page.home') : '')}
                        <Typography component="span" variant="body2" color="text.secondary" sx={{ ml: 1, fontFamily: 'monospace' }}>/{p.path}</Typography>
                      </TableCell>
                      <TableCell align="right">{formatLocaleNumber(p.views, locale)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </>
        )
      )}
    </Paper>
  );
}
