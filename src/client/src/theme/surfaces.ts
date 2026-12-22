import type { Components, Theme } from '@mui/material/styles';

const raised = (theme: Theme) => ({
  border: '1px solid ' + theme.vars.palette.divider,
  borderRadius: 12,
  boxShadow: 'var(--studio-shadow-raised)',
});

export const surfaces: Components<Theme> = {
  MuiPaper: {
    styleOverrides: {
      root: ({ theme, ownerState }) => ({
        backgroundImage: 'none',
        ...(!ownerState.square && { borderRadius: 14 }),
        ...(ownerState.variant === 'elevation' &&
          ownerState.elevation === 1 && {
            boxShadow: '0 1px 3px #0e2c4408, 0 0 0 1px ' + theme.vars.palette.divider,
          }),
      }),
    },
  },
  MuiCard: {
    defaultProps: { variant: 'outlined' },
    styleOverrides: {
      root: ({ theme }) => ({
        border: '1px solid ' + theme.vars.palette.divider,
        boxShadow: '0 2px 4px #0e2c4405',
      }),
    },
  },
  MuiAppBar: {
    defaultProps: { color: 'default', elevation: 0 },
    styleOverrides: {
      colorDefault: ({ theme }) => ({
        backgroundColor: theme.vars.palette.background.paper,
        color: theme.vars.palette.text.primary,
        borderBottom: '1px solid ' + theme.vars.palette.divider,
      }),
    },
  },
  MuiPopover: { styleOverrides: { paper: ({ theme }) => raised(theme) } },
  MuiAutocomplete: {
    styleOverrides: {
      paper: ({ theme }) => raised(theme),
      listbox: { padding: 5, '& .MuiAutocomplete-option': { borderRadius: 8 } },
    },
  },
  MuiMenu: { styleOverrides: { list: { padding: 5 } } },
  MuiMenuItem: {
    styleOverrides: {
      root: ({ theme }) => ({
        borderRadius: 8,
        paddingInline: 12,
        minHeight: 38,
        fontSize: '0.9rem',
        '&.Mui-selected': {
          color: theme.vars.palette.primary.main,
          fontWeight: 600,
          backgroundColor: theme.vars.palette.action.selected,
        },
      }),
    },
  },
  MuiDialog: {
    styleOverrides: {
      paper: ({ theme, ownerState }) =>
        ownerState.fullScreen
          ? {}
          : {
              ...raised(theme),
              borderRadius: 18,
              [theme.breakpoints.down('sm')]: {
                margin: 12,
                ...(ownerState.fullWidth && { width: 'calc(100% - 24px)' }),
              },
            },
    },
  },
  MuiDialogTitle: { styleOverrides: { root: { overflowWrap: 'anywhere', paddingBlock: 20 } } },
  MuiDialogActions: {
    styleOverrides: {
      root: ({ theme }) => ({
        padding: '16px 24px',
        flexWrap: 'wrap',
        rowGap: 8,
        [theme.breakpoints.down('sm')]: { padding: 14 },
      }),
    },
  },
  MuiChip: {
    styleOverrides: {
      root: ({ theme, ownerState }) => {
        const { color, variant, clickable } = ownerState;
        const palette = theme.vars.palette;
        // Match the two outer insets without relying on MUI's negative icon margins.
        const small = ownerState.size === 'small';
        const inset = (small ? 8 : 12) - (variant === 'outlined' ? 1 : 0);
        const base = {
          borderRadius: 8,
          fontWeight: 550,
          '& > .MuiChip-icon': {
            margin: 0,
            marginInlineStart: inset,
            flexShrink: 0,
            fontSize: '1.25em',
          },
          '& > .MuiChip-icon + .MuiChip-label': {
            paddingInlineStart: small ? 5 : 6,
          },
        };
        if (!color || color === 'default')
          return {
            ...base,
            color: palette.text.secondary,
            borderColor: palette.divider,
            backgroundColor: variant === 'outlined' ? 'transparent' : palette.action.hover,
          };
        if (clickable || ownerState.onClick) return base;
        const tone = palette[color].main;
        return {
          ...base,
          color: tone,
          backgroundColor: theme.alpha(tone, 0.09),
          borderColor: theme.alpha(tone, 0.24),
          '& .MuiChip-icon': { color: 'inherit' },
        };
      },
    },
  },
  MuiAlert: {
    styleOverrides: {
      root: { borderRadius: 12 },
      message: { overflowWrap: 'anywhere', minWidth: 0 },
      action: { alignItems: 'center' },
      standard: ({ theme, ownerState }) => {
        const tone = theme.vars.palette[ownerState.color ?? ownerState.severity ?? 'info'].main;
        return {
          color: theme.vars.palette.text.primary,
          backgroundColor: theme.alpha(tone, 0.08),
          border: '1px solid ' + theme.alpha(tone, 0.22),
          '& .MuiAlert-icon': { color: tone, opacity: 1 },
        };
      },
    },
  },
  MuiTooltip: {
    defaultProps: { arrow: true },
    styleOverrides: {
      tooltip: {
        padding: '7px 11px',
        fontSize: '0.78rem',
        fontWeight: 500,
        lineHeight: 1.45,
        backgroundColor: 'var(--studio-tooltip)',
        color: 'var(--studio-tooltip-text)',
      },
      arrow: { color: 'var(--studio-tooltip)' },
    },
  },
  MuiSnackbarContent: {
    styleOverrides: {
      root: ({ theme }) => ({
        ...raised(theme),
        backgroundColor: theme.vars.palette.background.paper,
        color: theme.vars.palette.text.primary,
      }),
    },
  },
  MuiTableCell: {
    styleOverrides: {
      root: ({ theme }) => ({
        borderBottomColor: theme.vars.palette.divider,
        fontVariantNumeric: 'tabular-nums',
      }),
      head: ({ theme }) => ({
        fontWeight: 650,
        color: theme.vars.palette.text.secondary,
        backgroundColor: theme.vars.palette.background.default,
        fontSize: '0.8125rem',
        lineHeight: 1.5,
      }),
    },
  },
  MuiLinearProgress: {
    styleOverrides: { root: { borderRadius: 8, height: 6 }, bar: { borderRadius: 8 } },
  },
};
