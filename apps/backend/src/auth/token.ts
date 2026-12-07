import type { UserRole } from '@dropvault/contracts';
import { jwtVerify, SignJWT } from 'jose';
import { env } from '../config/env.js';

export const SESSION_COOKIE = 'dv_session';
export const SESSION_TTL_SECONDS = 43_200; // 12 h

/** What the guard puts on the request: trusted claims of a verified token (no DB read per request). */
export interface AuthUser {
  id: string;
  role: UserRole;
  email: string;
}

const key = new TextEncoder().encode(env.JWT_SECRET);
const seconds = (d: Date) => Math.floor(d.getTime() / 1000);

/** iat/exp come from the injected clock, so expiry follows the same time as the rest of the app. */
export function signSession(user: AuthUser, now: Date): Promise<string> {
  return new SignJWT({ role: user.role, email: user.email })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(user.id)
    .setIssuedAt(seconds(now))
    .setExpirationTime(seconds(now) + SESSION_TTL_SECONDS)
    .sign(key);
}

/** Null for anything not a valid, unexpired token signed with JWT_SECRET. */
export async function verifySession(token: string, now: Date): Promise<AuthUser | null> {
  try {
    const { payload } = await jwtVerify(token, key, { algorithms: ['HS256'], currentDate: now });
    const { sub, role, email } = payload;
    if (typeof sub !== 'string' || (role !== 'player' && role !== 'admin') || typeof email !== 'string') return null;
    return { id: sub, role, email };
  } catch {
    return null;
  }
}
