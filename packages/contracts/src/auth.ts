import { z } from 'zod';
import type { UserRole } from './enums.js';

/** Body of POST /auth/login. */
export const LoginRequest = z.object({
  email: z.email(),
  password: z.string().min(1).max(200),
});
export type LoginRequest = z.infer<typeof LoginRequest>;

/** Body of POST /auth/login and GET /me. */
export interface SessionUser {
  id: string;
  email: string;
  role: UserRole;
  displayName: string;
}
