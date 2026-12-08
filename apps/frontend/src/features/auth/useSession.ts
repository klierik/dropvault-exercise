import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { LoginRequest, SessionUser } from '@dropvault/contracts';
import { api, ApiError } from '../../api/client';

export const sessionKey = ['session'] as const;

/** The logged-in user from GET /me; null when there is no session (401 is an answer, not an error). */
export function useSession(): { user: SessionUser | null; isPending: boolean } {
  const { data, isPending } = useQuery({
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
  return { user: data ?? null, isPending };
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
