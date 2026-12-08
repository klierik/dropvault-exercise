import { MutationObserver } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/client';
import { sessionKey } from '../features/auth/useSession';
import { createQueryClient, shouldRetry } from './query-client';

const PLAYER = { id: 'u1', email: 'p@dropvault.test', role: 'player', displayName: 'P' };
const lapsed = (): never => {
  throw new ApiError(401, 'UNAUTHENTICATED', 'session expired');
};

describe('createQueryClient', () => {
  it('a 401 from any query ends the session (ProtectedRoute then sends the user to login)', async () => {
    const client = createQueryClient({ retry: false });
    client.setQueryData(sessionKey, PLAYER);
    await client.fetchQuery({ queryKey: ['purchases'], queryFn: lapsed }).catch(() => {});
    expect(client.getQueryData(sessionKey)).toBeNull();
  });

  it("a 401 drops the previous user's cached data, so the next login never sees it", async () => {
    const client = createQueryClient({ retry: false });
    client.setQueryData(sessionKey, PLAYER);
    client.setQueryData(['me', 'reservations'], [{ reservationId: 'r1' }]);
    client.setQueryData(['purchases'], [{ orderId: 'o1' }]);
    await client.fetchQuery({ queryKey: ['order', 'o1'], queryFn: lapsed }).catch(() => {});
    expect(client.getQueryData(['me', 'reservations'])).toBeUndefined();
    expect(client.getQueryData(['purchases'])).toBeUndefined();
    expect(client.getQueryData(sessionKey)).toBeNull();
  });

  it('a 401 from a mutation ends the session too', async () => {
    const client = createQueryClient({ retry: false });
    client.setQueryData(sessionKey, PLAYER);
    await new MutationObserver(client, { mutationFn: async () => lapsed() }).mutate().catch(() => {});
    expect(client.getQueryData(sessionKey)).toBeNull();
  });

  it('other errors leave the session alone', async () => {
    const client = createQueryClient({ retry: false });
    client.setQueryData(sessionKey, PLAYER);
    await client
      .fetchQuery({ queryKey: ['offers'], queryFn: () => Promise.reject(new ApiError(409, 'SOLD_OUT', 'x')) })
      .catch(() => {});
    expect(client.getQueryData(sessionKey)).toEqual(PLAYER);
  });
});

describe('shouldRetry', () => {
  it('retries a server or network failure once, never a client error', () => {
    expect(shouldRetry(0, new ApiError(502, 'INTERNAL', 'bad gateway'))).toBe(true);
    expect(shouldRetry(1, new ApiError(502, 'INTERNAL', 'bad gateway'))).toBe(false);
    expect(shouldRetry(0, new TypeError('Failed to fetch'))).toBe(true);
    expect(shouldRetry(0, new ApiError(404, 'NOT_FOUND', 'gone'))).toBe(false);
    expect(shouldRetry(0, new ApiError(409, 'SOLD_OUT', 'sold out'))).toBe(false);
  });
});
