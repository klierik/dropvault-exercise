import bcrypt from 'bcryptjs';

/** bcrypt hash. Cost 10 for real accounts; the seed passes 4 for the 600 load-test players. */
export function hashPassword(plain: string, cost = 10): Promise<string> {
  return bcrypt.hash(plain, cost);
}

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}
