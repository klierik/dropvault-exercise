/**
 * Where to go after login. Only same-app paths are allowed ("/x", not "//host" or "/\host", which
 * browsers treat as another origin), so a crafted ?next= link cannot send the user to another site.
 */
export function safeNext(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return '/';
  return raw;
}
