import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { GiftView } from '@dropvault/contracts';
import { api, ApiError } from '../../api/client';
import { purchasesKey } from '../purchases/usePurchases';

export const giftKey = (token: string) => ['gift', token] as const;

/** The recipient's view of a gift; 404 for anyone else (same answer as an unknown token), 410 once an unclaimed link expired. */
export function useGift(token: string) {
  return useQuery({ queryKey: giftKey(token), queryFn: () => api<GiftView>(`/gifts/${token}`) });
}

/** Single use: the server's conditional UPDATE decides. A lost race (409) just re-reads the gift, which is now claimed. */
export function useClaimGift(token: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api<GiftView>(`/gifts/${token}/claim`, { method: 'POST' }),
    onSuccess: (view) => {
      client.setQueryData(giftKey(token), view);
      void client.invalidateQueries({ queryKey: purchasesKey });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'GIFT_ALREADY_CLAIMED') {
        void client.invalidateQueries({ queryKey: giftKey(token) });
      }
    },
  });
}
