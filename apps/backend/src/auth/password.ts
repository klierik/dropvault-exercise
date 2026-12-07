import bcrypt from 'bcryptjs';

/** bcrypt hash. Default cost 10; only test helpers pass a lower cost (the seed hashes the shared demo password once at 10). */
export function hashPassword(plain: string, cost = 10): Promise<string> {
  return bcrypt.hash(plain, cost);
}

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}
