import { useState } from 'react';
import {
  Box,
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  IconButton,
  Popover,
  Stack,
  Typography,
  TextField,
} from '@mui/material';
import Reply from '@mui/icons-material/Reply';
import MoreHoriz from '@mui/icons-material/MoreHoriz';
import Download from '@mui/icons-material/Download';
import { useTranslation } from 'react-i18next';
import { formatDateTime } from '../../../utils/format';
import { formatFileSize } from '../../../utils/mediaAttachment';
import { command } from '../../../services/query';
import { localizedErrorMessage } from '../../../utils/errors';
import { useSnackbar } from '../../../context/SnackbarContext';

export interface SupportMessage {
  id: string;
  telegram_id: number;
  direction: string;
  sender_name: string | null;
  message_text: string | null;
  media_type: string | null;
  created_at: string;
  user_message_id: number | null;
  telegram?: {
    hasFile?: boolean;
    mime?: string;
    name?: string;
    size?: number;
    replyTo?: number;
    details?: string;
    spoiler?: boolean;
    web?: boolean;
    edited?: boolean;
    deleted?: boolean;
    reaction?: string;
    relay?: 'pending' | 'unavailable' | 'unconfirmed' | 'attachment' | 'mapping';
    link?: { label: string; url: string };
  };
}

function Media({ message, url, label }: { message: SupportMessage; url: string; label: string }) {
  const { t, i18n } = useTranslation();
  const meta = message.telegram!;
  const [hidden, setHidden] = useState(!!meta.spoiler);
  const [failed, setFailed] = useState(false);
  const mime = meta.mime ?? '';
  const props = {
    src: url,
    onError: () => setFailed(true),
    style: { maxWidth: '100%', maxHeight: 260, borderRadius: 8, display: 'block' },
  };
  if (hidden)
    return (
      <Button color="inherit" onClick={() => setHidden(false)}>
        {t('support.reveal')}
      </Button>
    );
  return (
    <>
      {failed ? (
        <Typography variant="caption">{t('support.previewFailed')}</Typography>
      ) : /^image\/(jpeg|webp|png|gif)$/.test(mime) ? (
        <img {...props} loading="lazy" alt={meta.name || label} />
      ) : /^video\/(webm|mp4|quicktime)$/.test(mime) ? (
        <video
          {...props}
          controls
          playsInline
          preload="none"
          loop={message.media_type === 'animation'}
        />
      ) : /^audio\/(webm|ogg|mpeg|wav|mp4)$/.test(mime) ? (
        <audio {...props} controls preload="none" />
      ) : null}
      <Button
        size="small"
        component="a"
        download
        href={url + '?download=1'}
        color="inherit"
        sx={{ maxWidth: '100%', textTransform: 'none' }}
        startIcon={<Download />}
      >
        <Typography variant="caption" noWrap>
          {meta.name || label}
          {meta.size ? ' · ' + formatFileSize(meta.size, i18n.resolvedLanguage) : ''}
        </Typography>
      </Button>
    </>
  );
}

