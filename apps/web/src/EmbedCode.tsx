import { useState } from 'react';
import { Box, IconButton, TextField, Tooltip, Typography } from '@mui/material';
import { useI18n } from './i18n';
import { ContentCopyIcon } from './icons';
import { embedCode } from './embedSnippet';

/** A piece's embed code, with a button that copies it. */
export function EmbedCode({ label, hint, src, title, height }: { label: string; hint?: string; src: string; title: string; height: number }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const code = embedCode(src, title, height);
  return (
    <Box sx={{ display: 'grid', gap: 0.5 }}>
      <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
        <TextField label={label} value={code} size="small" fullWidth multiline maxRows={3}
          slotProps={{ htmlInput: { readOnly: true, spellCheck: false, style: { fontFamily: 'monospace', fontSize: 12 } } }}
          onFocus={(e) => e.target.select()} />
        <Tooltip title={copied ? t('website.embed.copied') : t('website.embed.copy')}>
          <IconButton aria-label={t('website.embed.copy')} onClick={() => void navigator.clipboard.writeText(code).then(() => setCopied(true), () => setCopied(false))}>
            <ContentCopyIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Box>
      {hint && <Typography variant="caption" color="text.secondary">{hint}</Typography>}
    </Box>
  );
}
