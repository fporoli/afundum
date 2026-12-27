import { useEffect, useState, type ReactNode } from 'react';
import { Box, Checkbox, FormControl, FormControlLabel, FormHelperText, MenuItem, TextField, Tooltip, Typography } from '@mui/material';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import { DateTimePicker } from '@mui/x-date-pickers/DateTimePicker';
import { deDE, enUS, frFR, itIT } from '@mui/x-date-pickers/locales';
import dayjs, { type Dayjs } from 'dayjs';
import 'dayjs/locale/de';
import 'dayjs/locale/de-at';
import 'dayjs/locale/de-ch';
import 'dayjs/locale/fr';
import 'dayjs/locale/fr-ch';
import 'dayjs/locale/it';
import 'dayjs/locale/it-ch';
import enGb from 'dayjs/locale/en-gb';
import { WIDTH_PX, formFields, resolveText, type FieldDef, type ResolvedField, type ResolvedForm } from '@apensum/shared/fields';
import { useI18n, type Locale, type TFunction } from './i18n';
import { useFieldDesign } from './designMode';
import { useFormatPlace } from './useFormatPlace';
import { PlaceField, type PlacePatch } from './PlaceField';
import { formatLocaleDate, formatLocaleDateTime, formatLocaleNumber, parseLocaleNumber } from './localeFormat';
import { countryValidator, packText } from '@apensum/shared/country';

export interface FieldOption {
  value: string;
  label: string;
}

const PICKER_TEXTS: Record<Locale, typeof enUS> = { en: enUS, de: deDE, fr: frFR, it: itIT };

// Dates in pickers follow the language as the organization's country writes it, like localeFormat.ts regionalLocale.
// dayjs has no Swiss English: British English with Swiss date and time formats (17.11.2026, 14:05).
dayjs.locale(
  { ...enGb, name: 'en-ch', formats: { LT: 'HH:mm', LTS: 'HH:mm:ss', L: 'DD.MM.YYYY', LL: 'D MMMM YYYY', LLL: 'D MMMM YYYY HH:mm', LLLL: 'dddd, D MMMM YYYY HH:mm' } },
  undefined,
  true,
);
/** The dayjs locale of a language in a country: its own where dayjs has it (de-ch, de-at), else the language's. */
export function pickerLocale(lang: Locale, country: string): string {
  const own = `${lang}-${country.toLowerCase()}`;
  if (own === 'en-ch' || own === 'en-us' || dayjs.Ls[own]) return own === 'en-us' ? 'en' : own;
  return lang === 'en' ? 'en-gb' : lang;
}

/** Date pickers in the app's language as the organization's country writes it (date order, month names, button texts). Wrap the app once. */
export function DatePickerLocalization({ children }: { children: ReactNode }) {
  const { locale } = useI18n();
  const { country } = useFormatPlace();
  return (
    <LocalizationProvider
      dateAdapter={AdapterDayjs}
      adapterLocale={pickerLocale(locale, country)}
      localeText={PICKER_TEXTS[locale].components.MuiLocalizationProvider.defaultProps.localeText}
    >
      {children}
    </LocalizationProvider>
  );
}

function widthSx(field: FieldDef) {
  // On a phone every field takes its own full row; from `sm` up, fields sit side by side at their width.
  return field.width === 'full' ? { flexBasis: '100%' } : { minWidth: WIDTH_PX[field.width], flexBasis: { xs: '100%', sm: 'auto' } };
}

function isEmpty(value: unknown): boolean {
  return value === undefined || value === null || value === '';
}

/** How a stored value reads in the user's language. */
function displayValue(field: FieldDef, value: unknown, locale: string, options: FieldOption[] | undefined, yes: string, no: string): string {
  if (field.type === 'checkbox') return value === true ? yes : no;
  if (isEmpty(value)) return '';
  switch (field.type) {
    case 'number':
      return typeof value === 'number' ? formatLocaleNumber(value, locale) : String(value);
    case 'date':
      return formatLocaleDate(String(value), locale);
    case 'datetime':
      return formatLocaleDateTime(String(value), locale);
    case 'select':
      return options?.find((o) => o.value === value)?.label ?? String(value);
    default:
      return String(value);
  }
}

