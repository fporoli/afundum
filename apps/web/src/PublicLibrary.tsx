import { useEffect, useState } from 'react';
import { Alert, Box, Container, LinearProgress, Link, List, ListItem, ListItemIcon, ListItemText, Paper, Stack, Typography } from '@mui/material';
import { useI18n } from './i18n';
import { DownloadIcon, PublicIcon } from './icons';
import { formatFileSize } from './localeFormat';
import { apiRequest } from './apiRequest';
import { errorText } from './errorText';

const API = import.meta.env.VITE_API_URL ?? 'http://localhost:8001/api/v1';

interface PublicFolder { id: string; name: string; files: { id: string; name: string; mimeType: string; sizeBytes: number }[] }

/**
 * An organization's public library folders without signing in (`#/library/<slug>`, public-library.controller.ts):
 * its name, the folders and their files to download, e.g. a club's statutes and forms.
 */
export default function PublicLibrary({ slug }: { slug: string }) {
  const { t, locale } = useI18n();
  const [data, setData] = useState<{ name: string; folders: PublicFolder[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void apiRequest<{ ok: true; name: string; folders: PublicFolder[] }>(`${API}/public/library/${encodeURIComponent(slug)}`).then((res) => {
      if (!live) return;
      if (res.ok) setData(res.data);
      else setError(res.error === 'not-found' ? t('library.public.notFound') : errorText(t, res));
    });
    return () => {
      live = false;
    };
  }, [slug, t]);

  const files = data?.folders.flatMap((f) => f.files) ?? [];

  return (
    <Container maxWidth="md" sx={{ py: 4 }}>
      <Stack spacing={2}>
        <Stack direction="row" spacing={1} alignItems="center">
          <PublicIcon color="primary" />
          <Typography variant="h5" component="h1">{data ? data.name : t('library.title')}</Typography>
        </Stack>
        {error && <Alert severity="warning">{error}</Alert>}
        {!data && !error && <LinearProgress />}
        {data && files.length === 0 && <Typography color="text.secondary">{t('library.public.none')}</Typography>}
        {data?.folders.filter((f) => f.files.length > 0).map((f) => (
          <Paper key={f.id} sx={{ p: 2 }}>
            <Typography variant="h6" component="h2">{f.name}</Typography>
            <List dense>
              {f.files.map((x) => (
                <ListItem key={x.id} disableGutters>
                  <ListItemIcon sx={{ minWidth: 32 }}><DownloadIcon fontSize="small" /></ListItemIcon>
                  <ListItemText
                    primary={<Link href={`${API}/public/library/${encodeURIComponent(slug)}/files/${x.id}`} underline="hover">{x.name}</Link>}
                    secondary={formatFileSize(x.sizeBytes, locale)}
                  />
                </ListItem>
              ))}
            </List>
          </Paper>
        ))}
        <Box />
      </Stack>
    </Container>
  );
}
