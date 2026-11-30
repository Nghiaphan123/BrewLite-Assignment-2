import { defineConfig } from 'vitest/config';
import tsconfigPaths from 'vite-tsconfig-paths';
import { e2eDatabaseUrl } from './test/setup/e2e-database.js';

export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    testTimeout: 30000,
    hookTimeout: 30000,
    globalSetup: ['./test/setup/global-setup.ts'],
    // E2E rows never reach the database used for local development and demos.
    // The API refuses to start without a JWT_SECRET of 32+ characters.
    env: {
      DATABASE_URL: e2eDatabaseUrl(),
      JWT_SECRET: process.env.JWT_SECRET ?? 'e2e-only-jwt-secret-not-used-anywhere-else',
    },
  },
});
