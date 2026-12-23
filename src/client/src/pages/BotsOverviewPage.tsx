import { replyPath } from '../registry/featureNavigation';
import { useStudioForm, useFormField, z } from '../hooks/useStudioForm';
import { ScreenGuide } from '../components/ModuleGuide';
import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  CardActionArea,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Stack,
  TextField,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import SmartToyOutlined from '@mui/icons-material/SmartToyOutlined';
import ArrowForwardRounded from '@mui/icons-material/ArrowForwardRounded';
import PeopleOutlineRounded from '@mui/icons-material/PeopleOutlineRounded';
import ChatBubbleOutlineRounded from '@mui/icons-material/ChatBubbleOutlineRounded';
import ExtensionOutlined from '@mui/icons-material/ExtensionOutlined';
import AppsRounded from '@mui/icons-material/AppsRounded';
import { alpha } from '@mui/material/styles';
import AddIcon from '@mui/icons-material/Add';
import VerifiedIcon from '@mui/icons-material/Verified';
import { useTranslation } from 'react-i18next';
import { command, useResource } from '../services/query';
import { useBots } from '../context/BotContext';
import { useSnackbar } from '../context/SnackbarContext';
import { BotPortrait } from '../components/BotPortrait';
import StatusDot, { colorFor } from '../components/StatusDot';
import PageHeader from '../components/ui/PageHeader';
import OnboardingChecklist from '../components/OnboardingChecklist';

const tokenSchema = z.object({ token: z.string(), name: z.string(), selectedPreset: z.string() });

/**
 * Global studio overview: responsive cards of every registered
 * bot with health status, module counts, Mini Apps, subscribers, and daily
 * message volume. Hosts the Add Bot wizard with Telegram getMe validation.
 * @returns {React.ReactElement} The overview page.
 */
