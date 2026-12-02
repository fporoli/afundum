import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Alert, AlertTitle, Box, Stack, Typography } from '@mui/material';
import { Button } from './Button';
import { useI18n } from './i18n';
import { CopyDetailsButton, nowForDetails, webVersion } from './ApiErrorAlert';
import { errorDetails, isChunkLoadError, pageOf } from './errorText';

/** What the person sees instead of what crashed: what happened, "Reload" and "Copy details" for support. */
function CrashNotice({ error, whole, onRetry }: { error: unknown; whole: boolean; onRetry: () => void }) {
  const { t, locale } = useI18n();
  // A part of the app that could not be loaded is most likely from the version before a deploy: a reload fixes it.
  const outdated = isChunkLoadError(error);
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  const details = () => errorDetails(t, { message, page: pageOf(window.location.hash), time: nowForDetails(locale), version: webVersion() });
  const notice = (
    <Alert
      severity={outdated ? 'info' : 'error'}
      action={(
        <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
          {!outdated && !whole && <Button color="inherit" size="small" onClick={onRetry}>{t('errors.retry')}</Button>}
          <Button color="inherit" size="small" onClick={() => window.location.reload()}>{t('errors.reload')}</Button>
          {!outdated && <CopyDetailsButton text={details} />}
        </Stack>
      )}
    >
      <AlertTitle>{outdated ? t('errors.crash.outdatedTitle') : t('errors.crash.title')}</AlertTitle>
      <Typography variant="body2">{outdated ? t('errors.crash.outdatedBody') : t('errors.crash.body')}</Typography>
    </Alert>
  );
  if (!whole) return notice;
  return <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 2 }}><Box sx={{ maxWidth: 560 }}>{notice}</Box></Box>;
}

interface Props {
  children: ReactNode;
  /** The whole app (a page of its own) or one page (the navigation stays). */
  whole?: boolean;
  /** When it changes (another page), the crash is forgotten and the children render again. */
  resetKey?: string;
}

interface State {
  error: unknown;
  key: string | undefined;
}

/**
 * Catches what a component throws while it renders, so the screen never goes white: the page (App.tsx, around the
 * current page) or the whole app (main.tsx) shows CrashNotice instead; another page starts fresh. The message goes to
 * the console and into the copied details, never to the server.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, key: this.props.resetKey };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error: error ?? new Error('unknown') };
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.resetKey !== state.key ? { key: props.resetKey, error: null } : null;
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    // eslint-disable-next-line no-console
    console.error('Crash in', this.props.whole ? 'the app' : 'a page', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return <CrashNotice error={this.state.error} whole={!!this.props.whole} onRetry={() => this.setState({ error: null })} />;
    }
    return this.props.children;
  }
}
