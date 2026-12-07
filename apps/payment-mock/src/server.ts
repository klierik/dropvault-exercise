import { createHash, timingSafeEqual } from 'node:crypto';
import { type ErrorCode, WEBHOOK_TYPES, type WebhookType } from '@dropvault/contracts';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { z } from 'zod';
import { Deliverer } from './deliver.js';
import type { MockEnv } from './env.js';
import { payPage } from './pages.js';
import { type Payment, type PaymentOutcome, PaymentStore } from './store.js';

export interface ServerDeps {
  env: MockEnv;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
  logger?: boolean;
}

export interface MockServer {
  app: FastifyInstance;
  /** Resolves once every scheduled webhook delivery has finished (tests await it). */
  idle(): Promise<void>;
}

const httpUrl = z.url({ protocol: /^https?$/ });
const CreatePayment = z.strictObject({
  orderId: z.string().min(1).max(100),
  amountCents: z.int().min(1),
  returnUrl: httpUrl,
  webhookUrl: httpUrl,
});
const Deliver = z.strictObject({
  type: z.enum(WEBHOOK_TYPES),
  times: z.int().min(1).max(10).default(1),
  delayMs: z.int().min(0).max(600_000).default(0),
});
const Refund = z.strictObject({ providerPaymentId: z.string().min(1).max(100) });

const PAY_ACTIONS: Record<string, { outcome: PaymentOutcome; type: WebhookType; slow: boolean }> = {
  succeed: { outcome: 'succeeded', type: 'payment.succeeded', slow: false },
  fail: { outcome: 'failed', type: 'payment.failed', slow: false },
  slow: { outcome: 'succeeded', type: 'payment.succeeded', slow: true },
};

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    const message = result.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ');
    throw new HttpError(400, 'VALIDATION', message);
  }
  return result.data;
}

const sha256 = (s: string) => createHash('sha256').update(s).digest();

export function buildServer(deps: ServerDeps): MockServer {
  const { env } = deps;
  const app = Fastify({ logger: deps.logger ?? false });
  const store = new PaymentStore();
  const deliverer = new Deliverer({
    secret: env.WEBHOOK_SECRET,
    fetch: deps.fetch ?? fetch,
    sleep: deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
    now: deps.now ?? (() => new Date()),
    log: (message) => app.log.warn(message),
  });

  // Deliveries of one payment run strictly in the order they were requested (pay-page click, then each /deliver
  // call), each after the previous one finished, its retries and delayMs included. That is what lets a test send
  // `succeeded` ×3 and then a late `failed` with two calls and no waiting in between.
  const pending = new Set<Promise<void>>();
  const queues = new Map<string, Promise<void>>();
  const schedule = (payment: Payment, type: WebhookType, times: number, delayMs: number) => {
    const previous = queues.get(payment.id) ?? Promise.resolve();
    const job: Promise<void> = previous
      .then(() => deliverer.deliver(payment, type, { times, delayMs }))
      .catch((error: unknown) => app.log.error(error, `delivery for ${payment.id} failed`))
      .finally(() => {
        pending.delete(job);
        if (queues.get(payment.id) === job) queues.delete(payment.id);
      });
    queues.set(payment.id, job);
    pending.add(job);
  };

  const apiKey = sha256(env.PAYMENT_MOCK_API_KEY);
  const requireApiKey = async (req: FastifyRequest) => {
    const given = req.headers['x-api-key'];
    if (typeof given !== 'string' || !timingSafeEqual(sha256(given), apiKey)) {
      throw new HttpError(401, 'UNAUTHENTICATED', 'missing or wrong X-Api-Key');
    }
  };

  const findPayment = (id: string): Payment => {
    const payment = store.get(id);
    if (!payment) throw new HttpError(404, 'NOT_FOUND', 'unknown payment');
    return payment;
  };

  // Pay-page buttons post an empty form; the body carries nothing we read.
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, _body, done) =>
    done(null, {}),
  );

  app.setErrorHandler((error: Error & { statusCode?: number }, _req, reply: FastifyReply) => {
    if (error instanceof HttpError) {
      return reply.code(error.status).send({ error: { code: error.code, message: error.message } });
    }
    if (error.statusCode !== undefined && error.statusCode >= 400 && error.statusCode < 500) {
      return reply.code(400).send({ error: { code: 'VALIDATION', message: error.message } });
    }
    app.log.error(error);
    return reply.code(500).send({ error: { code: 'INTERNAL', message: 'internal error' } });
  });
  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'no such route' } }));

  app.post('/payments', { onRequest: requireApiKey }, async (req, reply) => {
    const payment = store.create(parse(CreatePayment, req.body));
    return reply.code(201).send({ providerPaymentId: payment.id, payUrl: `${env.PUBLIC_URL}/pay/${payment.id}` });
  });

  app.get<{ Params: { id: string } }>('/pay/:id', async (req, reply) => {
    const payment = findPayment(req.params.id);
    return reply.type('text/html; charset=utf-8').send(payPage(payment, env.SLOW_DELAY_MS));
  });

  app.post<{ Params: { id: string; action: string } }>('/pay/:id/:action', async (req, reply) => {
    // Own keys only: `constructor` or `toString` must not resolve to an inherited property.
    const action = Object.hasOwn(PAY_ACTIONS, req.params.action) ? PAY_ACTIONS[req.params.action] : undefined;
    if (!action) throw new HttpError(404, 'NOT_FOUND', 'no such action');
    const payment = findPayment(req.params.id);
    // The first click decides; duplicates and out-of-order events come only from /deliver.
    if (payment.outcome === null) {
      payment.outcome = action.outcome;
      schedule(payment, action.type, 1, action.slow ? env.SLOW_DELAY_MS : 0);
    }
    return reply.redirect(payment.returnUrl, 303);
  });

  app.post<{ Params: { id: string } }>('/payments/:id/deliver', { onRequest: requireApiKey }, async (req, reply) => {
    const payment = findPayment(req.params.id);
    const { type, times, delayMs } = parse(Deliver, req.body);
    schedule(payment, type, times, delayMs);
    return reply.code(202).send({ scheduled: times });
  });

  app.post('/refunds', { onRequest: requireApiKey }, async (req) => {
    const payment = findPayment(parse(Refund, req.body).providerPaymentId);
    const alreadyRefunded = payment.refunded;
    payment.refunded = true;
    return { refunded: true, alreadyRefunded };
  });

  return {
    app,
    async idle() {
      while (pending.size > 0) await Promise.allSettled([...pending]);
    },
  };
}
