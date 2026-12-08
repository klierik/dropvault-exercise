import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { LoginRequest, SessionUser } from '@dropvault/contracts';
import { api, ApiError } from '../../api/client';

export const sessionKey = ['session'] as const;

export interface Session {
  /** null when there is no session (401 is an answer, not an error). */
  user: SessionUser | null;
  isPending: boolean;
  /** GET /me failed for another reason (backend down, 5xx): the session is unknown, not absent. */
  error: Error | null;
  refetch: () => void;
}

/** The logged-in user from GET /me. */
export function useSession(): Session {
  const { data, isPending, error, refetch } = useQuery({
    queryKey: sessionKey,
    queryFn: async () => {
      try {
        return await api<SessionUser>('/me');
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    retry: false,
    staleTime: 60_000,
  });
  return { user: data ?? null, isPending, error, refetch: () => void refetch() };
}

export function useLogin() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: LoginRequest) => api<SessionUser>('/auth/login', { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: (user) => client.setQueryData(sessionKey, user),
  });
}

export function useLogout() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>('/auth/logout', { method: 'POST' }),
    onSettled: () => {
      client.clear(); // nothing of the previous user's data may survive the logout
      client.setQueryData(sessionKey, null);
    },
  });
}
