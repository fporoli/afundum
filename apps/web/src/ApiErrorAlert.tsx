import { useState, type ReactNode } from 'react';
import { Alert, Stack, type SxProps, type Theme } from '@mui/material';
import { Button } from './Button';
import { useI18n } from './i18n';
import { errorDetails, errorText, isServerError, pageOf } from './errorText';
import { regionalLocale } from './localeFormat';

/** Now, with seconds, in the app's locale: support looks for the moment in the log. */
export function nowForDetails(locale: string): string {
  return new Date().toLocaleString(regionalLocale(locale), { dateStyle: 'short', timeStyle: 'medium' });
}

/** The build the browser runs (AboutDialog shows the same). */
export function webVersion(): string | null {
  const release = import.meta.env.VITE_BUILD_RELEASE || '';
  const commit = import.meta.env.VITE_BUILD_COMMIT ? String(import.meta.env.VITE_BUILD_COMMIT).slice(0, 7) : '';
  return [release, commit && `(${commit})`].filter(Boolean).join(' ') || null;
}

/** Copies `text`; true when the browser let it. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** A "Copy details" button that says "Copied" for a moment. */
export function CopyDetailsButton({ text }: { text: () => string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <Button
      color="inherit"
      size="small"
      onClick={async () => {
        if (await copyText(text())) {
          setCopied(true);
          window.setTimeout(() => setCopied(false), 2000);
        }
      }}
    >
      {copied ? t('errors.copied') : t('errors.copyDetails')}
    </Button>
  );
}

export interface ApiErrorAlertProps {
  /** The error code (useApi's `error`, an ApiResult's `error`); nothing is shown without one. */
  error: string | null | undefined;
  /** The reference of a server error (useApi's `errorRef`, an ApiResult's `ref`). */
  errorRef?: string | null;
  /** The page's own sentence; else "That did not work: <errorText>". A server error's reference is added. */
  message?: ReactNode;
  /** "Try again" (useApi's `reload`). */
  onRetry?: () => void;
  onClose?: () => void;
  sx?: SxProps<Theme>;
}

/**
 * An API error as a person reads it (errorText.ts), with "Try again" when the page can, and for a server error its
 * reference and "Copy details" (reference, code, page, time, version) to pass on to support. In the plugin contract.
 */
export function ApiErrorAlert({ error, errorRef, message, onRetry, onClose, sx }: ApiErrorAlertProps) {
  const { t, locale } = useI18n();
  if (!error) return null;
  const source = { error, ref: errorRef ?? undefined };
  const ref = errorRef && isServerError(error) ? errorRef : null;
  const text = message ?? t('errors.failed', { error: errorText(t, source) });
  const details = () => errorDetails(t, {
    ref, code: error, page: pageOf(window.location.hash), time: nowForDetails(locale), version: webVersion(),
  });
  return (
    <Alert
      severity="error"
      onClose={onClose}
      sx={sx}
      action={(onRetry || ref) ? (
        <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
          {onRetry && <Button color="inherit" size="small" onClick={onRetry}>{t('errors.retry')}</Button>}
          {ref && <CopyDetailsButton text={details} />}
        </Stack>
      ) : undefined}
    >
      {text}
      {message && ref && !(typeof message === 'string' && message.includes(ref)) ? ` ${t('errors.reference', { ref })}` : null}
    </Alert>
  );
}
