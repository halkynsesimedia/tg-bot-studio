import { Stack, Typography, Chip, Box, Alert } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { type Variant, prepare } from './draft';
import { keyboardRows } from '../../../../../server/modules/broadcast/announcement';
import { uploadFileUrl } from '../../../services/upload';

export function Review({ variant: v, label }: { variant: Variant; label?: string }) {
  const { t } = useTranslation();
  const data = prepare(v).data;
  if (!data) return null;
  const { extra, keys } = data.content;
  return (
    <Stack
      spacing={1}
      sx={{ p: 1.75, bgcolor: 'action.hover', borderRadius: 2, overflowWrap: 'anywhere' }}
    >
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        {label && <Chip color="primary" size="small" label={label} />}
        <Typography variant="subtitle2">
          {t('announce.' + v.mode, { defaultValue: t('support.kind.' + v.mode) })}
        </Typography>
        {v.messageText && (
          <Chip size="small" label={t('announce.' + v.format, { defaultValue: v.format })} />
        )}
        {v.silent && <Chip size="small" label={t('support.silent')} />}
        {v.protect && <Chip size="small" label={t('announce.protect')} />}
        {v.spoiler && <Chip size="small" label={t('support.spoiler')} />}
        {v.above && <Chip size="small" label={t('announce.above')} />}
        {v.keyboard !== 'inline' && <Chip size="small" label={t('announce.' + v.keyboard)} />}
        {v.effect && <Chip size="small" label={t('announce.effect') + ' · ' + v.effect} />}
        {v.preview !== 'auto' && (
          <Chip
            size="small"
            label={t('announce.preview') + ' · ' + t('announce.preview_' + v.preview)}
          />
        )}
      </Stack>
      {extra &&
        Object.entries(extra).map(([k, x]) =>
          k === 'kind' || x === undefined ? null : (
            <Typography key={k} variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
              <b>{t('announce.' + k, { defaultValue: t('support.' + k, { defaultValue: k }) })}</b>{' '}
              ·{' '}
              {k === 'correct'
                ? v.fields.correct
                : typeof x === 'boolean'
                  ? x
                    ? '✓'
                    : '—'
                  : Array.isArray(x)
                    ? x.join(' / ')
                    : String(x)}
            </Typography>
          ),
        )}
      {v.messageText && <Typography sx={{ whiteSpace: 'pre-wrap' }}>{data.messageText}</Typography>}
      {v.files.map((f) => (
        <Stack key={f.id} direction="row" sx={{ alignItems: 'center', gap: 1 }}>
          {!f.library &&
            !v.spoiler &&
            ['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(f.mime) &&
            f.size <= 10000000 && (
              <Box
                component="img"
                alt=""
                src={uploadFileUrl(f.id)}
                sx={{ width: 60, height: 48, objectFit: 'cover', borderRadius: 1 }}
              />
            )}
          <Typography variant="body2">
            {t('support.kind.' + f.kind)} · {f.name}
          </Typography>
        </Stack>
      ))}
      {v.mediaUrl && (
        <Typography variant="body2">
          {t('support.kind.' + v.mediaKind)} · {v.mediaUrl}
        </Typography>
      )}
      {keyboardRows(data.buttons).map((row, i) => (
        <Stack key={i} direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
          {row.map((b, j) => (
            <Typography key={j} variant="caption">
              {b.text} →{' '}
              {b.url ||
                b.web_app?.url ||
                b.callback_data ||
                b.copy_text?.text ||
                b.switch_inline_query ||
                b.switch_inline_query_current_chat}
            </Typography>
          ))}
        </Stack>
      ))}
      {keys?.map((row, i) => (
        <Typography key={i}>{row.join(' · ')}</Typography>
      ))}
      {v.paid && (
        <Alert severity="warning">
          {t('announce.paid')} · {v.stars} ⭐
        </Alert>
      )}
    </Stack>
  );
}
