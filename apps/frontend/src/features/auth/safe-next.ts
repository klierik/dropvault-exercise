/**
 * Where to go after login. Only same-app paths are allowed ("/x", not "//host" or "/\host", which
 * browsers treat as another origin), so a crafted ?next= link cannot send the user to another site.
 * Backslashes and control characters are refused anywhere: URL parsing drops tabs and newlines, so
 * "/\t/host" would become "//host".
 */
// eslint-disable-next-line no-control-regex -- matching control characters is the point
const UNSAFE = /[\x00-\x1f\x7f\\]/;

export function safeNext(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || UNSAFE.test(raw)) return '/';
  return raw;
}
