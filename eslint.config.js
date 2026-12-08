import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['**/node_modules/**', '**/dist/**', '**/dist-seed/**', '**/coverage/**', '.claude/**', '.omc/**', '.history/**', '.superpowers/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // Node scripts and configs at the repo root (git hooks helpers, tool configs).
    files: ['scripts/**/*.mjs', '*.{js,mjs,ts}'],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['apps/frontend/src/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['apps/frontend/*.{js,cjs,ts}'],
    languageOptions: { globals: globals.node },
  },
  {
    // The themed layer in src/ui is the only door to Mantine: features import from src/ui,
    // so the default Mantine look cannot leak in.
    files: ['apps/frontend/src/**/*.{ts,tsx}'],
    ignores: ['apps/frontend/src/ui/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['@mantine/*'], message: 'Import UI from src/ui (the themed layer), never @mantine/* directly.' }] },
      ],
    },
  },
);
