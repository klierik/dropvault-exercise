import { expect, it } from 'vitest';
import { adminSession, createDrop, loadSessions, proof, reserve, stock } from './proof-client.js';

it('proof 2a: many players race for serial #7 → exactly one winner', async () => {
  const admin = await adminSession();
  let offerId: string | undefined;
  await proof('2a', admin, () => offerId, async () => {
    const players = await loadSessions(admin, 50);
    offerId = (await createDrop(admin, { stockType: 'numbered', stockTotal: 20, perPlayerLimit: 1 })).id;
    const id = offerId;

    const statuses = await Promise.all(players.map((c) => reserve(c, { offerId: id, serials: [7] }).then((r) => r.status)));
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s !== 201)).toEqual(Array(players.length - 1).fill(409));
    expect(await stock(admin, id)).toMatchObject({ stockTotal: 20, reserved: 1, available: 19, sold: 0 });
  });
});

it('proof 2b: one player fires 20 parallel reserves at limit 2 → at most 2 units held', async () => {
  const admin = await adminSession();
  let offerId: string | undefined;
  await proof('2b', admin, () => offerId, async () => {
    const [player] = await loadSessions(admin, 1);
    offerId = (await createDrop(admin, { stockType: 'pooled', stockTotal: 20, perPlayerLimit: 2 })).id;
    const id = offerId;

    const statuses = await Promise.all(
      Array.from({ length: 20 }, () => reserve(player!, { offerId: id, qty: 1 }).then((r) => r.status)),
    );
    // Refusals: 409 over the limit, 429 from the per-player in-flight cap. Never anything else.
    expect(statuses.filter((s) => s !== 201 && s !== 409 && s !== 429)).toEqual([]);
    // The cap lets 3 through at once; at least one of those must have met the limit in the database (409),
    // or this proof never challenged the per-player limit at all.
    expect(statuses.filter((s) => s === 409).length).toBeGreaterThanOrEqual(1);
    const held = statuses.filter((s) => s === 201).length;
    expect(held).toBeGreaterThanOrEqual(1);
    expect(held).toBeLessThanOrEqual(2);
    const s = await stock(admin, id);
    expect(s.reserved).toBe(held);
    expect(s.reserved + s.available).toBe(20);
  });
});
