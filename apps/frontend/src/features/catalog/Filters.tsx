import { CATEGORIES, DROP_STATES, type Category, type DropState } from '@dropvault/contracts';
import { useState } from 'react';
import {
  DateTimeRangePicker,
  MultiSelect,
  PriceRange,
  type PriceRangeValue,
  Select,
  SimpleGrid,
  TextInput,
  useDebouncedCallback,
} from '../../ui';
import type { CatalogFilters, CatalogSort } from './query-params';
import { useGames } from './useOffers';

export const CATEGORY_LABELS: Record<Category, string> = {
  currency_pack: 'Currency pack',
  skin: 'Skin',
  bundle: 'Bundle',
  battle_pass: 'Battle pass',
};
const STATE_LABELS: Record<DropState, string> = { upcoming: 'Upcoming', live: 'Live', sold_out: 'Sold out', ended: 'Ended' };
const SORT_OPTIONS: { value: CatalogSort; label: string }[] = [
  { value: 'opens_at', label: 'Opening time' },
  { value: 'price', label: 'Price: low to high' },
  { value: '-price', label: 'Price: high to low' },
];
const TYPING_DELAY_MS = 300;

/** `replace`: typing (search, price) replaces the history entry; a pick (select, picker) adds one, so Back undoes it. */
export type FilterChange = (patch: Partial<CatalogFilters>, opts?: { replace?: boolean }) => void;

/**
 * Every control reads `value` (the URL) and reports only what it changed; the page merges the patch
 * into the latest URL, so two changes landing together never undo each other. Search and price keep a
 * local copy while typing and report after a pause, so each keystroke is not a request.
 */
export function Filters({ value, onChange }: { value: CatalogFilters; onChange: FilterChange }) {
  const games = useGames();

  const [search, setSearch] = useState(value.q ?? '');
  const [price, setPrice] = useState<PriceRangeValue>([value.priceMin, value.priceMax]);
  // Back/forward or "Clear filters" changes the URL under the inputs: take the new value.
  const [seen, setSeen] = useState(value);
  // The q our last debounced push sent, until the URL brings it back (then cleared: one echo per push).
  const [pushedQ, setPushedQ] = useState<string | null | undefined>(undefined);
  if (seen !== value) {
    setSeen(value);
    // Our own debounced push comes back through the URL, possibly after more typing ("dragon" lands while the
    // input holds "dragon s"): only a q we did not send (Back, Clear filters) replaces the text.
    if (value.q !== seen.q) {
      if (value.q === pushedQ) setPushedQ(undefined);
      else if ((value.q ?? '') !== search.trim()) setSearch(value.q ?? '');
    }
    if (value.priceMin !== seen.priceMin || value.priceMax !== seen.priceMax) setPrice([value.priceMin, value.priceMax]);
  }

  const pushSearch = useDebouncedCallback((q: string) => {
    const next = q.trim() || null;
    if (next !== value.q) setPushedQ(next); // unchanged q: the URL will not echo it
    onChange({ q: next }, { replace: true });
  }, TYPING_DELAY_MS);
  const pushPrice = useDebouncedCallback(
    ([priceMin, priceMax]: PriceRangeValue) => onChange({ priceMin, priceMax }, { replace: true }),
    TYPING_DELAY_MS,
  );

  // A game id from the URL that the list does not know (list failed, or game removed) still shows as a
  // removable pill: an active filter must never be invisible.
  const known = games.data ?? [];
  const gameOptions = [
    ...known.map((g) => ({ value: g.id, label: g.name })),
    ...(games.isPending ? [] : value.gameIds.filter((id) => !known.some((g) => g.id === id))).map((id) => ({
      value: id,
      label: 'Unknown game',
    })),
  ];
  const priceReversed = value.priceMin !== null && value.priceMax !== null && value.priceMin > value.priceMax;

  return (
    <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }} spacing="sm">
      <TextInput
        label="Search"
        placeholder="Title"
        maxLength={100}
        value={search}
        onChange={(e) => {
          setSearch(e.currentTarget.value);
          pushSearch(e.currentTarget.value);
        }}
      />
      <MultiSelect
        label="Games"
        placeholder={value.gameIds.length ? undefined : 'All games'}
        data={gameOptions}
        error={games.error ? 'Could not load the game list' : undefined}
        value={value.gameIds}
        onChange={(gameIds) => onChange({ gameIds })}
      />
      <Select
        label="Category"
        placeholder="All categories"
        clearable
        data={CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABELS[c] }))}
        value={value.category}
        onChange={(c) => onChange({ category: (c as Category | null) ?? null })}
      />
      <Select
        label="State"
        placeholder="Any state"
        clearable
        data={DROP_STATES.map((s) => ({ value: s, label: STATE_LABELS[s] }))}
        value={value.state}
        onChange={(s) => onChange({ state: (s as DropState | null) ?? null })}
      />
      <PriceRange
        value={price}
        error={priceReversed ? 'Price from is above price to' : undefined}
        onChange={(next) => {
          setPrice(next);
          pushPrice(next);
        }}
      />
      <DateTimeRangePicker
        label="Opens"
        value={{ from: value.opensFrom, to: value.opensTo }}
        onChange={({ from, to }) => onChange({ opensFrom: from, opensTo: to })}
      />
      <Select
        label="Sort"
        data={SORT_OPTIONS}
        value={value.sort}
        onChange={(s) => onChange({ sort: (s as CatalogSort | null) ?? 'opens_at' })}
      />
    </SimpleGrid>
  );
}
