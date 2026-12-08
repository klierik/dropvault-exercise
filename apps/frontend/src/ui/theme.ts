import { createTheme, type MantineColorsTuple } from '@mantine/core';

/**
 * DropVault theme. The app never ships Mantine's default look: own primary (a deep violet,
 * "vault"), radius, type, and component defaults. Light scheme only (dark text on light).
 */
const vault: MantineColorsTuple = [
  '#f4f0ff',
  '#e4dcfb',
  '#c6b5f3',
  '#a68aec',
  '#8b66e5',
  '#7a4fe1',
  '#7043e0',
  '#5f35c7',
  '#542eb3',
  '#47259e',
];

/** Warm accent for "upcoming" and countdowns. */
const ember: MantineColorsTuple = [
  '#fff4e6',
  '#ffe6cc',
  '#ffcb94',
  '#ffad5c',
  '#ff942e',
  '#ff8412',
  '#ff7b00',
  '#e36900',
  '#ca5c00',
  '#b04d00',
];

const fontStack = "'Inter', 'Segoe UI', system-ui, -apple-system, 'Helvetica Neue', Arial, sans-serif";

export const theme = createTheme({
  primaryColor: 'vault',
  primaryShade: 7,
  colors: { vault, ember },
  defaultRadius: 'md',
  // Buttons, checkboxes and the like show a hand cursor (Mantine's default is the arrow).
  cursorType: 'pointer',
  fontFamily: fontStack,
  fontFamilyMonospace: "'JetBrains Mono', ui-monospace, 'SFMono-Regular', Menlo, monospace",
  headings: { fontFamily: fontStack, fontWeight: '700' },
  black: '#1b1530',
  components: {
    Button: { defaultProps: { radius: 'md', fw: 600 } },
    Input: { defaultProps: { radius: 'md' } },
    InputWrapper: { defaultProps: { inputWrapperOrder: ['label', 'input', 'description', 'error'] } },
    Badge: { defaultProps: { radius: 'sm', variant: 'light', tt: 'none', fw: 600 } },
    Card: { defaultProps: { radius: 'lg', withBorder: true, padding: 'lg', shadow: 'xs' } },
  },
});