export function MessageBubble({
  base,
  message: m,
  quoted,
  onReply,
  refresh,
}: {
  base: string;
  message: SupportMessage;
  quoted?: SupportMessage;
  onReply: (summary: string) => void;
  refresh: () => void;
}) {
  const { t } = useTranslation();
  const { showError, showSuccess } = useSnackbar();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [dialog, setDialog] = useState<'edit' | 'delete' | null>(null);
  const [edit, setEdit] = useState('');
  const [busy, setBusy] = useState(false);
  const endpoint = base + 'messages/' + encodeURIComponent(m.id);
  const out = m.direction === 'out';
  const meta = m.telegram;
  const valid = !!m.user_message_id && !meta?.deleted;
  const owned = out && meta?.web && valid;
  const editable =
    owned &&
    ['text', 'photo', 'video', 'animation', 'audio', 'document', 'voice', 'live_photo'].includes(
      m.media_type ?? '',
    );
  const kind = (row: SupportMessage) =>
    t('support.kind.' + row.media_type, { defaultValue: t('support.mediaPlaceholder') });
  const summary = (row: SupportMessage) =>
    (row.message_text || row.telegram?.details || row.telegram?.name || kind(row)).slice(0, 160);
  async function act(action: 'react' | 'edit' | 'delete', emoji?: string) {
    setAnchor(null);
    setBusy(true);
    try {
      await command(endpoint + '/action', {
        method: 'POST',
        body: JSON.stringify({ action, emoji, text: action === 'edit' ? edit.trim() : undefined }),
      });
      setDialog(null);
      refresh();
    } catch (err) {
      showError(localizedErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  const icon = { color: 'inherit', size: 'small' } as const;
  const content = m.message_text || meta?.details;
  return (
    <Box
      sx={{
        alignSelf: out ? 'flex-end' : 'flex-start',
        flexShrink: 0,
        maxWidth: { xs: '97%', sm: '86%' },
        px: 1.5,
        py: 1,
        borderRadius: 2,
        bgcolor: out ? 'primary.main' : 'background.paper',
        color: out ? 'primary.contrastText' : 'text.primary',
        boxShadow: 1,
        overflowWrap: 'anywhere',
      }}
    >
      <Stack direction="row" sx={{ alignItems: 'center', gap: 0.25 }}>
        <Typography variant="caption" sx={{ opacity: 0.88, flex: 1, mr: 1 }}>
          {out ? t('support.admin') : m.sender_name || t('support.user')} ·{' '}
          {formatDateTime(m.created_at)}
          {meta?.edited && ' · ' + t('support.edited')}
        </Typography>
        {valid && (
          <IconButton
            {...icon}
            title={t('actions.reply')}
            aria-label={t('actions.reply')}
            onClick={() => onReply(summary(m))}
          >
            <Reply fontSize="small" />
          </IconButton>
        )}
        {(valid || content) && (
          <IconButton
            {...icon}
            disabled={busy}
            aria-label={t('support.actions')}
            onClick={(e) => setAnchor(e.currentTarget)}
          >
            <MoreHoriz fontSize="small" />
          </IconButton>
        )}
      </Stack>
      {meta?.relay && (
        <Typography
          component="div"
          variant="caption"
          color={meta.relay === 'pending' ? 'text.secondary' : 'warning.main'}
          role="status"
        >
          {t('support.relay.' + meta.relay)}
        </Typography>
      )}
      {meta?.replyTo && (
        <Typography
          variant="caption"
          noWrap
          sx={{ display: 'block', borderLeft: 2, pl: 1, mb: 0.5, opacity: 0.85 }}
        >
          {quoted ? summary(quoted) : '#' + meta.replyTo}
        </Typography>
      )}
      {meta?.hasFile && <Media message={m} label={kind(m)} url={endpoint + '/file'} />}
      <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
        {content || (!meta?.hasFile && kind(m))}
      </Typography>
      {meta?.link && (
        <Button color="inherit" href={meta.link.url} target="_blank" rel="noopener noreferrer">
          {meta.link.label} ↗
        </Button>
      )}
      {meta?.reaction && (
        <Button color="inherit" size="small" disabled={busy} onClick={() => void act('react', '')}>
          {meta.reaction} ×
        </Button>
      )}
      {anchor && (
        <Popover
          open
          anchorEl={anchor}
          onClose={() => setAnchor(null)}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
          transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        >
          <Stack sx={{ p: 1 }}>
            {valid && (
              <Stack direction="row">
                {['👍', '❤', '🙏', '👏', '🔥', '👀'].map((e) => (
                  <IconButton
                    key={e}
                    size="small"
                    aria-pressed={meta?.reaction === e}
                    onClick={() => void act('react', meta?.reaction === e ? '' : e)}
                  >
                    {e}
                  </IconButton>
                ))}
              </Stack>
            )}
            {content && (
              <Button
                onClick={async () => {
                  setAnchor(null);
                  try {
                    await navigator.clipboard.writeText(content);
                    showSuccess(t('actions.copied'));
                  } catch {
                    showError(t('support.copyError'));
                  }
                }}
              >
                {t('actions.copy')}
              </Button>
            )}
            {editable && (
              <Button
                onClick={() => {
                  setAnchor(null);
                  setEdit(m.message_text ?? '');
                  setDialog('edit');
                }}
              >
                {t('actions.edit')}
              </Button>
            )}
            {owned && (
              <Button
                color="error"
                onClick={() => {
                  setAnchor(null);
                  setDialog('delete');
                }}
              >
                {t('actions.delete')}
              </Button>
            )}
          </Stack>
        </Popover>
      )}
      {dialog && (
        <Dialog open fullWidth maxWidth="xs" onClose={() => !busy && setDialog(null)}>
          <DialogTitle>{t('actions.' + dialog)}</DialogTitle>
          <DialogContent>
            {dialog === 'edit' ? (
              <TextField
                autoFocus
                fullWidth
                multiline
                value={edit}
                onChange={(e) => setEdit(e.target.value)}
                slotProps={{ htmlInput: { maxLength: m.media_type === 'text' ? 4096 : 1024 } }}
              />
            ) : (
              t('support.confirmDelete')
            )}
          </DialogContent>
          <DialogActions>
            <Button disabled={busy} onClick={() => setDialog(null)}>
              {t('actions.cancel')}
            </Button>
            <Button
              color={dialog === 'delete' ? 'error' : 'primary'}
              disabled={
                busy || (dialog === 'edit' && (!edit.trim() || edit.trim() === m.message_text))
              }
              onClick={() => void act(dialog)}
            >
              {t(dialog === 'edit' ? 'actions.save' : 'actions.delete')}
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </Box>
  );
}
