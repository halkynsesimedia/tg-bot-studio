import { expect, test } from 'bun:test';
import { getContrastRatio } from '@mui/material/styles';
import { studioTheme } from '../../studioTheme';

for (const mode of ['light', 'dark'] as const) {
  test(mode + ' text, actions and status labels stay readable on both surfaces', () => {
    const { palette } = studioTheme.colorSchemes[mode]!;
    const { background, text, primary, secondary, info, success, warning, error } = palette;
    expect(background.default).not.toBe(background.paper);
    for (const surface of [background.default, background.paper]) {
      for (const ink of [
        text.primary,
        text.secondary,
        primary.main,
        secondary.main,
        info.main,
        success.main,
        warning.main,
        error.main,
      ]) {
        expect(getContrastRatio(ink, surface)).toBeGreaterThanOrEqual(4.5);
      }
    }
    for (const color of [primary, secondary, info, success, warning, error]) {
      expect(getContrastRatio(color.contrastText, color.main)).toBeGreaterThanOrEqual(4.5);
    }
    expect(getContrastRatio(primary.contrastText, primary.dark)).toBeGreaterThanOrEqual(4.5);
  });
}
