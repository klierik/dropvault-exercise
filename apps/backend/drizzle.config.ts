import { defineConfig } from 'drizzle-kit';

// Generation is offline (schema diff only); migrations are applied by src/db/migrate.ts at boot.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema.ts',
  out: './src/db/migrations',
});
