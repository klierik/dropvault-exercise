import type { MyLimitView, OfferDetail, ReserveRequest } from '@dropvault/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ApiError } from '../../api/client';
import {
  Anchor,
  Button,
  Card,
  Countdown,
  EmptyState,
  ErrorState,
  formatPrice,
  Group,
  NumberInput,
  SerialPicker,
  Skeleton,
  Stack,
  StateBadge,
  Text,
  TextInput,
  Title,
  toast,
} from '../../ui';
import { useSession } from '../auth/useSession';
import { offerKey, useMyLimit, useOffer, useReserve, useUnits } from './useDrop';

/** `/drops/:id`: details for everyone; reserving needs a session. */
export function DropPage() {
  const { id = '' } = useParams();
  const offer = useOffer(id);
  const client = useQueryClient();

  if (offer.isPending) return <Skeleton lines={6} height={24} />;
  // A failed background refresh keeps the last good data on screen (and the player's input); only a first load fails the page.
  if (offer.error && !offer.data) {
    // A malformed id in a hand-typed URL (400 VALIDATION) is as missing as an unknown one.
    if (offer.error instanceof ApiError && (offer.error.status === 404 || offer.error.code === 'VALIDATION')) {
      return (
        <EmptyState
          title="Drop not found"
          action={
            <Anchor component={Link} to="/">
              Back to all drops
            </Anchor>
          }
        />
      );
    }
    return <ErrorState error={offer.error} onRetry={() => void offer.refetch()} retrying={offer.isFetching} />;
  }

  const o = offer.data;
  // The opening countdown ran out: ask the server whether the drop is live now.
  const refreshOnOpen = () => void client.invalidateQueries({ queryKey: offerKey(o.id) });
  return (
    <Stack gap="lg">
      <Stack gap={4}>
        <Group gap="sm">
          <Title order={2}>{o.title}</Title>
          <StateBadge state={o.state} paused={o.paused} />
        </Group>
        <Text c="dimmed">
          {o.gameName} · {o.category.replace('_', ' ')} · {formatPrice(o.priceCents)} each
        </Text>
      </Stack>
      {offer.error && (
        <Text c="red" size="sm" role="status">
          Could not refresh this drop; showing the last known state.
        </Text>
      )}
      {o.description && <Text>{o.description}</Text>}
      <Group gap="xl">
        <Text>
          <b>{o.available}</b> of {o.stockTotal} available
        </Text>
        <Text>Limit {o.perPlayerLimit} per player</Text>
        {/* Shown to everyone, logged in or not: the countdown to opening is part of the drop, not of the form. */}
        {o.state === 'upcoming' && (
          <Text>
            Opens in <Countdown to={o.opensAt} onDone={refreshOnOpen} />
          </Text>
        )}
        {o.state === 'live' && (
          <Text>
            Ends in <Countdown to={o.endsAt} />
          </Text>
        )}
      </Group>
      <ReservePanel offer={o} />
    </Stack>
  );
}

function ReservePanel({ offer }: { offer: OfferDetail }) {
  const session = useSession();
  const loggedIn = session.user !== null;
  const myLimit = useMyLimit(offer.id, loggedIn, offer.state === 'live');

  if (session.isPending) return <Skeleton lines={2} />;
  if (!loggedIn) {
    const next = encodeURIComponent(`/drops/${offer.id}`);
    return (
      <Card withBorder>
        <Anchor component={Link} to={`/login?next=${next}`} fw={600}>
          Log in to reserve
        </Anchor>
      </Card>
    );
  }
  if (myLimit.isPending) return <Skeleton lines={2} />;
  if (myLimit.error && !myLimit.data) return <ErrorState error={myLimit.error} onRetry={() => void myLimit.refetch()} />;
  return <ReserveForm offer={offer} myLimit={myLimit.data} />;
}

/** Why Reserve is off, or null when the drop takes reservations. The server re-checks all of it. */
function blockedReason(offer: OfferDetail, remaining: number): ReactNode {
  if (offer.state === 'ended') return 'This drop has ended';
  if (offer.paused) return 'Sales are paused';
  // The countdown itself sits in the page header, where it also refetches the drop when it runs out.
  if (offer.state === 'upcoming') return 'Not open yet';
  if (offer.state === 'sold_out') return 'Sold out';
  if (remaining === 0) return "You've reached the limit for this drop";
  return null;
}

