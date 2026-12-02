import { useEffect, useRef, useState } from 'react';
import { Alert, CircularProgress, Snackbar } from '@mui/material';
import { useT } from './i18n';
import { publishLive } from './liveEvents';
import { PROBE_EVERY_MS, reportBack, resetOverlayShown, subscribeConnection } from './connection';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

/** Whether the API answers `GET health` (public, also in offline mode) within a few seconds. */
async function apiAnswers(): Promise<boolean> {
  try {
    const res = await fetch(`${API}/health`, { cache: 'no-store', signal: AbortSignal.timeout(4000) });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * While the API is away (a deploy restarts it for a few seconds, the network drops), a bar at the top says so
 * instead of every page showing its own error; once the API answers again it says so briefly, the open lists load
 * again (a `resync`, liveEvents.ts) and UpdateNotice looks for a new version. It never reloads the page and never
 * repeats a failed save: that one keeps its error and its input (connection.ts says when to ask).
 */
export default function ConnectionNotice() {
  const t = useT();
  const [down, setDown] = useState(false);
  const [back, setBack] = useState(false);
  const [overlay, setOverlay] = useState(resetOverlayShown());
  const probing = useRef(false);
  const stopped = useRef(false);

  useEffect(() => {
    stopped.current = false;
    // Asks until the API answers; shows the bar only once a question went unanswered (a single failed call
    // with the API there, e.g. a dropped socket on a train, shows nothing).
    async function probe() {
      if (probing.current) return;
      probing.current = true;
      let wasDown = false;
      try {
        while (!stopped.current && !(await apiAnswers())) {
          if (!wasDown) {
            wasDown = true;
            setBack(false);
            setDown(true);
          }
          await new Promise((resolve) => setTimeout(resolve, PROBE_EVERY_MS));
        }
      } finally {
        probing.current = false;
      }
      if (!wasDown || stopped.current) return;
      setDown(false);
      setBack(true);
      publishLive({ sourceTable: null, sourceId: null, resync: true });
      reportBack();
    }
    const off = subscribeConnection((event) => {
      if (event === 'unreachable') void probe();
      if (event === 'overlay') setOverlay(resetOverlayShown());
    });
    return () => {
      stopped.current = true;
      off();
    };
  }, []);

  return (
    <>
      <Snackbar open={down && !overlay} anchorOrigin={{ vertical: 'top', horizontal: 'center' }}>
        <Alert severity="warning" variant="filled" icon={<CircularProgress size={18} color="inherit" />} role="status" aria-live="polite">
          {t('connection.lost')}
        </Alert>
      </Snackbar>
      <Snackbar open={back && !overlay} autoHideDuration={3000} onClose={() => setBack(false)} anchorOrigin={{ vertical: 'top', horizontal: 'center' }}>
        <Alert severity="success" variant="filled" onClose={() => setBack(false)} role="status">
          {t('connection.back')}
        </Alert>
      </Snackbar>
    </>
  );
}
