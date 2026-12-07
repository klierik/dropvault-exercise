import { loadEnv } from './env.js';
import { buildServer } from './server.js';

const env = loadEnv();
const { app } = buildServer({ env, logger: true });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void app.close().then(() => process.exit(0)));
}

await app.listen({ port: env.PORT, host: '0.0.0.0' });
