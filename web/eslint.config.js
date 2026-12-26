import {
  base,
  browser,
  perfectionist,
  prettier,
  solid,
  typescript,
} from 'eslint-config-imperium';

const config = [
  { ignores: ['dist', 'vite.config.ts'] },
  ...base,
  browser,
  solid,
  typescript,
  prettier,
  perfectionist,
  {
    rules: {
      // Older browsers lack these methods and nothing polyfills them, so the
      // page would crash.
      'e18e/prefer-get-or-insert': 'off',
      'unicorn/prefer-iterator-to-array': 'off',
    },
  },
];

export default config;
