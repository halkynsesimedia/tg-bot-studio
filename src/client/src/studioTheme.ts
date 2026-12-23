import { createTheme } from '@mui/material/styles';
import { controls } from './theme/controls';
import { studioPalette } from './theme/palette';
import { surfaces } from './theme/surfaces';

declare module '@mui/material/styles' {
  interface CssThemeVariables {
    enabled: true;
  }
}

export const studioTheme = createTheme({
  cssVariables: { colorSchemeSelector: 'data' },
  defaultColorScheme: 'dark',
  colorSchemes: {
    light: { palette: studioPalette('light') },
    dark: { palette: studioPalette('dark') },
  },
  typography: {
    fontFamily: "'Inter Variable', Inter, Roboto, 'Helvetica Neue', Arial, sans-serif",
    h4: { fontWeight: 720, letterSpacing: '-0.035em', fontSize: 'clamp(1.65rem, 3vw, 2rem)' },
    h5: {
      fontWeight: 710,
      letterSpacing: '-0.035em',
      fontSize: 'clamp(1.4rem, 2.4vw, 1.7rem)',
      lineHeight: 1.25,
    },
    h6: { fontWeight: 670, letterSpacing: '-0.025em', fontSize: '1.15rem', lineHeight: 1.45 },
    subtitle1: { fontWeight: 620, letterSpacing: '-0.015em', lineHeight: 1.45 },
    subtitle2: { fontWeight: 610, letterSpacing: '-0.01em' },
    body1: { fontSize: '0.9375rem', lineHeight: 1.6 },
    body2: { fontSize: '0.875rem', lineHeight: 1.55 },
    caption: { fontSize: '0.775rem', lineHeight: 1.5 },
    button: { textTransform: 'none', fontWeight: 600, letterSpacing: '-0.01em' },
  },
  shape: { borderRadius: 8 },
  components: {
    ...controls,
    ...surfaces,
    MuiCssBaseline: {
      styleOverrides: (theme) => ({
        ':root': {
          '--studio-focus': theme.vars.palette.primary.main,
          '--studio-control-border': '#b9cbd9',
          '--studio-tooltip': '#172c40',
          '--studio-tooltip-text': '#ffffff',
          '--studio-shadow-raised': '0 12px 36px #112c461a, 0 2px 8px #112c460a',
        },
        '[data-dark]': {
          '--studio-control-border': '#425970',
          '--studio-tooltip': '#e6f1fa',
          '--studio-tooltip-text': '#17212b',
          '--studio-shadow-raised': '0 14px 40px #00000052, 0 2px 8px #0000001f',
        },
        'main :where(h1, h2, h3, p), [role="dialog"] :where(h2, p)': { overflowWrap: 'anywhere' },
        ':focus-visible': { scrollMarginBlock: 12 },
        '::selection': {
          backgroundColor: theme.vars.palette.primary.main,
          color: theme.vars.palette.primary.contrastText,
        },
        'details > summary, .studio-disclosure-row': {
          borderRadius: 10,
          transition: theme.transitions.create(['background-color', 'border-color'], {
            duration: 150,
          }),
          '@media (hover: hover)': {
            '&:hover:not(:disabled)': { backgroundColor: theme.vars.palette.action.hover },
          },
          '&:focus-visible': { outline: '2px solid currentColor', outlineOffset: 2 },
          '&:active:not(:disabled)': { backgroundColor: theme.vars.palette.action.hover },
        },
        'details > summary': {
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          minHeight: 40,
          padding: '8px 12px',
          cursor: 'pointer',
          fontSize: theme.typography.body2.fontSize,
          fontWeight: 600,
          border: '1px solid',
          borderColor: theme.vars.palette.divider,
          backgroundColor: theme.vars.palette.background.paper,
          '&::-webkit-details-marker': { display: 'none' },
          '&::after': {
            content: '""',
            width: 8,
            height: 8,
            flexShrink: 0,
            marginInline: 4,
            borderRight: '2px solid currentColor',
            borderBottom: '2px solid currentColor',
            transform: 'rotate(-45deg)',
          },
        },
        'details[open] > summary': {
          marginBottom: 12,
          borderColor: theme.vars.palette.primary.main,
          '&::after': { transform: 'rotate(45deg)' },
        },
        'td details > summary': { minHeight: 32, padding: '4px 8px' },
      }),
    },
  },
});
