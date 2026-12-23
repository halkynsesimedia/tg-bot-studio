import { NotificationLink } from '../../pages/notifications/NotificationLink';
import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Box, Divider, IconButton, List, MenuItem, Select, Stack, Tooltip } from '@mui/material';
import { alpha, useTheme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import { UI_LANGUAGES, ensureLanguage } from '../../i18n';
import DarkModeOutlinedIcon from '@mui/icons-material/DarkModeOutlined';
import LightModeOutlinedIcon from '@mui/icons-material/LightModeOutlined';
import LogoutOutlinedIcon from '@mui/icons-material/LogoutOutlined';
import LanguageIcon from '@mui/icons-material/Language';

import ShieldOutlinedIcon from '@mui/icons-material/ShieldOutlined';

import KeyboardDoubleArrowLeftIcon from '@mui/icons-material/KeyboardDoubleArrowLeft';
import KeyboardDoubleArrowRightIcon from '@mui/icons-material/KeyboardDoubleArrowRight';

import { useAuth } from '../../context/AuthContext';
import { useThemeMode } from '../../theme';

import { RailTooltip } from '.././sidebar/shared';

import { NavItem } from '.././sidebar/ModuleNav';

import { StudioUpdates } from '.././sidebar/StudioUpdates';
import type { SidebarProps } from '../Sidebar';
export function SidebarFooter({ collapsed = false, onToggleCollapsed, onNavigate }: SidebarProps) {
  const { t, i18n } = useTranslation();
  const { pathname } = useLocation();
  const { logout } = useAuth();
  const { mode, toggle: toggleTheme } = useThemeMode();
  const theme = useTheme();
  const dark = theme.palette.mode === 'dark';
  const currentLang = i18n.language || 'en';
  const currentLanguageMeta =
    UI_LANGUAGES.find((language) => language.code === currentLang) ?? UI_LANGUAGES[0];
  // Tooltip must hide while the language dropdown is open (MUI tooltips
  // render above menus and would otherwise overlap the option list).
  const [languageTipHover, setLanguageTipHover] = useState(false);
  const [languageMenuOpen, setLanguageMenuOpen] = useState(false);

  /**
   * Applies a dashboard language choice.
   * @param {string} code - Language code from UI_LANGUAGES.
   * @returns {void}
   */
  function selectLanguage(code: string): void {
    // Load the catalogs first so the UI never renders raw keys mid-switch.
    void ensureLanguage(code).then(() => i18n.changeLanguage(code));
    localStorage.setItem('studio_language', code);
  }

  return (
    <Box
      sx={{
        flexShrink: 0,
        px: 1.5,
        py: 1.25,
        borderTop: '1px solid',
        borderColor: 'divider',
        bgcolor: alpha(theme.palette.text.primary, dark ? 0.02 : 0.015),
      }}
    >
      <List dense disablePadding aria-label={t('nav.account')}>
        <NotificationLink collapsed={collapsed} onNavigate={onNavigate} />
        <NavItem
          to="/security"
          icon={<ShieldOutlinedIcon />}
          label={t('nav.security')}
          selected={pathname === '/security'}
          collapsed={collapsed}
          onNavigate={onNavigate}
        />
        <StudioUpdates collapsed={collapsed} />
      </List>
      <Divider sx={{ my: 1 }} />

      {collapsed ? (
        <Stack
          spacing={0.75}
          sx={{
            alignItems: 'center',
          }}
        >
          <RailTooltip collapsed={true} title={t('nav.expandSidebar')}>
            <IconButton
              size="small"
              onClick={onToggleCollapsed}
              aria-label={t('nav.expandSidebar')}
              sx={{
                width: 36,
                height: 36,
                borderRadius: '8px',
                border: '1px solid',
                borderColor: 'divider',
              }}
            >
              <LanguageIcon sx={{ fontSize: 18 }} />
            </IconButton>
          </RailTooltip>

          <RailTooltip
            collapsed={true}
            title={mode === 'dark' ? t('nav.lightMode') : t('nav.darkMode')}
          >
            <IconButton
              size="small"
              onClick={toggleTheme}
              aria-label={t('nav.toggleTheme')}
              sx={{
                width: 36,
                height: 36,
                borderRadius: '8px',
                border: '1px solid',
                borderColor: 'divider',
              }}
            >
              {mode === 'dark' ? (
                <LightModeOutlinedIcon sx={{ fontSize: 18 }} />
              ) : (
                <DarkModeOutlinedIcon sx={{ fontSize: 18 }} />
              )}
            </IconButton>
          </RailTooltip>

          <RailTooltip collapsed={true} title={t('nav.signOut')}>
            <IconButton
              size="small"
              onClick={logout}
              aria-label={t('nav.signOut')}
              sx={{
                width: 36,
                height: 36,
                borderRadius: '8px',
                border: '1px solid',
                borderColor: 'divider',
                '&:hover': {
                  color: 'error.main',
                  borderColor: 'error.main',
                  bgcolor: alpha(theme.palette.error.main, 0.08),
                },
              }}
            >
              <LogoutOutlinedIcon sx={{ fontSize: 18 }} />
            </IconButton>
          </RailTooltip>

          {onToggleCollapsed && (
            <RailTooltip collapsed={true} title={t('nav.expandSidebar')}>
              <IconButton
                size="small"
                onClick={onToggleCollapsed}
                aria-label={t('nav.expandSidebar')}
                sx={{
                  width: 36,
                  height: 36,
                  borderRadius: '8px',
                  border: '1px solid',
                  borderColor: 'divider',
                }}
              >
                <KeyboardDoubleArrowRightIcon sx={{ fontSize: 18 }} />
              </IconButton>
            </RailTooltip>
          )}
        </Stack>
      ) : (
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 0.75,
          }}
        >
          <Stack
            direction="row"
            spacing={0.75}
            sx={{
              alignItems: 'center',
            }}
          >
            {/* Language select */}
            <Tooltip
              title={t('nav.language')}
              arrow
              disableInteractive
              open={languageTipHover && !languageMenuOpen}
            >
              <span
                onMouseEnter={() => setLanguageTipHover(true)}
                onMouseLeave={() => setLanguageTipHover(false)}
                style={{ display: 'inline-flex' }}
              >
                <Select
                  size="small"
                  value={currentLanguageMeta.code}
                  onChange={(event) => selectLanguage(String(event.target.value))}
                  onOpen={() => {
                    setLanguageTipHover(false);
                    setLanguageMenuOpen(true);
                  }}
                  onClose={() => {
                    setLanguageTipHover(false);
                    setLanguageMenuOpen(false);
                  }}
                  inputProps={{ 'aria-label': t('nav.language') }}
                  sx={(th) => ({
                    height: 34,
                    minWidth: 104,
                    borderRadius: '8px',
                    border: '1px solid',
                    borderColor: 'divider',
                    color: 'text.secondary',
                    bgcolor: alpha(th.palette.text.primary, 0.02),
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    '& .MuiOutlinedInput-notchedOutline': { border: 'none' },
                    '&:hover': {
                      color: 'text.primary',
                      bgcolor: alpha(th.palette.text.primary, 0.06),
                    },
                    '& .MuiSelect-select': {
                      display: 'flex',
                      alignItems: 'center',
                      gap: 0.75,
                      py: 0.625,
                    },
                  })}
                >
                  {UI_LANGUAGES.map((language) => (
                    <MenuItem key={language.code} value={language.code} dense>
                      {language.native}
                    </MenuItem>
                  ))}
                </Select>
              </span>
            </Tooltip>

            {/* Theme toggle */}
            <Tooltip title={mode === 'dark' ? t('nav.lightMode') : t('nav.darkMode')} arrow>
              <IconButton
                size="small"
                onClick={toggleTheme}
                aria-label={t('nav.toggleTheme')}
                sx={(th) => ({
                  width: 34,
                  height: 34,
                  borderRadius: '8px',
                  border: '1px solid',
                  borderColor: 'divider',
                  color: 'text.secondary',
                  bgcolor: alpha(th.palette.text.primary, 0.02),
                  '&:hover': {
                    color: 'text.primary',
                    borderColor: alpha(th.palette.text.primary, 0.2),
                    bgcolor: alpha(th.palette.text.primary, 0.06),
                  },
                })}
              >
                {mode === 'dark' ? (
                  <LightModeOutlinedIcon sx={{ fontSize: 18 }} />
                ) : (
                  <DarkModeOutlinedIcon sx={{ fontSize: 18 }} />
                )}
              </IconButton>
            </Tooltip>

            {/* Sign out */}
            <Tooltip title={t('nav.signOut')} arrow>
              <IconButton
                size="small"
                onClick={logout}
                aria-label={t('nav.signOut')}
                sx={(th) => ({
                  width: 34,
                  height: 34,
                  borderRadius: '8px',
                  border: '1px solid',
                  borderColor: 'divider',
                  color: 'text.secondary',
                  bgcolor: alpha(th.palette.text.primary, 0.02),
                  '&:hover': {
                    color: 'error.main',
                    borderColor: 'error.main',
                    bgcolor: alpha(th.palette.error.main, 0.08),
                  },
                })}
              >
                <LogoutOutlinedIcon sx={{ fontSize: 18 }} />
              </IconButton>
            </Tooltip>
          </Stack>

          {/* Collapse rail toggle */}
          {onToggleCollapsed && (
            <Tooltip title={t('nav.collapseSidebar')} arrow>
              <IconButton
                size="small"
                onClick={onToggleCollapsed}
                aria-label={t('nav.collapseSidebar')}
                sx={(th) => ({
                  width: 34,
                  height: 34,
                  borderRadius: '8px',
                  border: '1px solid',
                  borderColor: 'divider',
                  color: 'text.secondary',
                  bgcolor: alpha(th.palette.text.primary, 0.02),
                  '&:hover': {
                    color: 'text.primary',
                    borderColor: alpha(th.palette.text.primary, 0.2),
                    bgcolor: alpha(th.palette.text.primary, 0.06),
                  },
                })}
              >
                <KeyboardDoubleArrowLeftIcon sx={{ fontSize: 18 }} />
              </IconButton>
            </Tooltip>
          )}
        </Box>
      )}
    </Box>
  );
}
