import { CATEGORIES, CreateOfferRequest, RESERVATION_TTL_MAX_SECONDS, RESERVATION_TTL_MIN_SECONDS, STOCK_TYPES, type Category, type StockType } from '@dropvault/contracts';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { Anchor, Button, DateTimeInput, Group, NumberInput, Paper, Select, SimpleGrid, Stack, Textarea, TextInput, Title } from '../../ui';
import { CATEGORY_LABELS } from '../catalog/Filters';
import { useGames } from '../catalog/useOffers';
import { fieldErrors } from './form-errors';
import { useCreateOffer } from './useAdmin';

const STOCK_TYPE_LABELS: Record<StockType, string> = { pooled: 'Pooled (any unit)', numbered: 'Numbered (serials)' };

type Num = number | string;
const num = (v: Num): number | undefined => (typeof v === 'number' ? v : undefined);

/** `/admin/drops/new`. Checked with the API's own schema before sending; the server checks again. */
export function CreateDropPage() {
  const games = useGames();
  const create = useCreateOffer();
  const navigate = useNavigate();
  const [gameId, setGameId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<Category>('currency_pack');
  const [price, setPrice] = useState<Num>('');
  const [stockType, setStockType] = useState<StockType>('pooled');
  const [stockTotal, setStockTotal] = useState<Num>('');
  const [opensAt, setOpensAt] = useState<string | null>(null);
  const [endsAt, setEndsAt] = useState<string | null>(null);
  const [limit, setLimit] = useState<Num>(1);
  const [ttl, setTtl] = useState<Num>('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const cents = num(price);
    const parsed = CreateOfferRequest.safeParse({
      gameId: gameId ?? undefined,
      title,
      description,
      category,
      priceCents: cents === undefined ? undefined : Math.round(cents * 100),
      stockType,
      stockTotal: num(stockTotal),
      opensAt: opensAt ?? undefined,
      endsAt: endsAt ?? undefined,
      perPlayerLimit: num(limit),
      reservationTtlSeconds: num(ttl),
    });
    if (!parsed.success) {
      setErrors(
        fieldErrors(parsed.error.issues, {
          gameId: 'Pick a game',
          title: 'Required',
          // The price is entered in dollars; the schema counts cents.
          priceCents: (i) => (i.code === 'too_small' ? 'Must be at least $0.01' : i.code === 'too_big' ? 'Price is too high' : undefined),
          opensAt: (i) => (opensAt && i.code === 'custom' ? 'Pick a date between 2000 and 2999' : undefined),
          endsAt: (i) =>
            !endsAt ? 'Required' : i.message === 'must be after opensAt' ? 'Must be after opens' : 'Pick a date between 2000 and 2999',
        }),
      );
      return;
    }
    setErrors({});
    create.mutate(parsed.data, { onSuccess: (detail) => navigate(`/admin/drops/${detail.id}`) });
  };

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={2}>New drop</Title>
        <Anchor component={Link} to="/admin/drops">
          Back to drops
        </Anchor>
      </Group>
      <Paper withBorder p="lg" component="form" onSubmit={submit} noValidate>
        <Stack>
          <Select
            label="Game"
            required
            searchable
            data={(games.data ?? []).map((g) => ({ value: g.id, label: g.name }))}
            value={gameId}
            onChange={setGameId}
            error={errors.gameId}
          />
          <TextInput label="Title" required value={title} onChange={(e) => setTitle(e.currentTarget.value)} error={errors.title} />
          <Textarea label="Description" value={description} onChange={(e) => setDescription(e.currentTarget.value)} error={errors.description} />
          <SimpleGrid cols={{ base: 1, sm: 2 }}>
            <Select
              label="Category"
              data={CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABELS[c] }))}
              value={category}
              onChange={(v) => v && setCategory(v as Category)}
            />
            <NumberInput label="Price (USD)" required allowDecimal decimalScale={2} value={price} onChange={setPrice} error={errors.priceCents} />
            <Select
              label="Stock type"
              data={STOCK_TYPES.map((t) => ({ value: t, label: STOCK_TYPE_LABELS[t] }))}
              value={stockType}
              onChange={(v) => v && setStockType(v as StockType)}
            />
            <NumberInput label="Stock total" required value={stockTotal} onChange={setStockTotal} error={errors.stockTotal} />
            <DateTimeInput label="Opens" required value={opensAt} onChange={setOpensAt} error={errors.opensAt} />
            <DateTimeInput label="Ends" required value={endsAt} onChange={setEndsAt} error={errors.endsAt} />
            <NumberInput label="Per-player limit" required value={limit} onChange={setLimit} error={errors.perPlayerLimit} />
            <NumberInput
              label="Reservation TTL (seconds)"
              description={`${RESERVATION_TTL_MIN_SECONDS}–${RESERVATION_TTL_MAX_SECONDS}; empty = server default`}
              value={ttl}
              onChange={setTtl}
              error={errors.reservationTtlSeconds}
            />
          </SimpleGrid>
          <Group justify="end">
            <Button type="submit" loading={create.isPending}>
              Create drop
            </Button>
          </Group>
        </Stack>
      </Paper>
    </Stack>
  );
}
