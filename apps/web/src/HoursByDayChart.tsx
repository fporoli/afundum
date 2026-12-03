import { BarChart, BarPlot } from '@mui/x-charts/BarChart';
import { LinePlot, MarkPlot } from '@mui/x-charts/LineChart';
import { ResponsiveChartContainer } from '@mui/x-charts/ResponsiveChartContainer';
import { ChartsXAxis } from '@mui/x-charts/ChartsXAxis';
import { ChartsYAxis } from '@mui/x-charts/ChartsYAxis';
import { ChartsAxisHighlight } from '@mui/x-charts/ChartsAxisHighlight';
import { ChartsLegend } from '@mui/x-charts/ChartsLegend';
import { ChartsTooltip } from '@mui/x-charts/ChartsTooltip';
import { Typography, useTheme } from '@mui/material';
import { useI18n } from './i18n';
import { formatSignedMinutes, regionalLocale } from './localeFormat';
import { planDifference, type WorkDayBar } from './workDays';

/**
 * Hours by day as bars (project time, work time): one bar per day with time, a click on one picks that day (the page
 * then shows only its records). `weekdays`: labels with the weekday (a week, two weeks), else day and month.
 */
export function HoursByDayChart({ rows, weekdays, onPickDay }: {
  /** Per day ('YYYY-MM-DD') its minutes, oldest first (aggregate.ts `bucket(..., 'daily')`). */
  rows: { label: string; minutes: number }[];
  weekdays: boolean;
  onPickDay?: (day: string) => void;
}) {
  const { t, locale } = useI18n();
  const theme = useTheme();
  if (rows.length === 0) return <Typography variant="body2" color="text.secondary">{t('time.noEntries')}</Typography>;
  const data = rows.map((r) => {
    const [y, m, d] = r.label.split('-').map(Number);
    return {
      day: new Date(y, m - 1, d).toLocaleDateString(regionalLocale(locale), weekdays ? { weekday: 'short', day: 'numeric' } : { day: 'numeric', month: 'numeric' }),
      hours: Math.round((r.minutes / 60) * 100) / 100,
    };
  });
  return (
    <BarChart
      height={190}
      dataset={data}
      xAxis={[{ scaleType: 'band', dataKey: 'day' }]}
      yAxis={[{ min: 0, max: data.some((d) => d.hours > 0) ? undefined : 8 }]}
      series={[{ dataKey: 'hours', color: theme.palette.primary.main, valueFormatter: (v) => (v == null ? '' : `${v}h`) }]}
      margin={{ top: 12, right: 16, bottom: 28, left: 40 }}
      onItemClick={onPickDay ? (_, item) => { const row = rows[item.dataIndex]; if (row) onPickDay(row.label); } : undefined}
    />
  );
}

/**
 * The work time page's hours by day: every day of the range, stacked as attendance, approved absence and holiday,
 * in red what a past working day without any attendance is missing (workDays.ts), so gaps stand out, and a dashed
 * line at the day's plan: a full day reaches it, a shorter one stays below (flexitime, overtime used up), overtime
 * goes above; the tooltip says the difference. What a sick day does not credit (noOvertime) shows grey on top as
 * forfeited. A click on a day picks it.
 */
export function WorkDaysChart({ bars, weekdays, onPickDay }: {
  bars: WorkDayBar[];
  weekdays: boolean;
  onPickDay?: (day: string) => void;
}) {
  const { t, locale } = useI18n();
  const theme = useTheme();
  if (bars.length === 0) return <Typography variant="body2" color="text.secondary">{t('time.noEntries')}</Typography>;
  const data = bars.map((b) => {
    const [y, m, d] = b.date.split('-').map(Number);
    return {
      attended: b.attended, absence: b.absence, holiday: b.holiday, missing: b.missing, forfeited: b.forfeited, planned: b.planned,
      day: new Date(y, m - 1, d).toLocaleDateString(regionalLocale(locale), weekdays ? { weekday: 'short', day: 'numeric' } : { day: 'numeric', month: 'numeric' }),
    };
  });
  const fmt = (v: number | null) => (v ? `${v}h` : null);
  const planFmt = (v: number | null, { dataIndex }: { dataIndex: number }) => {
    if (!v) return null;
    const diff = planDifference(bars[dataIndex]);
    return diff === 0 ? `${v}h` : `${v}h (${formatSignedMinutes(diff)})`;
  };
  return (
    <ResponsiveChartContainer
      height={230}
      dataset={data}
      xAxis={[{ id: 'days', scaleType: 'band', dataKey: 'day' }]}
      yAxis={[{ id: 'hours', min: 0 }]}
      series={[
        { type: 'bar', dataKey: 'attended', label: t('workDays.attended'), stack: 'day', color: theme.palette.primary.main, valueFormatter: fmt },
        { type: 'bar', dataKey: 'absence', label: t('workDays.absence'), stack: 'day', color: theme.palette.warning.main, valueFormatter: fmt },
        { type: 'bar', dataKey: 'holiday', label: t('workDays.holiday'), stack: 'day', color: theme.palette.grey[500], valueFormatter: fmt },
        { type: 'bar', dataKey: 'missing', label: t('workDays.missing'), stack: 'day', color: theme.palette.error.main, valueFormatter: fmt },
        // Worked beyond the target on a sick day (noOvertime): shown, but not credited; in the legend only when there is some.
        ...(bars.some((b) => b.forfeited > 0)
          ? [{ type: 'bar' as const, dataKey: 'forfeited', label: t('workDays.forfeited'), stack: 'day', color: theme.palette.grey[400], valueFormatter: fmt }]
          : []),
        { type: 'line', dataKey: 'planned', label: t('workDays.planned'), color: theme.palette.text.secondary, valueFormatter: planFmt },
      ]}
      margin={{ top: 40, right: 16, bottom: 28, left: 40 }}
    >
      <BarPlot onItemClick={onPickDay ? (_, item) => { const bar = bars[item.dataIndex]; if (bar) onPickDay(bar.date); } : undefined} />
      <LinePlot sx={{ '& .MuiLineElement-root': { strokeDasharray: '5 4', strokeWidth: 1.5 } }} />
      <MarkPlot />
      <ChartsXAxis />
      <ChartsYAxis />
      <ChartsAxisHighlight x="band" />
      <ChartsLegend />
      <ChartsTooltip trigger="axis" />
    </ResponsiveChartContainer>
  );
}
