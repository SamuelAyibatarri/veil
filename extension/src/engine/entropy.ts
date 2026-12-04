import type { Detection } from './types';

export function shannonEntropy(s: string): number {
  const freq = new Map<string, number>();
  for (const c of s) freq.set(c, (freq.get(c) ?? 0) + 1);
  let h = 0;
  for (const n of freq.values()) {
    const p = n / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

const TOKEN = /[A-Za-z0-9+/=_\-.~]{20,}/g;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX = /^[0-9a-f]+$/i;

/** Heuristic: does this token look like a random secret rather than a word/path/identifier? */
export function looksSecret(tok: string): number {
  if (UUID.test(tok)) return 0; // IDs, not secrets
  if (/^[a-z]+(?:[-_.][a-z]+)+$/i.test(tok)) return 0; // slugs / css classes
  if ((tok.match(/[/.]/g)?.length ?? 0) > 2) return 0; // paths, domains, dotted names
  const hasDigit = /\d/.test(tok);
  const hasLower = /[a-z]/.test(tok);
  const hasUpper = /[A-Z]/.test(tok);
  const h = shannonEntropy(tok);

  if (HEX.test(tok)) {
    // hex digests / tokens: max entropy is 4 bits/char
    return tok.length >= 32 && hasDigit && h >= 3.0 ? Math.min(1, h / 4) * 0.8 : 0;
  }
  if (!hasDigit || !(hasLower && hasUpper)) return 0;
  return h >= 3.7 ? Math.min(1, h / 5) * 0.85 : 0;
}

/** Layer 2: flag high-entropy tokens not already covered by Layer 1. */
export function detectEntropy(text: string): Detection[] {
  const out: Detection[] = [];
  for (const m of text.matchAll(TOKEN)) {
    const tok = m[0].replace(/[.=_-]+$/, (t) => (t.includes('=') ? t : '')); // keep base64 padding
    const confidence = looksSecret(tok);
    if (confidence > 0) {
      out.push({ start: m.index!, end: m.index! + tok.length, category: 'secrets', rule: 'entropy', confidence });
    }
  }
  return out;
}
