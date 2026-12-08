import { defineConfig } from 'vitest/config';

// Proof tests: HTTP only, against the running stack (API_URL, MOCK_URL); no database, no Nest in process.
// Run with `pnpm --filter backend test:proof`; never part of `pnpm test` (vitest.config.ts excludes test/proof).
export default defineConfig({
  resolve: { conditions: ['source'] },
  test: {
    name: 'backend-proof',
    include: ['test/proof/**/*.proof.test.ts'],
    // The proofs share one backend and its clock; one file at a time.
    fileParallelism: false,
    testTimeout: 120_000,
    hookTimeout: 30_000,
    // Explicit: the PROOF lines must print for passing tests too, whatever reporter the environment picks.
    reporters: ['default'],
    silent: false,
  },
});
