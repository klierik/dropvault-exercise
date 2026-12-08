import {
  CATEGORIES,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  STOCK_TYPES,
  USER_ROLES,
  WEBHOOK_OUTCOMES,
} from '@dropvault/contracts';
import { sql } from 'drizzle-orm';
import {
  bigserial,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

// Design spec §5.2. Timestamps carry no SQL defaults: time always comes from the injected clock.
const tstz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const userRole = pgEnum('user_role', USER_ROLES);
export const category = pgEnum('category', CATEGORIES);
export const stockType = pgEnum('stock_type', STOCK_TYPES);
export const unitStatus = pgEnum('unit_status', ['free', 'reserved', 'sold']);
export const reservationStatus = pgEnum('reservation_status', ['held', 'converted', 'expired']);
export const orderStatus = pgEnum('order_status', ORDER_STATUSES);
export const paymentStatus = pgEnum('payment_status', PAYMENT_STATUSES);
export const webhookOutcome = pgEnum('webhook_outcome', WEBHOOK_OUTCOMES);

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  displayName: text('display_name').notNull(),
  role: userRole('role').notNull(),
  passwordHash: text('password_hash').notNull(),
});

export const games = pgTable('games', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
});

export const offers = pgTable(
  'offers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    gameId: uuid('game_id')
      .notNull()
      .references(() => games.id),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    category: category('category').notNull(),
    priceCents: integer('price_cents').notNull(),
    stockType: stockType('stock_type').notNull(),
    stockTotal: integer('stock_total').notNull(),
    opensAt: tstz('opens_at').notNull(),
    endsAt: tstz('ends_at').notNull(),
    perPlayerLimit: integer('per_player_limit').notNull(),
    // No default on purpose: inserts must pass env.RESERVATION_TTL_SECONDS or the drop's override.
    reservationTtlSeconds: integer('reservation_ttl_seconds').notNull(),
    pausedAt: tstz('paused_at'),
    createdAt: tstz('created_at').notNull(),
  },
  (t) => [
    check('offers_per_player_limit_min', sql`${t.perPlayerLimit} >= 1`),
    check('offers_stock_total_min', sql`${t.stockTotal} >= 1`),
    check('offers_window_valid', sql`${t.endsAt} > ${t.opensAt}`),
  ],
);

export const reservations = pgTable(
  'reservations',
  {
  id: uuid('id').primaryKey().defaultRandom(),
  offerId: uuid('offer_id')
    .notNull()
    .references(() => offers.id),
  buyerId: uuid('buyer_id')
    .notNull()
    .references(() => users.id),
  // Who the units count against: the recipient for gifts, otherwise the buyer.
  holderId: uuid('holder_id')
    .notNull()
    .references(() => users.id),
  qty: integer('qty').notNull(),
  requestedSerials: integer('requested_serials').array(),
  status: reservationStatus('status').notNull(),
  expiresAt: tstz('expires_at').notNull(),
  createdAt: tstz('created_at').notNull(),
  },
  // GET /me/reservations (every logged-in page's nav): held rows by buyer; expired and converted rows pile up.
  (t) => [index('reservations_buyer_held_idx').on(t.buyerId, t.expiresAt).where(sql`status = 'held'`)],
);

export const orders = pgTable(
  'orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reservationId: uuid('reservation_id')
      .notNull()
      .unique()
      .references(() => reservations.id),
    offerId: uuid('offer_id')
      .notNull()
      .references(() => offers.id),
    buyerId: uuid('buyer_id')
      .notNull()
      .references(() => users.id),
    holderId: uuid('holder_id')
      .notNull()
      .references(() => users.id),
    qty: integer('qty').notNull(),
    status: orderStatus('status').notNull(),
    receiptId: text('receipt_id').unique(),
    createdAt: tstz('created_at').notNull(),
    confirmedAt: tstz('confirmed_at'),
  },
  // My purchases reads by buyer or by holder (orders/orders.repository.ts).
  (t) => [index('orders_buyer_idx').on(t.buyerId), index('orders_holder_idx').on(t.holderId)],
);

// One row per unit: the source of truth for availability (§5.2).
export const units = pgTable(
  'units',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    offerId: uuid('offer_id')
      .notNull()
      .references(() => offers.id),
    serial: integer('serial').notNull(),
    status: unitStatus('status').notNull().default('free'),
    holderId: uuid('holder_id').references(() => users.id),
    reservationId: uuid('reservation_id').references(() => reservations.id),
    reservedUntil: tstz('reserved_until'),
    orderId: uuid('order_id').references(() => orders.id),
  },
  (t) => [
    unique('units_offer_serial_uq').on(t.offerId, t.serial),
    // A unit's columns must agree with its status. A lapsed reservation stays 'reserved' (availability is
    // decided by reserved_until vs $now); a sold unit keeps its reservation_id/reserved_until for history.
    check(
      'units_status_consistent',
      sql`(${t.status} = 'free' and ${t.holderId} is null and ${t.reservationId} is null and ${t.reservedUntil} is null and ${t.orderId} is null)
        or (${t.status} = 'reserved' and ${t.holderId} is not null and ${t.reservationId} is not null and ${t.reservedUntil} is not null and ${t.orderId} is null)
        or (${t.status} = 'sold' and ${t.holderId} is not null and ${t.orderId} is not null)`,
    ),
    index('units_offer_status_idx').on(t.offerId, t.status),
    index('units_offer_holder_idx').on(t.offerId, t.holderId),
    index('units_reservation_idx').on(t.reservationId),
    // Serials of an order (order view, purchases); a late-fulfilled order's units carry another reservation id.
    index('units_order_idx').on(t.orderId),
  ],
);

export const payments = pgTable('payments', {
  id: uuid('id').primaryKey().defaultRandom(),
  orderId: uuid('order_id')
    .notNull()
    .references(() => orders.id),
  providerPaymentId: text('provider_payment_id').notNull().unique(),
  amountCents: integer('amount_cents').notNull(),
  status: paymentStatus('status').notNull(),
  // The provider's pay page; a repeat checkout while this payment is pending returns it again.
  payUrl: text('pay_url'),
  createdAt: tstz('created_at').notNull(),
  settledAt: tstz('settled_at'),
});

export const webhookEvents = pgTable('webhook_events', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  // NULL for rejected and duplicate rows, so a forged event cannot pre-claim a real id (§7.2).
  eventId: text('event_id').unique(),
  providerPaymentId: text('provider_payment_id'),
  // Plain text, not an enum: rejected (unsigned) events are stored with whatever type they claimed.
  type: text('type').notNull(),
  payload: jsonb('payload').notNull(),
  signatureValid: boolean('signature_valid').notNull(),
  outcome: webhookOutcome('outcome').notNull(),
  receivedAt: tstz('received_at').notNull(),
});

export const giftClaims = pgTable('gift_claims', {
  id: uuid('id').primaryKey().defaultRandom(),
  orderId: uuid('order_id')
    .notNull()
    .unique()
    .references(() => orders.id),
  recipientId: uuid('recipient_id')
    .notNull()
    .references(() => users.id),
  // SHA-256 hex of the claim token; the raw token is never stored.
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: tstz('expires_at').notNull(),
  usedAt: tstz('used_at'),
});