/** The message for a failed validation rule (`FieldError.rule`), in the user's language. */
export function fieldErrorText(field: ResolvedField, rule: string, locale: string, t: TFunction): string {
  if (rule === 'pattern') return resolveText(field.texts.patternMessage, undefined, locale, t) || t('validation.pattern');
  const bound = (b: number | string | undefined) =>
    b === undefined ? '' : typeof b === 'number' ? formatLocaleNumber(b, locale) : formatLocaleDate(b, locale);
  // A country pack's validator (postcode:CH, ssn:DE, …) brings its own message.
  const own = countryValidator(rule);
  if (own) return packText(own.error, locale);
  return t(`validation.${rule}`, { min: bound(field.min), max: bound(field.max) });
}

/**
 * A number entry that accepts the user's way of writing numbers (`12,50`, `1'234.50`) and hands
 * back a JS number, `null` when emptied. Shows the formatted value while not focused.
 */
function NumberEntry({ field, label, value, onChange, placeholder, error, disabled }: {
  field: FieldDef;
  label: string;
  value: unknown;
  onChange: (v: number | null) => void;
  placeholder?: string;
  error?: string;
  disabled?: boolean;
}) {
  const { t, locale } = useI18n();
  const formatted = typeof value === 'number' ? formatLocaleNumber(value, locale) : '';
  const [text, setText] = useState(formatted);
  const [focused, setFocused] = useState(false);
  const parsed = parseLocaleNumber(text, locale);
  const invalid = parsed === undefined;

  useEffect(() => {
    if (!focused) setText(formatted);
  }, [formatted, focused]);

  return (
    <TextField
      size="small"
      label={label}
      placeholder={placeholder}
      required={field.required}
      disabled={disabled}
      value={focused ? text : formatted}
      onFocus={() => {
        setText(formatted);
        setFocused(true);
      }}
      onBlur={() => setFocused(false)}
      onChange={(e) => {
        setText(e.target.value);
        const next = parseLocaleNumber(e.target.value, locale);
        if (next !== undefined) onChange(next);
      }}
      error={(focused && invalid) || !!error}
      helperText={focused && invalid ? t('fields.invalidNumber') : error}
      slotProps={{ htmlInput: { inputMode: 'decimal' } }}
      sx={widthSx(field)}
    />
  );
}

export interface ConfigFieldProps {
  field: ResolvedField;
  value: unknown;
  editing: boolean;
  onChange: (value: unknown) => void;
  /** Options for a `select` field. */
  options?: FieldOption[];
  /** Failed validation rule, shown under the entry. */
  error?: string;
  /** Shown as an entry but not changeable right now (e.g. a sub-choice before its parent). */
  disabled?: boolean;
  /** The caption here instead of the dictionary's (e.g. the country pack's region label); the organization's own text still wins. */
  caption?: string;
  /** The entry is an address's postcode or place: suggestions, and the other one filled in with it. */
  place?: { part: 'zip' | 'city'; zip: string; city: string; country: string; onChange: (patch: PlacePatch) => void };
}

