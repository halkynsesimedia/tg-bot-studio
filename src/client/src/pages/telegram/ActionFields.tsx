import {
  Box,
  TextField,
  Checkbox,
  FormControlLabel,
  Stack,
  MenuItem,
  Typography,
  Alert,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import {
  actions,
  permissions,
  adminRights,
  type Action,
  type ChatInfo,
  type Field,
  type Values,
} from '../../../../server/modules/connections/telegram-contract';
import VisualButtonBuilder from '../../components/VisualButtonBuilder';
import { useConnections } from '../../context/ConnectionsContext';
import { Button } from '@mui/material';
import { useState } from 'react';
import MediaPicker from '../../components/MediaPicker';
import { localId, type Asset } from '../../components/media/model';
function Upload({
  botId,
  photo,
  select,
}: {
  botId: string;
  photo: boolean;
  select: (v: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false),
    [name, setName] = useState('');
  function choose(f: Asset) {
    const uploadId = localId(f);
    select(
      photo
        ? uploadId!
        : JSON.stringify(uploadId ? { uploadId, kind: f.kind } : { assetId: f.id, kind: f.kind }),
    );
    setName(f.name);
  }
  return (
    <Stack spacing={1} sx={{ alignItems: 'flex-start' }}>
      <Button variant="outlined" onClick={() => setOpen(true)}>
        {t('mediaLibrary.pickerTitle')}
      </Button>
      {name && <Typography variant="body2">{name}</Typography>}
      <MediaPicker
        botId={botId}
        open={open}
        onClose={() => setOpen(false)}
        localOnly={photo}
        hint={t(photo ? 'tg.field.photo' : 'tg.field.media')}
        allowed={(f) =>
          photo
            ? f.kind === 'photo' &&
              !!f.mimeType?.startsWith('image/') &&
              (f.fileSize ?? 0) <= 10000000
            : ['photo', 'video', 'animation', 'audio', 'document'].includes(f.kind)
        }
        onPick={(assets) => choose(assets[0])}
      />
    </Stack>
  );
}
export function ActionFields({
  info,
  action,
  values,
  change,
  botId,
}: {
  info: ChatInfo;
  action: Action;
  values: Values;
  change: (field: Field, v: string) => void;
  botId: string;
}) {
  const { t } = useTranslation();
  const { connections } = useConnections();
  return (
    <Stack spacing={2}>
      {actions[action].fields.map((k) => {
        if (k === 'destination' && !info.forum && !info.direct) return null;
        const label = t('tg.field.' + k),
          value = values[k] ?? '';
        const write = (v: string) => change(k, v);
        if (k === 'media' || k === 'photo')
          return (
            <Box key={k}>
              <Typography variant="body2">{label}</Typography>
              <Upload select={write} photo={k === 'photo'} botId={botId} />
            </Box>
          );
        if (k === 'buttons')
          return (
            <VisualButtonBuilder
              key={k}
              value={value}
              onChange={write}
              label={label}
              helperText={t('tg.replace')}
            />
          );
        if (k === 'grants' || k === 'rights') {
          const selected = value.split(',').filter(Boolean);
          const keys = k === 'grants' ? adminRights(info.type === 'channel') : permissions;
          return (
            <Box key={k}>
              <Typography variant="subtitle2">{label}</Typography>
              <Box
                sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(202px,1fr))' }}
              >
                {keys.map((right) => (
                  <FormControlLabel
                    key={right}
                    label={t('tg.right.' + right)}
                    control={
                      <Checkbox
                        size="small"
                        disabled={k === 'grants' && !info.rights.includes(right)}
                        checked={selected.includes(right)}
                        onChange={(_, on) =>
                          write(
                            (on ? [...selected, right] : selected.filter((x) => x !== right)).join(
                              ',',
                            ),
                          )
                        }
                      />
                    }
                  />
                ))}
              </Box>
            </Box>
          );
        }
        if (['silent', 'protect', 'approval', 'big', 'revoke'].includes(k))
          return (
            <FormControlLabel
              key={k}
              label={label}
              control={
                <Checkbox
                  checked={value === 'yes'}
                  onChange={(_, on) => write(on ? 'yes' : 'no')}
                />
              }
            />
          );
        if (k === 'format' || k === 'source')
          return (
            <TextField
              key={k}
              label={label}
              select
              size="small"
              value={value}
              onChange={(e) => write(e.target.value)}
            >
              {k === 'format'
                ? ['plain', 'HTML', 'MarkdownV2'].map((f) => (
                    <MenuItem key={f} value={f}>
                      {t('announce.' + f, { defaultValue: f })}
                    </MenuItem>
                  ))
                : connections
                    .filter((c) => c.is_active && c.chat_id.startsWith('-'))
                    .map((c) => (
                      <MenuItem key={c.id} value={c.chat_id}>
                        {c.title} · {c.chat_id}
                      </MenuItem>
                    ))}
            </TextField>
          );
        return (
          <TextField
            key={k}
            fullWidth
            size="small"
            multiline={['text', 'caption', 'description', 'ids'].includes(k)}
            label={label}
            value={value}
            onChange={(e) => write(e.target.value)}
            placeholder={k === 'reaction' ? '👍' : undefined}
            disabled={k === 'limit' && values.approval === 'yes'}
          />
        );
      })}
      {['editInvite', 'createInvite'].includes(action) && (
        <Alert severity="info">{t('tg.inviteHint')}</Alert>
      )}
      {actions[action].danger && <Alert severity="warning">{t('tg.warning')}</Alert>}
    </Stack>
  );
}
