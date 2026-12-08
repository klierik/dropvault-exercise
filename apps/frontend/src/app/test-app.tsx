import { QueryClientProvider, type DefaultOptions } from '@tanstack/react-query';
import { render, type RenderResult } from '@testing-library/react';
import { vi } from 'vitest';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { UiProvider } from '../ui';
import { routes } from '../router';
import { createQueryClient } from './query-client';

/** `raw` sends a non-JSON body (e.g. nginx's HTML error page) instead of `body`. */
type Reply = { status: number; body?: unknown; raw?: string };

/** Stubs fetch with a reply per "METHOD /path" (path without the /api base). Unknown → 404. */
export function stubApi(replies: Record<string, Reply>): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${url.replace(/^\/api/, '')}`;
      const reply = replies[key] ?? { status: 404, body: { error: { code: 'NOT_FOUND', message: 'not found' } } };
      if (reply.raw !== undefined) return new Response(reply.raw, { status: reply.status, headers: { 'Content-Type': 'text/html' } });
      return new Response(reply.body === undefined ? null : JSON.stringify(reply.body), {
        status: reply.status,
        headers: { 'Content-Type': 'application/json' },
      });
    }),
  );
}

export const PLAYER = { id: 'u1', email: 'player1@dropvault.test', role: 'player', displayName: 'Player 1' } as const;
export const ADMIN = { id: 'u0', email: 'admin@dropvault.test', role: 'admin', displayName: 'Admin' } as const;
export const UNAUTHENTICATED: Reply = { status: 401, body: { error: { code: 'UNAUTHENTICATED', message: 'log in' } } };

/** The real route table in memory, with fresh query cache. */
/** `queries` overrides the test default (no retries), e.g. `{ retry: shouldRetry }` to test the app's real retry policy. */
export function renderApp(
  path: string,
  queries: DefaultOptions['queries'] = { retry: false },
): RenderResult & { router: ReturnType<typeof createMemoryRouter> } {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const client = createQueryClient(queries);
  const result = render(
    <QueryClientProvider client={client}>
      <UiProvider env="test">
        <RouterProvider router={router} />
      </UiProvider>
    </QueryClientProvider>,
  );
  return Object.assign(result, { router });
}
