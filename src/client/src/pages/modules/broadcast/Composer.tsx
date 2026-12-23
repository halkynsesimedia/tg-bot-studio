import { composerFiles } from '../../../components/media/model';
import { useState, useRef, useEffect } from 'react';
import {
  Box,
  Stack,
  TextField,
  Button,
  IconButton,
  Checkbox,
  FormControlLabel,
  MenuItem,
  Alert,
  Divider,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import InsertLink from '@mui/icons-material/InsertLink';
import CollectionsOutlined from '@mui/icons-material/CollectionsOutlined';
import FormatBold from '@mui/icons-material/FormatBold';
import FormatItalic from '@mui/icons-material/FormatItalic';
import Code from '@mui/icons-material/Code';

import { Attachments, useAttachments } from '../composer/Attachments';
import { fileKinds, type Kind, type ComposerFile } from '../composer/files';
import AiTranslateDialog from '../../../components/AiTranslateDialog';
import MediaPicker from '../../../components/MediaPicker';
import VisualButtonBuilder from '../../../components/VisualButtonBuilder';
import { specialFields, prepare, type Mode, type Variant } from './draft';

export function Composer({
  botId,
  value: v,
  update,
  uploading,
  chatType = 'private',
  greetingLabel,
}: {
  botId: string;
  value: Variant;
  update: (patch: Partial<Variant>) => void;
  chatType?: string;
  greetingLabel?: string;
  uploading: (busy: boolean) => void;
}) {
  const { t } = useTranslation();
  const [library, setLibrary] = useState(false);
  const [translate, setTranslate] = useState(false);
  const [url, setUrl] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const mode = v.mode;
  const plain = mode === 'text';
  const rich = v.format.startsWith('rich');
  const attach = plain && !rich;
  const poll = mode === 'poll' || mode === 'quiz';
  const caption = ['copy', 'widget', 'sharedWidget'].includes(mode);
  const files = v.files;
  const types = [...files.map((f) => f.kind), ...(v.mediaUrl.trim() ? [v.mediaKind] : [])];
  const hasMedia = types.length > 0;
  const visual =
    hasMedia && types.every((k) => ['photo', 'live_photo', 'video', 'animation'].includes(k));
  const price = hasMedia && types.every((k) => k === 'photo' || k === 'video');
  const textAllowed = caption || (plain && !['video_note', 'sticker'].includes(types[0]));
  const change = (files: ComposerFile[]) =>
    update({
      files,
      ...(!files.length && !v.mediaUrl && { spoiler: false, above: false, paid: false }),
      preview: 'auto',
    });
  const upload = useAttachments(botId, files, change);
  const busy = !!upload.progress;
  useEffect(() => {
    if (!busy) return;
    uploading(true);
    return () => uploading(false);
  }, [busy, uploading]);
  const issue = prepare(v).error;
  const toggle = (
    key:
      | 'silent'
      | 'protect'
      | 'above'
      | 'spoiler'
      | 'anonymous'
      | 'multiple'
      | 'shuffle'
      | 'hideResults'
      | 'paid',
    label: string,
  ) => (
    <FormControlLabel
      control={
        <Checkbox
          size="small"
          checked={v[key]}
          onChange={(_, checked) => update({ [key]: checked })}
        />
      }
      label={t(label)}
    />
  );
  const fieldLabel = (k: string) =>
    t(
      ([
        'name',
        'phone',
        'latitude',
        'longitude',
        'title',
        'address',
        'question',
        'options',
        'emoji',
      ].includes(k)
        ? 'support.'
        : 'announce.') + k,
    );
  function wrap(tag: string, md: string) {
    const el = textRef.current;
    if (!el) return;
    const start = el.selectionStart,
      end = el.selectionEnd;
    const html = v.format.endsWith('HTML');
    const before = html ? '<' + tag + '>' : md,
      after = html ? '</' + tag + '>' : md;
    update({
      messageText:
        v.messageText.slice(0, start) +
        before +
        v.messageText.slice(start, end) +
        after +
        v.messageText.slice(end),
    });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + before.length, end + before.length);
    });
  }
  return (
    <Stack
      spacing={1.6}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (attach && !busy) void upload.add(Array.from(e.dataTransfer.files));
      }}
      onPaste={(e) => {
        if (attach && !busy && e.clipboardData.files.length) {
          e.preventDefault();
          void upload.add(Array.from(e.clipboardData.files));
        }
      }}
    >
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ pt: 0.5 }}>
        <TextField
          select
          size="small"
          fullWidth
          label={t('support.sendAs')}
          disabled={busy || hasMedia}
          value={mode}
          onChange={(e) => {
            const next = e.target.value as Mode;
            update({ mode: next, preview: 'auto', above: false, format: rich ? 'HTML' : v.format });
          }}
        >
          {Object.keys(specialFields)
            .filter((k) => chatType !== 'channel' || k !== 'game')
            .map((k) => (
              <MenuItem key={k} value={k}>
                {t('announce.' + k, { defaultValue: t('support.kind.' + k) })}
              </MenuItem>
            ))}
        </TextField>
        {(plain || caption) && (
          <TextField
            select
            size="small"
            fullWidth
            label={t('announce.format')}
            value={v.format}
            disabled={busy}
            onChange={(e) =>
              update({ format: e.target.value as Variant['format'], preview: 'auto' })
            }
          >
            {[
              'HTML',
              'plain',
              'MarkdownV2',
              ...(plain && !hasMedia ? ['richHTML', 'richMarkdown'] : []),
            ].map((k) => (
              <MenuItem key={k} value={k}>
                {t('announce.' + k, { defaultValue: k })}
              </MenuItem>
            ))}
          </TextField>
        )}
      </Stack>
      {!plain && (
        <Box
          sx={{ display: 'grid', gridTemplateColumns: { sm: 'repeat(2,minmax(0,1fr))' }, gap: 1.6 }}
        >
          {specialFields[mode].map((k) => (
            <TextField
              key={k}
              size="small"
              label={fieldLabel(k)}
              value={v.fields[k] ?? (k === 'emoji' ? '🎲' : '')}
              select={k === 'emoji'}
              multiline={[
                'html',
                'options',
                'question',
                'explanation',
                'address',
                'vcard',
              ].includes(k)}
              minRows={['html', 'options'].includes(k) ? 3 : k === 'question' ? 2 : undefined}
              sx={['html', 'game', 'widgetId'].includes(k) ? { gridColumn: '1 / -1' } : undefined}
              onChange={(e) => update({ fields: { ...v.fields, [k]: e.target.value } })}
            >
              {k === 'emoji'
                ? ['🎲', '🎯', '🏀', '⚽', '🎳', '🎰'].map((emoji) => (
                    <MenuItem key={emoji} value={emoji}>
                      {emoji}
                    </MenuItem>
                  ))
                : null}
            </TextField>
          ))}
          {poll && (
            <TextField
              type="number"
              size="small"
              label={t('announce.duration')}
              slotProps={{ htmlInput: { min: 5, max: 2628000 } }}
              value={v.duration}
              onChange={(e) => update({ duration: e.target.value })}
            />
          )}
        </Box>
      )}
      {poll && (
        <Box>
          {chatType !== 'channel' && toggle('anonymous', 'announce.anonymous')}
          {toggle('multiple', 'announce.multiple')}
          {toggle('shuffle', 'announce.shuffle')}
          {toggle('hideResults', 'announce.hideResults')}
        </Box>
      )}
      {(textAllowed || v.messageText) && (
        <>
          <TextField
            label={greetingLabel ?? t('broadcast.messageText')}
            inputRef={textRef}
            multiline
            minRows={3}
            maxRows={12}
            value={v.messageText}
            onChange={(e) => update({ messageText: e.target.value })}
            helperText={
              t(greetingLabel ? 'greetingEditor.variables' : 'broadcast.placeholdersHelp') +
              ' · ' +
              v.messageText.length +
              ' / ' +
              (hasMedia || caption ? 1024 : 4096)
            }
          />
          <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 0.5 }}>
            {v.format !== 'plain' && (
              <>
                <IconButton
                  size="small"
                  aria-label={t('announce.bold')}
                  title={t('announce.bold')}
                  onClick={() => wrap('b', '*')}
                >
                  <FormatBold fontSize="small" />
                </IconButton>
                <IconButton
                  size="small"
                  aria-label={t('announce.italic')}
                  title={t('announce.italic')}
                  onClick={() => wrap('i', '_')}
                >
                  <FormatItalic fontSize="small" />
                </IconButton>
                <IconButton
                  size="small"
                  aria-label={t('announce.code')}
                  title={t('announce.code')}
                  onClick={() => wrap('code', '`')}
                >
                  <Code fontSize="small" />
                </IconButton>
                <Divider orientation="vertical" flexItem sx={{ mx: 0.5 }} />
              </>
            )}
            {attach && (
              <>
                <Button
                  size="small"
                  startIcon={<CollectionsOutlined />}
                  disabled={busy || types.length >= 10}
                  onClick={() => setLibrary(true)}
                >
                  {t('mediaLibrary.pickerTitle')}
                </Button>
                <Button
                  size="small"
                  startIcon={<InsertLink />}
                  onClick={() => setUrl(!url)}
                  aria-expanded={url || !!v.mediaUrl}
                >
                  {t('announce.sourceLink')}
                </Button>
              </>
            )}
            <Button
              size="small"

              disabled={!v.messageText.trim()}
              onClick={() => setTranslate(true)}
            >
              {t('translate.openButton')}
            </Button>
          </Stack>
        </>
      )}
      {attach && (url || !!v.mediaUrl) && (
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
          <TextField
            size="small"
            fullWidth
            label={t('announce.mediaUrl')}
            value={v.mediaUrl}
            onChange={(e) =>
              update({
                mediaUrl: e.target.value,
                preview: 'auto',
                ...(!e.target.value &&
                  !files.length && { paid: false, above: false, spoiler: false }),
              })
            }
          />
          <TextField
            select
            size="small"
            sx={{ minWidth: 170 }}
            label={t('support.sendAs')}
            value={v.mediaKind}
            onChange={(e) => update({ mediaKind: e.target.value as Kind })}
          >
            {fileKinds.map((k) => (
              <MenuItem key={k} value={k}>
                {t('support.kind.' + k)}
              </MenuItem>
            ))}
          </TextField>
        </Stack>
      )}
      <Attachments files={files} onChange={change} upload={upload} disabled={busy} />
      {(visual || caption || v.above || v.paid || v.spoiler) && (
        <Box>
          {(visual || v.spoiler) && toggle('spoiler', 'support.spoiler')}
          {(caption || visual || v.above) && toggle('above', 'announce.above')}
          {(price || v.paid) && toggle('paid', 'announce.paid')}
          {v.paid && (
            <TextField
              size="small"
              fullWidth
              sx={{ mt: 1 }}
              type="number"
              label={t('announce.stars')}
              slotProps={{ htmlInput: { min: 1, max: 25000 } }}
              value={v.stars}
              onChange={(e) => update({ stars: e.target.value })}
            />
          )}
        </Box>
      )}
      <Box component="details" open={greetingLabel ? true : undefined}>
        <summary>{t('announce.controls')}</summary>
        <Stack spacing={1.6} sx={{ pt: 2 }}>
          <TextField
            select
            size="small"
            label={t('announce.keyboard')}
            value={v.keyboard}
            onChange={(e) => update({ keyboard: e.target.value as Variant['keyboard'] })}
          >
            {(chatType === 'channel' ? ['inline'] : ['inline', 'custom', 'remove', 'force']).map(
              (k) => (
                <MenuItem key={k} value={k}>
                  {t('announce.' + k)}
                </MenuItem>
              ),
            )}
          </TextField>
          {v.keyboard === 'custom' && (
            <TextField
              multiline
              size="small"
              label={t('announce.keys')}
              value={v.keys}
              onChange={(e) => update({ keys: e.target.value })}
            />
          )}
          {v.keyboard === 'inline' && (
            <VisualButtonBuilder
              allowWebApp={chatType === 'private'}
              value={v.buttons}
              onChange={(buttons) => update({ buttons })}
              label={t('broadcast.inlineButtons')}
              helperText={t(greetingLabel ? 'greetingEditor.buttons' : 'broadcast.buttonsExample')}
            />
          )}
        </Stack>
      </Box>
      <Box component="details">
        <summary>{t('announce.delivery')}</summary>
        <Box>
          {toggle('silent', 'support.silent')}
          {toggle('protect', 'announce.protect')}
        </Box>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ pt: 1 }}>
          {plain && !hasMedia && !rich && (
            <TextField
              fullWidth
              size="small"
              select
              label={t('announce.preview')}
              value={v.preview}
              onChange={(e) => update({ preview: e.target.value })}
            >
              {['auto', 'off', 'above', 'small', 'large'].map((k) => (
                <MenuItem key={k} value={k}>
                  {t('announce.preview_' + k)}
                </MenuItem>
              ))}
            </TextField>
          )}
          {chatType === 'private' && (
            <TextField
              fullWidth
              size="small"
              label={t('announce.effect')}
              value={v.effect}
              onChange={(e) => update({ effect: e.target.value })}
            />
          )}
        </Stack>
      </Box>
      {issue && issue !== 'empty' && !busy && (
        <Alert severity="warning">
          {t('announce.' + issue, { defaultValue: t('support.' + issue) })}
        </Alert>
      )}
      {library && (
        <MediaPicker
          botId={botId}
          open
          onClose={() => setLibrary(false)}
          max={10 - types.length}
          excluded={files.map((f) => f.id)}
          onPick={(assets) => change([...files, ...composerFiles(assets)])}
        />
      )}
      {translate && (
        <AiTranslateDialog
          botId={botId}
          open
          text={v.messageText}
          onClose={() => setTranslate(false)}
          onApply={(messageText) => update({ messageText })}
        />
      )}
    </Stack>
  );
}
