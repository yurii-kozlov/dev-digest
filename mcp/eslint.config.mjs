// ESLint flat config (TS, ESM, Node). Errors fail CI.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['node_modules/**', 'dist/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,js,mjs}'],
    languageOptions: { globals: { ...globals.node } },
    rules: {
      // stdout carries JSON-RPC only: console.log/info/debug would corrupt the stream.
      'no-console': ['error', { allow: ['error', 'warn'] }],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // The domain is pure: no SDK, no HTTP client, no tool wiring.
    files: ['src/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['@modelcontextprotocol/*'], message: 'domain must not depend on the MCP SDK.' },
            { group: ['**/api/*', '../api/*'], message: 'domain must not import the API client.' },
            { group: ['**/tools/*', '../tools/*'], message: 'domain must not import tools.' },
          ],
        },
      ],
    },
  },
);
