import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist/',
      '.cache/',
      'test-results/',
      'coverage/',
      // Le kit de banc et sa copie : tels quels.
      'tests/e2e/kit/',
      'tests/e2e/module-essai/repos.mjs',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
);
