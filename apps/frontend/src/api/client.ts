import type { ApiError as ApiErrorBody, ErrorCode } from '@dropvault/contracts';
import { serverClock } from './server-clock';

/** A non-2xx API response. Branch on `code` for copy; `message` is the server's text. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Base of every API call: same origin; the dev proxy / nginx strip it before the backend. */
const API_BASE = '/api';

/**
 * The only way the app talks to the backend. Sends the session cookie, feeds every response's
 * X-Server-Now to the server clock (errors included), and throws ApiError for non-2xx.
 */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers, credentials: 'include' });
  const serverNow = res.headers.get('X-Server-Now');
  if (serverNow) serverClock.sync(serverNow, Date.now());

  if (res.ok) return (res.status === 204 ? undefined : await res.json()) as T;
  throw await toApiError(res);
}

async function toApiError(res: Response): Promise<ApiError> {
  try {
    const body = (await res.json()) as Partial<ApiErrorBody>;
    if (body.error?.code) return new ApiError(res.status, body.error.code, body.error.message ?? res.statusText);
  } catch {
    // Not JSON: a proxy error page (nginx 502) or an empty body.
  }
  return new ApiError(res.status, 'INTERNAL', `Request failed (${res.status})`);
}
