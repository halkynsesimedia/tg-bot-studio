import {
  Alert,
  Chip,
  Grid,
  MenuItem,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';

import { useTranslation } from 'react-i18next';

import { ConnectionMultiSelect } from '../../../components/ConnectionSelect';

import {
  PERIODS,
  SCORE_PLACEHOLDERS,
  type ComposerState,
  normalizePeriod,
  periodLabel,
} from './model';
export function ScoreComposer({
  composer,
  setComposerField,
}: {
  composer: ComposerState;
  setComposerField: (key: keyof ComposerState, value: unknown) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <ConnectionMultiSelect
        label={t('messageScore.targetChats')}
        value={composer.chatIds}
        onChange={(chatIds) => setComposerField('chatIds', chatIds)}
        types={['group', 'supergroup', 'channel']}
        helperText={t('messageScore.targetChatsHelp')}
      />
      <Grid container spacing={2}>
        <Grid size={{ xs: 6, md: 3 }}>
          <TextField
            select
            label={t('messageScore.period')}
            size="small"
            fullWidth
            value={composer.period}
            onChange={(event) => setComposerField('period', normalizePeriod(event.target.value))}
          >
            {PERIODS.map((period) => (
              <MenuItem key={period} value={period}>
                {periodLabel(period, t)}
              </MenuItem>
            ))}
          </TextField>
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <TextField
            select
            label={t('messageScore.leaderboardSize')}
            size="small"
            fullWidth
            value={String(composer.topLimit)}
            onChange={(event) => setComposerField('topLimit', Number(event.target.value))}
          >
            {[3, 5, 10, 15, 20, 30].map((limit) => (
              <MenuItem key={limit} value={String(limit)}>
                {t('messageScore.topN', { count: limit })}
              </MenuItem>
            ))}
          </TextField>
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <TextField
            select
            label={t('messageScore.format')}
            size="small"
            fullWidth
            value={composer.parseMode}
            onChange={(event) => setComposerField('parseMode', event.target.value)}
            helperText={t('messageScore.formatHelp')}
          >
            {['HTML', 'Markdown', 'None'].map((mode) => (
              <MenuItem key={mode} value={mode}>
                {mode}
              </MenuItem>
            ))}
          </TextField>
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <Stack spacing={0.5}>
            <Stack
              direction="row"
              sx={{
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <Typography variant="body2">{t('messageScore.medalEmojis')}</Typography>
              <Switch
                size="small"
                checked={composer.medals}
                onChange={(event) => setComposerField('medals', event.target.checked)}
                slotProps={{
                  input: { 'aria-label': t('messageScore.medalEmojis') },
                }}
              />
            </Stack>
            <Stack
              direction="row"
              sx={{
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <Typography variant="body2">{t('messageScore.sendSilently')}</Typography>
              <Switch
                size="small"
                checked={composer.disableNotification}
                onChange={(event) => setComposerField('disableNotification', event.target.checked)}
                slotProps={{
                  input: { 'aria-label': t('messageScore.sendSilently') },
                }}
              />
            </Stack>
          </Stack>
        </Grid>
      </Grid>
      <TextField
        label={t('messageScore.header')}
        size="small"
        fullWidth
        multiline
        minRows={2}
        value={composer.headerText}
        onChange={(event) => setComposerField('headerText', event.target.value)}
      />
      <TextField
        label={t('messageScore.rowTemplate')}
        size="small"
        fullWidth
        multiline
        minRows={2}
        value={composer.rowTemplate}
        onChange={(event) => setComposerField('rowTemplate', event.target.value)}
        helperText={t('messageScore.rowTemplateHelp')}
      />
      <TextField
        label={t('messageScore.footer')}
        size="small"
        fullWidth
        multiline
        minRows={2}
        value={composer.footerText}
        onChange={(event) => setComposerField('footerText', event.target.value)}
      />
      <Stack direction="row" spacing={0.5} useFlexGap sx={{ flexWrap: 'wrap' }}>
        {SCORE_PLACEHOLDERS.map((placeholder) => (
          <Tooltip key={placeholder.tag} title={t(`messageScore.${placeholder.phKey}`)}>
            <Chip size="small" label={placeholder.tag} variant="outlined" />
          </Tooltip>
        ))}
      </Stack>
      {composer.chatIds.length > 50 && <Alert severity="warning">{t('plans.scoreLimit')}</Alert>}
    </>
  );
}
