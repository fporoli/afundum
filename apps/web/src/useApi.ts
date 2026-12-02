import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest, type ApiResult } from './apiRequest';
import { useLive } from './liveEvents';

export interface UseApiOptions {
  /** Load again every so many milliseconds while the page is open (e.g. presence that changes during the day). */
  refreshMs?: number;
  /**
   * Load again when something about these tables changed for the signed-in person (a push, liveEvents.ts), e.g.
   * `['expense_reports']`; `true`: on every push. After the connection came back it loads again in any case.
   */
  live?: true | readonly string[];
}

export interface UseApi<T> {
  /** The last answer that arrived; kept while a reload runs, so the page does not flicker. */
  data: T | null;
  /** The error code of the last load (the API's `error`, or `cannot-reach-api` / `bad-response` / `http-<status>`). */
  error: string | null;
  /** The reference of a server error (`server-error`), to quote to support; else null. */
  errorRef: string | null;
  /** True until the first answer, and while `reload` runs. */
  loading: boolean;
  reload: () => Promise<ApiResult<T> | null>;
  /** Hides the error (the page's Alert onClose); the next failed load shows it again. */
  clearError: () => void;
}

/**
 * Loads `url` (null = nothing to load yet) with the caller's headers, again whenever the url changes, and on
 * `reload` (after the page changed something). An answer that arrives after a newer request, or after the page
 * left, is dropped. New pages use this instead of their own fetch/useEffect/loading/error state (CLAUDE.md).
 */
export function useApi<T>(url: string | null, authHeaders: () => Promise<Record<string, string>>, options: UseApiOptions = {}): UseApi<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorRef, setErrorRef] = useState<string | null>(null);
  const [loading, setLoading] = useState(url !== null);
  const latest = useRef(0);
  // The headers function may be a new one on every render; the latest is used, without reloading for it.
  const headersRef = useRef(authHeaders);
  headersRef.current = authHeaders;

  const reload = useCallback(async () => {
    if (url === null) return null;
    const call = ++latest.current;
    setLoading(true);
    const result = await apiRequest<T>(url, { headers: await headersRef.current() });
    if (call !== latest.current) return null;
    if (result.ok) {
      setData(result.data);
      setError(null);
      setErrorRef(null);
    } else {
      setError(result.error);
      setErrorRef(result.ref ?? null);
    }
    setLoading(false);
    return result;
  }, [url]);

  useEffect(() => {
    setData(null);
    void reload();
    const timer = options.refreshMs ? window.setInterval(() => void reload(), options.refreshMs) : undefined;
    return () => {
      latest.current++;
      if (timer) window.clearInterval(timer);
    };
  }, [reload, options.refreshMs]);

  useLive(() => void reload(), options.live ?? null);
  const clearError = useCallback(() => { setError(null); setErrorRef(null); }, []);
  return { data, error, errorRef, loading, reload, clearError };
}
