import { z } from 'zod';

/**
 * ISO 8601 instant with an explicit offset or Z, so a browser's local zone never leaks into the server. Seconds are
 * optional (`10:00+02:00` is valid ISO 8601). Parses to a Date.
 */
export const instant = z
  .union([z.iso.datetime({ offset: true }), z.iso.datetime({ offset: true, precision: -1 })])
  .transform((s) => new Date(s));
