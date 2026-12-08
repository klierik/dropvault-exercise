/** One zod issue, structurally (the frontend has no zod dependency of its own). */
interface Issue {
  code: string;
  path: PropertyKey[];
  message: string;
  minimum?: number | bigint;
  maximum?: number | bigint;
}

/** First readable message per top-level field. A missing or non-numeric value reads "Required". */
/** `messages[field]` overrides: a string for every issue of that field, or a function (undefined → the default). */
export function fieldErrors(
  issues: readonly Issue[],
  messages: Record<string, string | ((i: Issue) => string | undefined)> = {},
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of issues) {
    const field = String(i.path[0] ?? '');
    if (field in out) continue;
    const custom = messages[field];
    const own = typeof custom === 'function' ? custom(i) : custom;
    if (own) out[field] = own;
    else if (i.code === 'too_small') out[field] = `Must be at least ${String(i.minimum)}`;
    else if (i.code === 'too_big') out[field] = `Must be at most ${String(i.maximum)}`;
    else if (i.code === 'invalid_type' || i.code === 'invalid_union') out[field] = 'Required';
    else out[field] = i.message;
  }
  return out;
}