/** One configurable field: read-only text when not editing, the right entry for its type when editing. */
export function ConfigField({ field, value, editing, onChange, options, error, disabled, caption, place }: ConfigFieldProps) {
  const { t, locale } = useI18n();
  const label = field.texts.caption?.[locale] || caption || resolveText(field.texts.caption, field.caption, locale, t);
  const placeholderText = resolveText(field.texts.placeholder, field.placeholder, locale, t);
  const placeholder = placeholderText || undefined;
  const tooltip = resolveText(field.texts.tooltip, field.tooltip, locale, t);
  const errorText = error ? fieldErrorText(field, error, locale, t) : undefined;
  let content: ReactNode;

  if (!editing || field.readOnly) {
    const shown = displayValue(field, value, locale, options, t('common.yes'), t('common.no'));
    const missingRequired = !shown && !!field.required;
    content = (
      <Box sx={widthSx(field)}>
        <Typography variant="caption" color="text.secondary" display="block">{label}</Typography>
        {shown ? (
          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{shown}</Typography>
        ) : missingRequired ? (
          <Tooltip title={t('fields.requiredMissing')}>
            <Typography
              variant="body2"
              component="span"
              sx={{
                display: 'inline-block',
                px: 0.75,
                py: 0.1,
                borderRadius: 1,
                bgcolor: (th) => (th.palette.mode === 'dark' ? 'rgba(245, 158, 11, 0.18)' : 'rgba(245, 158, 11, 0.16)'),
                color: 'warning.main',
                fontWeight: 600,
              }}
            >
              —
            </Typography>
          </Tooltip>
        ) : (
          <Typography variant="body2" color="text.disabled">—</Typography>
        )}
      </Box>
    );
  } else {
    switch (field.type) {
      case 'checkbox':
        content = (
          <FormControl error={!!errorText} sx={widthSx(field)}>
            <FormControlLabel
              control={<Checkbox size="small" checked={value === true} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />}
              label={label}
            />
            {errorText && <FormHelperText>{errorText}</FormHelperText>}
          </FormControl>
        );
        break;
      case 'number':
        content = <NumberEntry field={field} label={label} value={value} onChange={onChange} placeholder={placeholder} error={errorText} disabled={disabled} />;
        break;
      case 'date':
        content = (
          <DatePicker
            label={label}
            disabled={disabled}
            value={isEmpty(value) ? null : dayjs(String(value))}
            onChange={(d: Dayjs | null) => onChange(d && d.isValid() ? d.format('YYYY-MM-DD') : '')}
            slotProps={{ textField: { size: 'small', required: field.required, error: !!errorText, helperText: errorText, sx: widthSx(field) } }}
          />
        );
        break;
      case 'datetime':
        content = (
          <DateTimePicker
            label={label}
            disabled={disabled}
            value={isEmpty(value) ? null : dayjs(String(value))}
            onChange={(d: Dayjs | null) => onChange(d && d.isValid() ? d.toISOString() : '')}
            slotProps={{ textField: { size: 'small', required: field.required, error: !!errorText, helperText: errorText, sx: widthSx(field) } }}
          />
        );
        break;
      case 'select':
        content = (
          <TextField
            select
            size="small"
            label={label}
            required={field.required}
            disabled={disabled}
            value={isEmpty(value) ? '' : String(value)}
            onChange={(e) => onChange(e.target.value)}
            error={!!errorText}
            helperText={errorText}
            sx={widthSx(field)}
          >
            <MenuItem value=""><em>{t('common.none')}</em></MenuItem>
            {(options ?? []).map((o) => (<MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>))}
          </TextField>
        );
        break;
      default: {
        const rows = field.height ?? 1;
        if (place && rows === 1) {
          content = (
            <PlaceField {...place} size="small" label={label} placeholder={placeholder} required={field.required} disabled={disabled}
              error={!!errorText} helperText={errorText} sx={widthSx(field)} />
          );
          break;
        }
        content = (
          <TextField
            size="small"
            label={label}
            placeholder={placeholder}
            required={field.required}
            disabled={disabled}
            value={isEmpty(value) ? '' : String(value)}
            onChange={(e) => onChange(e.target.value)}
            multiline={rows > 1}
            minRows={rows > 1 ? rows : undefined}
            error={!!errorText}
            helperText={errorText}
            sx={widthSx(field)}
          />
        );
      }
    }
  }

  if (!tooltip) return <>{content}</>;
  return (
    <Tooltip title={tooltip} placement="top-start">
      <Box component="span" sx={{ display: 'inline-flex', ...(field.width === 'full' ? { flexBasis: '100%' } : {}) }}>{content}</Box>
    </Tooltip>
  );
}

export interface ConfigFieldGroupProps {
  form: ResolvedForm;
  group: string;
  values: Record<string, unknown>;
  editing: boolean;
  onChange: (key: string, value: unknown) => void;
  /** Option lists for `select` fields, by `FieldDef.options` name. */
  options?: Record<string, FieldOption[]>;
  /** Failed validation rule per field key. */
  errors?: Record<string, string>;
  /** Fields shown read-only even while editing (e.g. HR-only fields in a change request). */
  readOnlyKeys?: readonly string[];
  /** Fields shown as disabled entries while editing. */
  disabledKeys?: readonly string[];
  /** Fields left out for now (e.g. a subproject list when the project has none); still shown while designing. */
  hiddenKeys?: readonly string[];
  /** Extra content placed right after a field (by key), e.g. a checkbox that belongs to it. */
  after?: Readonly<Record<string, ReactNode>>;
  /** Captions by field key instead of the dictionary's (e.g. the address's region as its country calls it). */
  captions?: Readonly<Record<string, string>>;
  /** The group holds an address: the keys of its postcode and place, its country, and both set at once. */
  address?: { zip: string; city: string; country: string; onChange: (patch: Record<string, string>) => void };
}

