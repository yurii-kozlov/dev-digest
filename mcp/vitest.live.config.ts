import { defineConfig } from 'vitest/config';
import base from './vitest.config';

// Standalone (not mergeConfig): mergeConfig concatenates include/exclude arrays,
// so the base `**/*.live.test.ts` exclude would hide the live suite.
export default defineConfig({
  resolve: base.resolve,
  test: {
    globals: true,
    environment: 'node',
    include: ['test/**/*.live.test.ts'],
    exclude: ['**/node_modules/**'],
    testTimeout: 150_000,
  },
});
