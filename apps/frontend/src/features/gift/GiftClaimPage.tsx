import type { GiftView } from '@dropvault/contracts';
import type { ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ApiError } from '../../api/client';
import {
  Alert,
  Anchor,
  Button,
  Card,
  Center,
  EmptyState,
  ErrorState,
  toast,
  formatDateTime,
  QrCode,
  Skeleton,
  Stack,
  Text,
  Title,
} from '../../ui';
import { useLogout } from '../auth/useSession';
import { unitsLabel } from '../purchases/usePurchases';
import { useClaimGift, useGift } from './useGift';

const purchasesLink = (
  <Anchor component={Link} to="/purchases">
    Open My purchases
  </Anchor>
);

function Expired() {
  return <EmptyState title="This gift link has expired" hint="The units are still yours: see My purchases." action={purchasesLink} />;
}

/** The likely cause of a 404 is being logged in as someone else: log out and come back to this link. */
function NotFound({ token }: { token: string }) {
  const logout = useLogout();
  const navigate = useNavigate();
  return (
    <EmptyState
      title="Gift not found"
      hint="Check the link, or log in as the account the gift was sent to."
      action={
        <Button
          variant="light"
          loading={logout.isPending}
          onClick={() =>
            logout.mutate(undefined, {
              onSuccess: () => navigate(`/login?next=${encodeURIComponent(`/gift/${token}`)}`),
              onError: () => toast.error('Could not log out. Try again.'),
            })
          }
        >
          Log in as another account
        </Button>
      }
    />
  );
}

function GiftSummary({ gift, children }: { gift: GiftView; children: ReactNode }) {
  return (
    <Card withBorder padding="lg" maw={480}>
      <Stack gap="sm">
        <Text c="dimmed">A gift from {gift.fromDisplayName}</Text>
        <Title order={3}>{gift.offerTitle}</Title>
        <Text>{unitsLabel(gift.qty, gift.serials)}</Text>
        {children}
      </Stack>
    </Card>
  );
}

/**
 * `/gift/:token` (login required: a claim is bound to the recipient's account). Claiming moves no units,
 * they are already the recipient's; it only marks the gift received.
 */
export function GiftClaimPage() {
  const { token = '' } = useParams();
  const gift = useGift(token);
  const claim = useClaimGift(token);

  if (gift.isPending) return <Skeleton lines={3} height={24} />;
  // A claim can 404 too (e.g. the order was refunded after the page loaded): same dead end as a GET 404.
  const notFound = [gift.error, claim.error].some((e) => e instanceof ApiError && e.status === 404);
  if (notFound) return <NotFound token={token} />;
  if (gift.error instanceof ApiError && gift.error.code === 'GIFT_EXPIRED') return <Expired />;
  // Any other failed refresh keeps the gift (and its receipt) on screen; only a first load fails the page.
  if (gift.error && !gift.data) {
    return <ErrorState error={gift.error} onRetry={() => void gift.refetch()} retrying={gift.isFetching} />;
  }
  if (claim.error instanceof ApiError && claim.error.code === 'GIFT_EXPIRED') return <Expired />;

  const g = gift.data;
  const refreshFailed = gift.error && (
    <Text c="red" size="sm" role="status">
      Could not refresh this gift; showing the last known state.
    </Text>
  );
  if (g.claimedAt) {
    return (
      <GiftSummary gift={g}>
        {refreshFailed}
        <Title order={4}>{claim.isSuccess ? 'Gift claimed' : `Already claimed on ${formatDateTime(g.claimedAt)}`}</Title>
        <Center>
          <QrCode value={g.receiptId} />
        </Center>
        <Text size="sm" c="dimmed">
          Receipt ID <Text span ff="monospace">{g.receiptId}</Text>
        </Text>
        {purchasesLink}
      </GiftSummary>
    );
  }
  const otherError = claim.error && !(claim.error instanceof ApiError && claim.error.code === 'GIFT_ALREADY_CLAIMED');
  return (
    <GiftSummary gift={g}>
      {refreshFailed}
      <Text c="dimmed">Claim by {formatDateTime(g.expiresAt)}</Text>
      {otherError && (
        <Alert color="red" title="Could not claim the gift">
          {claim.error.message}
        </Alert>
      )}
      <Button onClick={() => claim.mutate()} loading={claim.isPending}>
        Claim gift
      </Button>
    </GiftSummary>
  );
}
