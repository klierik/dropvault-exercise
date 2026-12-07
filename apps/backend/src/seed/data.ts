import type { Category, StockType, UserRole } from '@dropvault/contracts';

// Demo data for runSeed. Pure: no DB, no wall clock. A fixed-seed PRNG makes titles, stock, prices and limits
// identical on every run; only the times move, relative to the `now` the caller passes.

export const DEMO_PASSWORD = 'dropvault';

export interface GameSpec {
  name: string;
  slug: string;
}

export interface UserSpec {
  email: string;
  displayName: string;
  role: UserRole;
}

export interface OfferSpec {
  gameSlug: string;
  title: string;
  description: string;
  category: Category;
  priceCents: number;
  stockType: StockType;
  stockTotal: number;
  opensAt: Date;
  endsAt: Date;
  perPlayerLimit: number;
}

const PRNG_SEED = 0x5eed_d509;
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** mulberry32: small, fast, good enough for demo data. */
function prng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const pick = <T>(xs: readonly T[]): T => xs[int(0, xs.length - 1)]!;
  return { int, pick };
}

const GAMES = [
  { name: 'Starfall Rift', slug: 'starfall-rift', currency: 'Shards' },
  { name: 'Ironvale Legends', slug: 'ironvale-legends', currency: 'Crowns' },
  { name: 'Neon Drift Racing', slug: 'neon-drift-racing', currency: 'Volts' },
] as const;

export function buildGames(): GameSpec[] {
  return GAMES.map(({ name, slug }) => ({ name, slug }));
}

export function buildUsers(): UserSpec[] {
  const users: UserSpec[] = [{ email: 'admin@dropvault.test', displayName: 'Admin', role: 'admin' }];
  for (let i = 1; i <= 5; i++) users.push({ email: `player${i}@dropvault.test`, displayName: `Player ${i}`, role: 'player' });
  for (let i = 1; i <= 600; i++) {
    const n = String(i).padStart(3, '0');
    users.push({ email: `load-${n}@dropvault.test`, displayName: `Load ${n}`, role: 'player' });
  }
  return users;
}

const ADJECTIVES = ['Aurora', 'Obsidian', 'Solar', 'Phantom', 'Crimson', 'Frostbite', 'Gilded', 'Void', 'Ember', 'Tidal', 'Neon', 'Ancient'];
const SKIN_NOUNS = ['Blade', 'Armor', 'Helm', 'Wings', 'Racer', 'Rifle', 'Cloak', 'Mount'];
const BUNDLE_NOUNS = ['Starter Bundle', 'Champion Bundle', 'Collector Crate', 'Explorer Kit', 'Founder Pack'];
const PASS_NOUNS = ['Season Pass', 'Battle Pass', 'Elite Pass'];
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const POOLED_CATEGORIES = ['currency_pack', 'bundle', 'battle_pass'] as const satisfies readonly Category[];

// Bucket sizes from design spec §13: 2 opening during the demo, 20 ended, 110 live, 18 days ahead = 150.
const ENDED = 20;
const LIVE = 110;
const LATER = 18;

/**
 * 150 offers. #1 (pooled) opens at now+3m and #2 (numbered) at now+10m so both reserve flows can be demoed;
 * every third offer is numbered (50 in all).
 */
export function buildOffers(now: Date): OfferSpec[] {
  const r = prng(PRNG_SEED);
  const t = now.getTime();
  const at = (ms: number) => new Date(t + ms);
  const usedTitles = new Set<string>();

  const window = (i: number): { opensAt: Date; endsAt: Date } => {
    if (i === 0) return { opensAt: at(3 * MIN), endsAt: at(3 * MIN + 7 * DAY) };
    if (i === 1) return { opensAt: at(10 * MIN), endsAt: at(10 * MIN + 7 * DAY) };
    const k = i - 2;
    if (k < ENDED) {
      const endsAt = t - r.int(1, 7 * 24) * HOUR;
      return { opensAt: new Date(endsAt - r.int(1, 14) * DAY), endsAt: new Date(endsAt) };
    }
    if (k < ENDED + LIVE) return { opensAt: at(-r.int(1, 10 * 24) * HOUR), endsAt: at(r.int(6, 14 * 24) * HOUR) };
    const opensAt = t + r.int(25, 7 * 24 - 1) * HOUR; // strictly inside 1..7 days
    return { opensAt: new Date(opensAt), endsAt: new Date(opensAt + r.int(3, 14) * DAY) };
  };

  const offers: OfferSpec[] = [];
  for (let i = 0; i < ENDED + LIVE + LATER + 2; i++) {
    const game = GAMES[i % GAMES.length]!;
    const numbered = i % 3 === 1;
    const category: Category = numbered ? 'skin' : r.pick(POOLED_CATEGORIES);
    const base =
      category === 'skin'
        ? `${r.pick(ADJECTIVES)} ${r.pick(SKIN_NOUNS)}`
        : category === 'currency_pack'
          ? `${r.pick([500, 1200, 2500, 6500, 14000])} ${game.currency}`
          : category === 'bundle'
            ? `${r.pick(ADJECTIVES)} ${r.pick(BUNDLE_NOUNS)}`
            : `${r.pick(ADJECTIVES)} ${r.pick(PASS_NOUNS)}`;
    // Unique within the game; repeats get a roman-numeral edition ("500 Shards 2" would read as a quantity).
    let title = base;
    for (let n = 2; usedTitles.has(`${game.slug}|${title}`); n++) title = `${base} ${ROMAN[n]}`;
    usedTitles.add(`${game.slug}|${title}`);

    offers.push({
      gameSlug: game.slug,
      title,
      description: numbered
        ? `Numbered ${game.name} item: each serial is unique.`
        : `Limited ${game.name} drop while stock lasts.`,
      category,
      priceCents: r.int(99, 9999),
      stockType: numbered ? 'numbered' : 'pooled',
      stockTotal: numbered ? r.int(50, 300) : r.int(20, 5000),
      perPlayerLimit: r.int(1, 5),
      ...window(i),
    });
  }
  return offers;
}
