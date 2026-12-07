import type { UserRole } from '@dropvault/contracts';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { hashPassword } from '../../src/auth/password.js';
import type { Db } from '../../src/db/db.module.js';
import { users } from '../../src/db/schema.js';

export const DEMO_PASSWORD = 'dropvault';

/** Inserts a user (bcrypt cost 4: tests do not pay for production cost). */
export async function insertUser(
  db: Db,
  u: { email: string; role: UserRole; password?: string; displayName?: string },
): Promise<{ id: string }> {
  const [row] = await db
    .insert(users)
    .values({
      email: u.email,
      role: u.role,
      displayName: u.displayName ?? u.email.split('@')[0]!,
      passwordHash: await hashPassword(u.password ?? DEMO_PASSWORD, 4),
    })
    .returning({ id: users.id });
  return row!;
}

/** Logs in over HTTP and returns the `dv_session=…` pair for `.set('cookie', …)`. */
export async function loginAs(app: INestApplication, email: string, password = DEMO_PASSWORD): Promise<string> {
  const res = await request(app.getHttpServer()).post('/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`loginAs(${email}) → ${res.status} ${JSON.stringify(res.body)}`);
  const setCookie = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const session = setCookie.find((c) => c.startsWith('dv_session='));
  if (!session) throw new Error(`loginAs(${email}): no dv_session cookie`);
  return session.split(';')[0]!;
}