export default function BotsOverviewPage(): React.ReactElement {
  const { t, i18n } = useTranslation();
  const numbers = new Intl.NumberFormat(i18n.language);
  const { bots, refresh, loading, error } = useBots();
  const navigate = useNavigate();
  const [wizardOpen, setWizardOpen] = useState(false);

  return (
    <Box>
      <PageHeader
        title={t('nav.overview')}
        subtitle={t('bots.overviewSubtitle', { n: bots.length })}
        guide={<ScreenGuide topic="bots" name={t('nav.overview')} />}
        actions={
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setWizardOpen(true)}>
            {t('bots.addTitle')}
          </Button>
        }
      />

      {error && (
        <Alert severity="error" action={<Button onClick={refresh}>{t('actions.refresh')}</Button>}>
          {error}
        </Alert>
      )}
      {bots.length > 0 && (
        <Box
          component="ul"
          aria-label={t('nav.overview')}
          sx={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%, 470px),1fr))',
            gap: 2,
            m: 0,
            p: 0,
            mb: 2,
            listStyle: 'none',
          }}
        >
          {bots.map((bot) => {
            const metrics = [
              { label: t('bots.subscribers'), value: bot.subscribers, Icon: PeopleOutlineRounded },
              {
                label: t('bots.volume24h'),
                value: bot.dailyVolume,
                Icon: ChatBubbleOutlineRounded,
              },
              { label: t('bots.activeModules'), value: bot.activeModules, Icon: ExtensionOutlined },
              { label: t('bots.miniApps'), value: bot.miniApps, Icon: AppsRounded },
            ];
            return (
              <Card
                component="li"
                variant="outlined"
                key={bot.id}
                sx={{
                  minWidth: 0,
                  containerType: 'inline-size',
                  transition: 'border-color 150ms',
                  '&:hover, &:focus-within': { borderColor: 'primary.main' },
                }}
              >
                <CardActionArea
                  component={Link}
                  to={'/bots/' + bot.id}
                  sx={{
                    height: '100%',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'stretch',
                    p: { xs: 2, sm: 2.75 },
                    gap: 2.25,
                    color: 'text.primary',
                    textDecoration: 'none',
                    '&:focus-visible': {
                      outline: '2px solid var(--studio-focus)',
                      outlineOffset: '-3px',
                      borderRadius: 'inherit',
                    },
                    '&:hover .bot-arrow': { color: 'text.primary', transform: 'translateX(2px)' },
                  }}
                >
                  <Stack direction="row" sx={{ gap: 1.5, alignItems: 'center' }}>
                    <BotPortrait
                      botId={bot.id}
                      variant="rounded"
                      sx={{
                        width: 48,
                        height: 48,
                        borderRadius: 1.5,
                        bgcolor: 'action.selected',
                        color: 'primary.main',
                      }}
                    >
                      <SmartToyOutlined sx={{ fontSize: 28 }} />
                    </BotPortrait>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography
                        component="h2"
                        variant="h6"
                        noWrap
                        title={bot.name}
                        sx={{ fontWeight: 700, letterSpacing: '-0.02em', lineHeight: 1.35 }}
                      >
                        {bot.name}
                      </Typography>
                      <Typography
                        variant="body2"
                        sx={{ color: 'text.secondary' }}
                        noWrap
                        title={bot.username ? '@' + bot.username : bot.id}
                      >
                        {bot.username ? '@' + bot.username : 'ID ' + bot.id}
                      </Typography>
                    </Box>
                    <Box
                      sx={{
                        display: 'flex',
                        px: 1.15,
                        py: 0.45,
                        bgcolor: (theme) => alpha(colorFor(bot.status, theme.palette), 0.11),
                        borderRadius: 8,
                        '& .MuiTypography-root': {
                          fontWeight: 600,
                          fontSize: 12,
                          color: 'text.primary',
                        },
                      }}
                    >
                      <StatusDot status={bot.status} />
                    </Box>
                    <ArrowForwardRounded
                      className="bot-arrow"
                      sx={{
                        color: 'text.secondary',
                        transition: 'transform 150ms',
                        fontSize: 20,
                        '@container (max-width: 400px)': { display: 'none' },
                      }}
                    />
                  </Stack>
                  <Box
                    component="dl"
                    sx={{
                      m: 0,
                      pt: 2,
                      borderTop: 1,
                      borderColor: 'divider',
                      display: 'grid',
                      gridTemplateColumns: 'repeat(4,minmax(0,1fr))',
                      rowGap: 2,
                      columnGap: 1.5,
                      '@container (max-width: 620px)': {
                        gridTemplateColumns: 'repeat(2,minmax(0,1fr))',
                      },
                    }}
                  >
                    {metrics.map(({ label, value, Icon }) => (
                      <Box
                        key={label}
                        sx={{
                          display: 'grid',
                          gridTemplateRows: 'subgrid',
                          gridRow: 'span 2',
                          rowGap: 0,
                        }}
                      >
                        <Typography
                          component="dt"
                          variant="body2"
                          sx={{
                            color: 'text.secondary',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 0.75,
                            lineHeight: 1.35,
                            overflowWrap: 'anywhere',
                            alignSelf: 'start',
                          }}
                        >
                          <Icon sx={{ fontSize: 17 }} />
                          {label}
                        </Typography>
                        <Typography
                          component="dd"
                          sx={{
                            m: 0,
                            mt: 0.5,
                            fontSize: 'clamp(19px,3cqi,26px)',
                            fontWeight: 650,
                            letterSpacing: '-0.025em',
                            lineHeight: 1.25,
                            fontVariantNumeric: 'tabular-nums',
                            overflowWrap: 'anywhere',
                          }}
                        >
                          {numbers.format(value)}
                        </Typography>
                      </Box>
                    ))}
                  </Box>
                </CardActionArea>
              </Card>
            );
          })}
        </Box>
      )}
      {!error && (!loading || bots.length > 0) && (
        <OnboardingChecklist onAdd={() => setWizardOpen(true)} />
      )}

      {wizardOpen && (
        <AddBotWizard
          open
          onClose={() => setWizardOpen(false)}
          onCreated={(id) => {
            refresh();
            navigate(replyPath(id));
          }}
        />
      )}
    </Box>
  );
}

/**
 * Add Bot wizard dialog. Validates the BotFather token via Telegram getMe
 * before persisting the bot.
 * @param {object} props - Component props.
 * @param {boolean} props.open - Dialog visibility.
 * @param {() => void} props.onClose - Closes the dialog.
 * @param {() => void} props.onCreated - Refresh callback after creation.
 * @returns {React.ReactElement} The wizard dialog.
 */
