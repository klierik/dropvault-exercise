import { MutationCache, QueryCache, QueryClient, type DefaultOptions } from '@tanstack/react-query';
import { ApiError } from '../api/client';
import { sessionKey } from '../features/auth/useSession';

/**
 * Retry policy: a 5xx or a network failure is retried once (a blip behind nginx), a 4xx never (the
 * answer will not change). TanStack's default of 3 retries kept a failed page on a skeleton for ~7 s.
 */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status < 500) return false;
  return failureCount < 1;
}

/**
 * The app's query client. A 401 from any query or mutation means the session lapsed (cookie expired
 * or cleared): the session becomes null, so ProtectedRoute sends the user to /login?next=… instead of
 * every page showing its own error, and every other cached answer is dropped. GET /me itself answers 401 with
 * null, so this never loops.
 */
export function createQueryClient(queries: DefaultOptions['queries'] = {}): QueryClient {
  const endSessionOn401 = (error: unknown): void => {
    if (!(error instanceof ApiError) || error.status !== 401) return;
    // Like logout: nothing of the lapsed user's data may survive for whoever logs in next on this browser.
    client.removeQueries({ predicate: (q) => q.queryKey[0] !== sessionKey[0] });
    client.setQueryData(sessionKey, null);
  };
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: endSessionOn401 }),
    mutationCache: new MutationCache({ onError: endSessionOn401 }),
    defaultOptions: { queries: { retry: shouldRetry, ...queries } },
  });
  return client;
}
