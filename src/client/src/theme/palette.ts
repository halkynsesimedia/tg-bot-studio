import { alpha, type PaletteMode, type PaletteOptions } from '@mui/material/styles';

const grey = {
  50: '#f7fafd',
  100: '#eef3f8',
  200: '#dce5ed',
  300: '#c5d2dd',
  400: '#92a8b9',
  500: '#70869b',
  600: '#52697d',
  700: '#405466',
  800: '#243447',
  900: '#17212b',
};

export function studioPalette(mode: PaletteMode): PaletteOptions {
  const dark = mode === 'dark';
  const ink = dark ? '#f1f6fb' : '#172636';
  const primary = dark ? '#77baf2' : '#2b5278';
  // Explicit foregrounds keep filled controls readable when their hue changes between modes.
  const contrastText = dark ? '#0b2033' : '#ffffff';
  return {
    mode,
    grey,
    background: dark
      ? { default: '#0e1621', paper: grey[900] }
      : { default: '#f2f6fa', paper: '#ffffff' },
    text: { primary: ink, secondary: dark ? '#a1b7ca' : grey[600], disabled: alpha(ink, 0.43) },
    divider: dark ? '#2a3b4c' : grey[200],
    primary: {
      main: primary,
      light: dark ? '#a4d6ff' : '#40749f',
      dark: dark ? '#5ba5e2' : '#1c4265',
      contrastText,
    },
    secondary: { main: dark ? '#9ec9d2' : '#356574', contrastText },
    success: { main: dark ? '#62d6a6' : '#087450', contrastText },
    info: { main: dark ? '#82c5ff' : '#1667ad', contrastText },
    warning: { main: dark ? '#f7bd68' : '#965306', contrastText },
    error: { main: dark ? '#ff939d' : '#bd3245', contrastText },
    action: {
      active: dark ? '#b0c4d6' : grey[600],
      hover: alpha(ink, dark ? 0.055 : 0.04),
      selected: alpha(primary, dark ? 0.15 : 0.09),
      focus: alpha(primary, 0.16),
      disabled: alpha(ink, 0.4),
      disabledBackground: alpha(ink, 0.08),
    },
  };
}
