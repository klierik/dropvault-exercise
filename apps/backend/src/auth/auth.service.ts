import type { LoginRequest, SessionUser } from '@dropvault/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { CLOCK, type Clock } from '../clock/clock.js';
import { DomainError } from '../common/domain-error.js';
import { DB, type Db } from '../db/db.module.js';
import { users } from '../db/schema.js';
import { hashPassword, verifyPassword } from './password.js';
import { signSession } from './token.js';

// Compared against when the email is unknown, so both failures cost one bcrypt compare (no email enumeration by timing).
const dummyHash = hashPassword('dropvault-dummy', 10);

const badCredentials = () => new DomainError('UNAUTHENTICATED', 401, 'invalid email or password');

@Injectable()
export class AuthService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async login(req: LoginRequest): Promise<{ user: SessionUser; token: string }> {
    const [row] = await this.db.select().from(users).where(eq(users.email, req.email.toLowerCase()));
    const ok = await verifyPassword(req.password, row?.passwordHash ?? (await dummyHash));
    if (!row || !ok) throw badCredentials();
    const user: SessionUser = { id: row.id, email: row.email, role: row.role, displayName: row.displayName };
    const token = await signSession({ id: row.id, role: row.role, email: row.email }, this.clock.now());
    return { user, token };
  }

  async me(id: string): Promise<SessionUser> {
    const [row] = await this.db
      .select({ id: users.id, email: users.email, role: users.role, displayName: users.displayName })
      .from(users)
      .where(eq(users.id, id));
    if (!row) throw new DomainError('UNAUTHENTICATED', 401, 'login required');
    return row;
  }
}