/** The group's title from the template, else the dictionary. */
export function useGroupTitle(form: ResolvedForm, group: string): string {
  const { t, locale } = useI18n();
  const def = form.groups.find((g) => g.key === group);
  return def ? resolveText(def.texts.caption, def.caption, locale, t) : group;
}

/** A group's visible fields in their configured order, wrapping like the hand-written forms did. */
export function ConfigFieldGroup({ form, group, values, editing, onChange, options, errors, readOnlyKeys, disabledKeys, hiddenKeys, after, captions, address }: ConfigFieldGroupProps) {
  const placeOf = (key: string): ConfigFieldProps['place'] => {
    if (!address || (key !== address.zip && key !== address.city)) return undefined;
    // The other one may be read-only here (a change request's): then only this one is set.
    const open = (k: string) => k === key || (fields.some((f) => f.key === k && !f.readOnly) && !readOnlyKeys?.includes(k) && !disabledKeys?.includes(k));
    return {
      part: key === address.zip ? 'zip' : 'city', zip: String(values[address.zip] ?? ''), city: String(values[address.city] ?? ''), country: address.country,
      onChange: (patch) => address.onChange(Object.fromEntries(([[address.zip, patch.zip], [address.city, patch.city]] as const)
        .filter((x): x is [string, string] => x[1] !== undefined && open(x[0])))),
    };
  };
  const design = useFieldDesign();
  // While designing, hidden and retired fields stay visible (faded) so they can be selected.
  const fields = formFields(form, group).filter((f) => design || (!f.hidden && !f.retired && !hiddenKeys?.includes(f.key)));
  return (
    <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'flex-start' }}>
      {fields.map((field) => {
        const entry = (
          <ConfigField
            field={field}
            value={values[field.key]}
            editing={editing && !readOnlyKeys?.includes(field.key)}
            onChange={(v) => onChange(field.key, v)}
            options={field.options ? options?.[field.options] : undefined}
            error={errors?.[field.key]}
            disabled={disabledKeys?.includes(field.key)}
            caption={captions?.[field.key]}
            place={placeOf(field.key)}
          />
        );
        return (
          <Box key={field.key} sx={{ display: 'contents' }}>
            {field.newRow && <Box sx={{ flexBasis: '100%', height: 0 }} />}
            {design ? (
              <Box
                role="button"
                tabIndex={0}
                aria-pressed={design.selected === field.key}
                onClickCapture={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  design.select(field.key);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') design.select(field.key);
                }}
                sx={{
                  display: 'inline-flex',
                  p: 0.5,
                  m: -0.5,
                  cursor: 'pointer',
                  borderRadius: 1,
                  outline: design.selected === field.key ? '2px solid' : '1px dashed',
                  outlineColor: design.selected === field.key ? 'primary.main' : 'divider',
                  opacity: field.hidden || field.retired ? 0.4 : 1,
                  ...(field.width === 'full' ? { flexBasis: '100%' } : {}),
                  '& *': { pointerEvents: 'none' },
                }}
              >
                {entry}
              </Box>
            ) : (
              entry
            )}
            {after?.[field.key]}
          </Box>
        );
      })}
    </Box>
  );
}

/**
 * A date field with the app's date picker (Swiss formats, from DatePickerLocalization): value and onChange are ISO
 * dates (`YYYY-MM-DD`), '' when empty. For hand-written forms; configured forms use ConfigField.
 */
export function DateInput({ label, value, onChange, required, helperText, error, disabled, clearable = true, fullWidth, sx }: {
  label: string;
  value: string | null | undefined;
  onChange: (iso: string) => void;
  required?: boolean;
  helperText?: ReactNode;
  error?: boolean;
  disabled?: boolean;
  /** Offer the clear (×) button; off for a date that must always have a value. */
  clearable?: boolean;
  fullWidth?: boolean;
  sx?: object;
}) {
  return (
    <DatePicker
      label={label}
      disabled={disabled}
      value={value ? dayjs(value) : null}
      onChange={(d: Dayjs | null) => onChange(d && d.isValid() ? d.format('YYYY-MM-DD') : '')}
      slotProps={{ field: { clearable }, textField: { size: 'small', required, error, helperText, fullWidth, sx } }}
    />
  );
}
