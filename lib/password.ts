import { compare, hash } from "bcryptjs";

import { HttpError } from "@/lib/errors";

const SALT_ROUNDS = 12;

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;

let dummyHash: Promise<string> | undefined;

export function assertValidPassword(password: unknown): asserts password is string {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    throw new HttpError(400, `Password must be at least ${MIN_PASSWORD_LENGTH} characters long`);
  }

  if (password.length > MAX_PASSWORD_LENGTH) {
    throw new HttpError(400, `Password must be at most ${MAX_PASSWORD_LENGTH} characters long`);
  }
}

export function hashPassword(password: string) {
  return hash(password, SALT_ROUNDS);
}

/**
 * Compares a password with a stored hash. Accounts without a password never match,
 * but still pay for one bcrypt comparison so timing does not reveal them.
 */
export async function verifyPassword(password: string, passwordHash: string | null | undefined) {
  if (passwordHash) {
    return compare(password, passwordHash);
  }

  dummyHash ??= hash("unused-placeholder-password", SALT_ROUNDS);
  await compare(password, await dummyHash);

  return false;
}
