import { z } from 'zod';

// The only place that reads process.env. Defaults are dev-only conveniences, never production secrets.
const DEV_SECRET = 'dev-only-change-me';

const EnvSchema = z.object({
  PORT: z.coerce.number().int().min(0).max(65_535).default(4000),
  /** HMAC key for X-Signature; the backend's WEBHOOK_SECRET. */
  WEBHOOK_SECRET: z.string().min(1).default(DEV_SECRET),
  /** Key the backend sends as X-Api-Key on server-to-server calls. */
  PAYMENT_MOCK_API_KEY: z.string().min(1).default(DEV_SECRET),
  /** Base URL the browser reaches the mock at; payUrl is built from it. */
  PUBLIC_URL: z.url().default('http://localhost:4000'),
  /** Delay before the webhook of a "Slow" payment. */
  SLOW_DELAY_MS: z.coerce.number().int().min(0).default(30_000),
});

export type MockEnv = z.infer<typeof EnvSchema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): MockEnv {
  const result = EnvSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid environment:\n  ${problems.join('\n  ')}`);
  }
  return result.data;
}
