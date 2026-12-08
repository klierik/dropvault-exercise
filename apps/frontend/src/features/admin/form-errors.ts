/** One zod issue, structurally (the frontend has no zod dependency of its own). */
interface Issue {
  code: string;
  path: PropertyKey[];
  message: string;
  minimum?: number | bigint;
  maximum?: number | bigint;
}

/** First readable message per top-level field. A missing or non-numeric value reads "Required". */
export function fieldErrors(issues: readonly Issue[], messages: Record<string, string> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of issues) {
    const field = String(i.path[0] ?? '');
    if (field in out) continue;
    if (messages[field]) out[field] = messages[field];
    else if (i.code === 'too_small') out[field] = `Must be at least ${String(i.minimum)}`;
    else if (i.code === 'too_big') out[field] = `Must be at most ${String(i.maximum)}`;
    else if (i.code === 'invalid_type' || i.code === 'invalid_union') out[field] = 'Required';
    else out[field] = i.message;
  }
  return out;
}
