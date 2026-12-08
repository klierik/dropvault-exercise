import { MutationCache, QueryCache, QueryClient, type DefaultOptions } from '@tanstack/react-query';
import { ApiError } from '../api/client';
import { sessionKey } from '../features/auth/useSession';

/**
 * The app's query client. A 401 from any query or mutation means the session lapsed (cookie expired
 * or cleared): the session becomes null, so ProtectedRoute sends the user to /login?next=… instead of
 * every page showing its own error. GET /me itself answers 401 with null, so this never loops.
 */
export function createQueryClient(queries: DefaultOptions['queries'] = {}): QueryClient {
  const endSessionOn401 = (error: unknown): void => {
    if (error instanceof ApiError && error.status === 401) client.setQueryData(sessionKey, null);
  };
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: endSessionOn401 }),
    mutationCache: new MutationCache({ onError: endSessionOn401 }),
    defaultOptions: { queries },
  });
  return client;
}