function AddBotWizard({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
}): React.ReactElement {
  const { t } = useTranslation();
  const { showError } = useSnackbar();
  const tokenFormState = useStudioForm(
    () => ({ token: '', name: '', selectedPreset: 'none' as string }),
    tokenSchema,
  );
  const [token, setToken] = useFormField(tokenFormState, 'token');
  const [name, setName] = useFormField(tokenFormState, 'name');
  const [error, setError] = useState<string | null>(null);
  const [validated, setValidated] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [logoutFromCloud, setLogoutFromCloud] = useState(false);
  const { data: apiMode } = useResource<{ localApi: boolean }>(open ? '/api/bots/api-mode' : null);
  const isLocalApi = Boolean(apiMode?.localApi);
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));

  /**
   * Validates the entered token against Telegram without persisting.
   * @returns {Promise<void>} Resolves after the check.
   */
  async function validateToken(): Promise<void> {
    setBusy(true);
    setError(null);
    setValidated(null);
    try {
      const result = await command<{
        ok: boolean;
        bot?: { username: string };
        description?: string;
      }>('/api/bots/validate', {
        method: 'POST',
        body: JSON.stringify({ token, logoutFromCloud: isLocalApi && logoutFromCloud }),
      });
      if (result.ok && result.bot) {
        setValidated(`@${result.bot.username}`);
      } else {
        setError(result.description || t('ux.keyRejected'));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('bots.validationFailed'));
    } finally {
      setBusy(false);
    }
  }

  const [selectedPreset, setSelectedPreset] = useFormField(tokenFormState, 'selectedPreset');

  /**
   * Persists the bot after a successful validation.
   * @returns {Promise<void>} Resolves after creation.
   */
  async function create(): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const created = await command<{ id: string }>('/api/bots', {
        method: 'POST',
        body: JSON.stringify({ token, name, logoutFromCloud: isLocalApi && logoutFromCloud }),
      });
      if (selectedPreset !== 'none') {
        // Bot creation succeeds even when the preset fails; surface the
        // preset error instead of silently swallowing it.
        await command(`/api/bots/${created.id}/presets/${selectedPreset}`, {
          method: 'POST',
        }).catch((err: unknown) => {
          showError(
            `${t('bots.presetFailed')}: ${err instanceof Error ? err.message : String(err)}`,
          );
        });
      }
      onCreated(created.id);
      onClose();
      setToken('');
      setName('');
      setValidated(null);
      setSelectedPreset('none');
    } catch (err) {
      setError(err instanceof Error ? err.message : t('bots.creationFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={busy ? undefined : onClose}
      maxWidth="sm"
      fullWidth
      fullScreen={fullScreen}
      aria-labelledby="add-bot-dialog-title"
    >
      <DialogTitle id="add-bot-dialog-title">{t('bots.addTitle')}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography>{t('guide.connectHint')}</Typography>
          <details>
            <summary>{t('guide.newBot')}</summary>
            <Box component="ol" sx={{ my: 1, pl: 3 }}>
              {['openFather', 'nameBot', 'returnWithKey'].map((key) => (
                <li key={key}>
                  <Typography variant="body2">{t('features.' + key)}</Typography>
                </li>
              ))}
            </Box>
            <Button href="https://t.me/BotFather" target="_blank" rel="noreferrer">
              {t('guide.openBotFather')}
            </Button>
          </details>
          <TextField
            label={t('bots.token')}
            type="password"
            disabled={busy}
            autoComplete="off"
            value={token}
            onChange={(event) => {
              setToken(event.target.value.trim());
              setError(null);
              setValidated(null);
            }}
            fullWidth
            helperText={t('bots.tokenHint')}
          />
          {isLocalApi && (
            <Box>
              <FormControlLabel
                control={
                  <Checkbox
                    size="small"
                    disabled={busy}
                    checked={logoutFromCloud}
                    onChange={(e) => setLogoutFromCloud(e.target.checked)}
                  />
                }
                label={
                  <Typography variant="body2">{t('bots.cloudLogoutCheckbox')}</Typography>
                }
              />
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', pl: 3.5 }}>
                {t('bots.cloudLogoutCheckboxHint')}
              </Typography>
            </Box>
          )}
          <Button
            variant="outlined"
            onClick={() => void validateToken()}
            disabled={busy || token.length < 10}
          >
            {t('bots.validate')}
          </Button>
          {validated && (
            <Alert severity="success" icon={<VerifiedIcon fontSize="inherit" />}>
              {t('bots.validated')}: {validated}
            </Alert>
          )}
          <TextField
            label={`${t('bots.name')} ${t('common.optional')}`}
            value={name}
            onChange={(event) => setName(event.target.value)}
            fullWidth
          />
          {validated && (
            <TextField
              label={t('bots.presetLabel')}
              select
              size="small"
              value={selectedPreset}
              onChange={(event) => setSelectedPreset(event.target.value)}
              fullWidth
              helperText={t('bots.presetHint')}
            >
              <MenuItem value="none">{t('bots.presetNone')}</MenuItem>
              <MenuItem value="ecommerce">{t('bots.presetEcommerce')}</MenuItem>
              <MenuItem value="community">{t('bots.presetCommunity')}</MenuItem>
              <MenuItem value="support">{t('bots.presetSupport')}</MenuItem>
              <MenuItem value="growth">{t('bots.presetGrowth')}</MenuItem>
            </TextField>
          )}
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button disabled={busy} onClick={onClose}>
          {t('actions.cancel')}
        </Button>
        <Button variant="contained" disabled={!validated || busy} onClick={() => void create()}>
          {t('guide.connect')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
