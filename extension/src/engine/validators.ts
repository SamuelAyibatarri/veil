import { z } from 'zod';

/**
 * Stage-2 validators: regex finds candidates in free text, Zod confirms the format.
 * (Zod validates values; it can't scan text, so it complements rather than replaces regex.)
 */
const jwtHeader = z.object({ alg: z.string() }).loose();
const jwt = z.jwt();
const email = z.email();
const ipv4 = z.ipv4();

const b64urlJson = (part: string) => JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));

export const isEmail = (s: string) => email.safeParse(s).success;

export const isIPv4 = (s: string) => {
  if (!ipv4.safeParse(s).success) return false;
  return !s.startsWith('0.'); // 0.x.x.x is never a real host
};

/** Structurally valid JWT whose header decodes to `{ alg: ... }`. */
export const isJwt = (s: string) => {
  if (!jwt.safeParse(s).success) return false;
  try {
    return jwtHeader.safeParse(b64urlJson(s.split('.')[0]!)).success;
  } catch {
    return false;
  }
};
