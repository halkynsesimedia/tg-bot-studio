import type { Components, Theme } from '@mui/material/styles';

export const controls: Components<Theme> = {
  MuiButtonBase: {
    defaultProps: { disableRipple: true },
    styleOverrides: {
      root: {
        '&.Mui-focusVisible': { outline: '2px solid var(--studio-focus)', outlineOffset: 2 },
      },
    },
  },
  MuiButton: {
    defaultProps: { disableElevation: true, variant: 'outlined' },
    styleOverrides: {
      root: { borderRadius: 10, lineHeight: 1.4, overflowWrap: 'break-word' },
      sizeSmall: { minHeight: 36, paddingInline: 12, fontSize: '0.8125rem' },
      sizeMedium: { minHeight: 40, paddingInline: 16 },
      sizeLarge: { minHeight: 44, paddingInline: 20 },
      outlined: ({ theme, ownerState }) =>
        ownerState.color === 'primary'
          ? {
              color: theme.vars.palette.text.primary,
              borderColor: 'var(--studio-control-border)',
              backgroundColor: theme.vars.palette.background.paper,
              '&:hover': {
                borderColor: theme.vars.palette.primary.main,
                color: theme.vars.palette.primary.main,
              },
              '&.Mui-disabled': { backgroundColor: 'transparent' },
            }
          : {},
      text: { paddingInline: 10 },
    },
  },
  MuiIconButton: { styleOverrides: { root: { borderRadius: 9 } } },
  MuiTextField: { defaultProps: { variant: 'outlined', size: 'small', fullWidth: true } },
  MuiInputBase: {
    styleOverrides: {
      root: ({ theme }) => ({
        fontSize: '0.9375rem',
        [theme.breakpoints.down('sm')]: { fontSize: '1rem' },
        '& input:placeholder-shown': { textOverflow: 'ellipsis' },
        '& input::placeholder, & textarea::placeholder': {
          color: theme.vars.palette.text.secondary,
          opacity: 0.85,
        },
      }),
    },
  },
  MuiOutlinedInput: {
    styleOverrides: {
      root: ({ theme }) => ({
        borderRadius: 10,
        backgroundColor: theme.vars.palette.background.paper,
        transition: theme.transitions.create('box-shadow', { duration: 140 }),
        // Keep the caret over its clickable value. The actions occupy their own intrinsic-width column.
        '&.MuiInputBase-adornedEnd:has(> .MuiSelect-select)': {
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr) auto',
          paddingInlineEnd: 6,
          '& > .MuiSelect-select.MuiSelect-select': {
            gridArea: '1 / 1',
            width: 'auto',
            minWidth: 0,
            paddingInlineEnd: 32,
          },
          '& > .MuiSelect-icon': {
            gridArea: '1 / 1',
            position: 'static',
            justifySelf: 'end',
            marginInlineEnd: 4,
          },
          '& > .MuiInputAdornment-root': {
            gridArea: '1 / 2',
            position: 'static',
            transform: 'none',
            margin: 0,
            '& .MuiIconButton-edgeEnd': { marginInlineEnd: 0 },
          },
        },
        '&:hover:not(.Mui-error, .Mui-disabled) .MuiOutlinedInput-notchedOutline': {
          borderColor: theme.vars.palette.text.secondary,
        },
        '&.Mui-focused': { boxShadow: '0 0 0 3px ' + theme.vars.palette.action.focus },
        '&.Mui-focused.Mui-error': {
          boxShadow: '0 0 0 3px ' + theme.alpha(theme.vars.palette.error.main, 0.16),
        },
        '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderWidth: 1.5 },
        '&.Mui-disabled': { backgroundColor: theme.vars.palette.action.disabledBackground },
      }),
      notchedOutline: { borderColor: 'var(--studio-control-border)' },
    },
  },
  MuiFormHelperText: {
    styleOverrides: {
      root: { marginInline: 4, marginTop: 5, lineHeight: 1.5, overflowWrap: 'anywhere' },
    },
  },
  MuiSwitch: {
    styleOverrides: {
      root: ({ theme, ownerState }) => {
        const small = ownerState.size === 'small';
        return {
          width: small ? 44 : 52,
          height: small ? 30 : 36,
          padding: 6,
          '& .MuiSwitch-track': {
            borderRadius: 20,
            backgroundColor: theme.vars.palette.grey[500],
            opacity: 1,
          },
          '& .MuiSwitch-switchBase': {
            padding: 9,
            '&.Mui-checked': { transform: small ? 'translateX(14px)' : 'translateX(16px)' },
            '&.Mui-checked + .MuiSwitch-track': { opacity: 1 },
            '&.Mui-disabled + .MuiSwitch-track': { opacity: 0.38 },
          },
          '& .MuiSwitch-thumb': {
            width: small ? 12 : 18,
            height: small ? 12 : 18,
            backgroundColor: theme.vars.palette.common.white,
            boxShadow: '0 1px 3px #0b253d30',
          },
        };
      },
    },
  },
  MuiToggleButton: {
    styleOverrides: {
      root: ({ theme }) => ({
        color: theme.vars.palette.text.secondary,
        '&.Mui-selected': {
          color: theme.vars.palette.primary.main,
          backgroundColor: theme.vars.palette.action.selected,
        },
      }),
    },
  },
  MuiTabs: { styleOverrides: { indicator: { height: 3, borderRadius: '3px 3px 0 0' } } },
  MuiTab: {
    styleOverrides: {
      root: ({ theme }) => ({
        minHeight: 48,
        paddingInline: 16,
        '&:hover': { backgroundColor: theme.vars.palette.action.hover },
      }),
    },
  },
};