function ReserveForm({ offer, myLimit }: { offer: OfferDetail; myLimit: MyLimitView }) {
  const navigate = useNavigate();
  const reserve = useReserve(offer.id);
  const numbered = offer.stockType === 'numbered';
  const units = useUnits(offer.id, numbered, offer.state === 'live');

  const [qty, setQty] = useState(1);
  const [picked, setPicked] = useState<number[]>([]);
  const [giftEmail, setGiftEmail] = useState('');

  // A gift can be sent only while the drop takes reservations; an email typed before a pause or the end is dropped,
  // so it can never go out with a later reserve (state adjusted during render).
  const giftable = offer.state === 'live' && !offer.paused;
  if (!giftable && giftEmail !== '') setGiftEmail('');

  // A gift counts toward the recipient's limit, which this page cannot know: cap by the drop's limit, the server decides.
  const gifting = giftable && giftEmail.trim() !== '';
  const remaining = gifting ? offer.perPlayerLimit : myLimit.remaining;
  const maxQty = Math.min(offer.available, remaining);
  const blocked = blockedReason(offer, remaining);
  const canReserve = blocked === null && maxQty > 0;

  // A serial picked earlier that a refetch shows as taken is no longer a valid choice.
  const free = new Set((units.data ?? []).filter((u) => u.state === 'free').map((u) => u.serial));
  const selected = picked.filter((s) => free.has(s));
  // On each new grid, forget picks that are no longer free, so a serial that frees up later does not come back
  // selected behind the player's back (state adjusted during render, React's pattern for derived resets).
  const [seenUnits, setSeenUnits] = useState(units.data);
  if (units.data !== seenUnits) {
    setSeenUnits(units.data);
    if (selected.length !== picked.length) setPicked(selected);
  }

  const submit = (body: Pick<ReserveRequest, 'qty' | 'serials'>): void => {
    const gift = giftable ? giftEmail.trim() : '';
    reserve.mutate(
      { offerId: offer.id, ...body, ...(gift ? { giftEmail: gift } : {}) },
      {
        onSuccess: (r) => navigate(`/reservations/${r.reservationId}`),
        onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not reach the server.'),
      },
    );
  };
  const reserveQty = (): void => submit({ qty: Math.max(1, Math.min(qty, maxQty)) });

  const qtyInput = (label: string) => (
    <NumberInput
      label={label}
      min={1}
      max={maxQty}
      // Shown clamped too: a refetch can lower the max below what was typed.
      value={Math.max(1, Math.min(qty, maxQty))}
      onChange={(v) => setQty(typeof v === 'number' ? v : 1)}
      w={140}
    />
  );

  return (
    <Card withBorder>
      <Stack gap="md">
        <Text c="dimmed" size="sm">
          You hold or own {myLimit.used} of {myLimit.limit}. A reservation lasts {Math.round(offer.reservationTtlSeconds / 60)} minutes and cannot be
          extended.
        </Text>
        {blocked !== null && (
          <Text fw={600} role="status">
            {blocked}
          </Text>
        )}

        {numbered ? (
          <>
            {units.isPending ? (
              <Skeleton lines={4} />
            ) : units.error && !units.data ? (
              <ErrorState error={units.error} onRetry={() => void units.refetch()} />
            ) : (
              <SerialPicker cells={units.data} selected={selected} maxSelectable={canReserve ? maxQty : 0} onChange={setPicked} />
            )}
            <Group align="end">
              <Button disabled={!canReserve || selected.length === 0} loading={reserve.isPending} onClick={() => submit({ serials: selected })}>
                Reserve selected
              </Button>
              {canReserve && qtyInput('How many')}
              <Button variant="light" disabled={!canReserve} loading={reserve.isPending} onClick={reserveQty}>
                Any available
              </Button>
            </Group>
          </>
        ) : (
          <Group align="end">
            {canReserve && qtyInput('Quantity')}
            <Button disabled={!canReserve} loading={reserve.isPending} onClick={reserveQty}>
              Reserve
            </Button>
          </Group>
        )}

        {giftable && (
          <TextInput
            label="Gift to (email, optional)"
            description="Only if the recipient has not reached this drop's limit; checked when you reserve. Counts toward their limit, not yours."
            type="email"
            value={giftEmail}
            onChange={(e) => setGiftEmail(e.currentTarget.value)}
            maw={360}
          />
        )}
      </Stack>
    </Card>
  );
}
