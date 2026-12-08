import react from '@vitejs/plugin-react';
import { defaultClientConditions } from 'vite';
import { defineConfig } from 'vitest/config';

// The backend has no /api prefix: the dev proxy (and nginx in compose) strip it. Same origin, so the
// session cookie (SameSite=lax) and the X-Server-Now header need no CORS.
const apiTarget = process.env.VITE_API_PROXY ?? 'http://localhost:3000';

export default defineConfig({
  plugins: [react()],
  // `source`: use @dropvault/contracts from its TypeScript sources, no prebuilt dist needed.
  resolve: { conditions: ['source', ...defaultClientConditions] },
  build: {
    rolldownOptions: {
      output: {
        // Vendor code in its own long-cached chunks (nginx caches /assets/ for a year): an app-only
        // change then re-downloads only the small app chunk. Also keeps every chunk under 500 kB.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|react-router|scheduler)[\\/]/ },
            { name: 'mantine', test: /node_modules[\\/](@mantine|@floating-ui|dayjs)[\\/]/ },
            { name: 'vendor', test: /node_modules[\\/]/ },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: apiTarget, changeOrigin: true, rewrite: (p) => p.replace(/^\/api/, '') },
    },
  },
  test: {
    name: 'frontend',
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test-setup.ts'],
    // A browser zone other than UTC, so tests catch local-vs-UTC mix-ups (DateTimeRangePicker).
    env: { TZ: 'America/New_York' },
  },
});
