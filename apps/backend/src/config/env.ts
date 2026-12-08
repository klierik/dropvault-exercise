import { RESERVATION_TTL_MAX_SECONDS, RESERVATION_TTL_MIN_SECONDS } from '@dropvault/contracts';
import { z } from 'zod';

// The only place that reads process.env. Defaults are dev-only conveniences, never production secrets.
const DEV_SECRET = 'dev-only-change-me';

const EnvSchema = z
  .object({
    // Only 'production' changes anything here: it forbids the controllable clock and the dev-only secrets (refines below).
    NODE_ENV: z.string().default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    DATABASE_URL: z.url().default('postgres://dropvault:dropvault@localhost:5432/dropvault'),
    DATABASE_URL_TEST: z.url().default('postgres://dropvault:dropvault@localhost:5432/dropvault_test'),
    JWT_SECRET: z.string().min(1).default(DEV_SECRET),
    WEBHOOK_SECRET: z.string().min(1).default(DEV_SECRET),
    PAYMENT_MOCK_URL: z.url().default('http://localhost:4000'),
    PAYMENT_MOCK_API_KEY: z.string().min(1).default(DEV_SECRET),
    PUBLIC_API_URL: z.url().default('http://localhost:3000'),
    FRONTEND_URL: z.url().default('http://localhost:5173'),
    CLOCK_MODE: z.enum(['system', 'controllable']).default('system'),
    // Same range as a drop's own TTL in the admin API, so a default can always be set back by PATCH.
    RESERVATION_TTL_SECONDS: z.coerce
      .number()
      .int()
      .min(RESERVATION_TTL_MIN_SECONDS)
      .max(RESERVATION_TTL_MAX_SECONDS)
      .default(420),
    GIFT_CLAIM_TTL_HOURS: z.coerce.number().int().positive().default(72),
    SWEEP_INTERVAL_MS: z.coerce.number().int().positive().default(15_000),
    // `pnpm seed` wipes DATABASE_URL; it refuses a non-local host unless this is 'true'.
    SEED_ALLOW_REMOTE: z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),
  })
  // The controllable clock mounts the /__test API (clock advance, reseed that wipes the database): dev stacks only.
  .refine((e) => !(e.NODE_ENV === 'production' && e.CLOCK_MODE === 'controllable'), {
    path: ['CLOCK_MODE'],
    message: 'controllable is not allowed when NODE_ENV=production',
  })
  // The dev defaults are public: with them anyone could sign an admin JWT or a payment.succeeded webhook.
  .superRefine((e, ctx) => {
    if (e.NODE_ENV !== 'production') return;
    for (const key of SECRET_KEYS) {
      if (e[key] === DEV_SECRET) {
        ctx.addIssue({ code: 'custom', path: [key], message: `must be set to a real secret when NODE_ENV=production` });
      }
    }
  });

const SECRET_KEYS = ['JWT_SECRET', 'WEBHOOK_SECRET', 'PAYMENT_MOCK_API_KEY'] as const;

export type Env = z.infer<typeof EnvSchema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = EnvSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Invalid environment:\n  ${problems.join('\n  ')}`);
  }
  return result.data;
}

export const env: Env = parseEnv(process.env);
