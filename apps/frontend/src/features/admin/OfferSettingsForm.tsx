import { type OfferDetail, RESERVATION_TTL_MAX_SECONDS, RESERVATION_TTL_MIN_SECONDS, UpdateOfferRequest } from '@dropvault/contracts';
import { useState, type FormEvent } from 'react';
import { Button, Group, NumberInput, Paper, SimpleGrid, Stack, Text, Title, toast } from '../../ui';
import { fieldErrors } from './form-errors';
import { useUpdateOffer } from './useAdmin';

type Num = number | string;

/**
 * Limit and reservation TTL of one drop. Sends only what changed. When the server's values change (own save, or
 * another admin, seen by the offer poll) the fields follow them, unless the admin is mid-edit: then the edits stay
 * and a note shows the new server values.
 */
export function OfferSettingsForm({ offer }: { offer: OfferDetail }) {
  const update = useUpdateOffer(offer.id);
  const [limit, setLimit] = useState<Num>(offer.perPlayerLimit);
  const [ttl, setTtl] = useState<Num>(offer.reservationTtlSeconds);
  const [errors, setErrors] = useState<Record<string, string>>({});
  // The server values the fields were last taken from.
  const [base, setBase] = useState({ limit: offer.perPlayerLimit, ttl: offer.reservationTtlSeconds });
  if (base.limit !== offer.perPlayerLimit || base.ttl !== offer.reservationTtlSeconds) {
    const untouched = limit === base.limit && ttl === base.ttl;
    const matchesServer = limit === offer.perPlayerLimit && ttl === offer.reservationTtlSeconds;
    if (untouched || matchesServer) {
      setBase({ limit: offer.perPlayerLimit, ttl: offer.reservationTtlSeconds });
      setLimit(offer.perPlayerLimit);
      setTtl(offer.reservationTtlSeconds);
    }
  }
  const serverMoved = base.limit !== offer.perPlayerLimit || base.ttl !== offer.reservationTtlSeconds;

  const changes: Record<string, unknown> = {};
  if (limit !== offer.perPlayerLimit) changes.perPlayerLimit = typeof limit === 'number' ? limit : undefined;
  if (ttl !== offer.reservationTtlSeconds) changes.reservationTtlSeconds = typeof ttl === 'number' ? ttl : undefined;
  const changed = Object.keys(changes).length > 0;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = UpdateOfferRequest.safeParse(changes);
    // A cleared field parses as "absent": say Required instead of sending nothing for it.
    const cleared = Object.entries(changes).filter(([, v]) => v === undefined).map(([k]) => k);
    if (!parsed.success || cleared.length > 0) {
      const errs = parsed.success ? {} : fieldErrors(parsed.error.issues);
      for (const k of cleared) errs[k] ??= 'Required';
      setErrors(errs);
      return;
    }
    setErrors({});
    update.mutate(parsed.data, { onSuccess: () => toast.success('Saved') });
  };

  return (
    <Paper withBorder p="lg" component="form" onSubmit={submit} noValidate>
      <Stack>
        <Title order={4}>Settings</Title>
        <SimpleGrid cols={{ base: 1, sm: 2 }}>
          <NumberInput label="Per-player limit" value={limit} onChange={setLimit} error={errors.perPlayerLimit} />
          <NumberInput
            label="Reservation TTL (seconds)"
            description={`${RESERVATION_TTL_MIN_SECONDS}–${RESERVATION_TTL_MAX_SECONDS}`}
            value={ttl}
            onChange={setTtl}
            error={errors.reservationTtlSeconds}
          />
        </SimpleGrid>
        {serverMoved && (
          <Text size="sm" c="orange" role="status">
            Changed on the server while you were editing: limit {offer.perPlayerLimit}, TTL {offer.reservationTtlSeconds} s. Saving sends
            your values.
          </Text>
        )}
        <Text size="sm" c="dimmed">
          Applies to new reservations; existing holds keep their expiry.
        </Text>
        <Group justify="end">
          <Button type="submit" disabled={!changed} loading={update.isPending}>
            Save
          </Button>
        </Group>
      </Stack>
    </Paper>
  );
}
