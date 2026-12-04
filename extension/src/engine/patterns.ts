import type { Rule } from './types';
import { isEmail, isIPv4, isJwt } from './validators';

/** Luhn checksum for credit-card candidates. */
export function luhn(raw: string): boolean {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

/** Layer 1: deterministic rules. Order matters only for tie-breaking (earlier wins). */
export const RULES: Rule[] = [
  // ── Secrets ────────────────────────────────────────────────────────────
  { id: 'private-key', category: 'secrets', confidence: 1,
    pattern: /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----[\s\S]*?(?:-----END (?:[A-Z]+ )*PRIVATE KEY-----|$)/gd },
  { id: 'aws-access-key', category: 'secrets', confidence: 0.99,
    pattern: /\b(?:AKIA|ASIA|ABIA|ACCA)[0-9A-Z]{16}\b/gd },
  { id: 'aws-secret-key', category: 'secrets', confidence: 0.95, group: 1,
    pattern: /aws_?secret_?(?:access_?)?key["'\s]*[:=]\s*["']?([A-Za-z0-9/+=]{40})\b/gid },
  { id: 'stripe-key', category: 'secrets', confidence: 0.99,
    pattern: /\b(?:sk|rk|pk)_(?:live|test)_[0-9A-Za-z]{16,}\b/gd },
  { id: 'stripe-webhook', category: 'secrets', confidence: 0.99, pattern: /\bwhsec_[0-9A-Za-z]{24,}\b/gd },
  { id: 'anthropic-key', category: 'secrets', confidence: 0.99, pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}/gd },
  { id: 'openai-key', category: 'secrets', confidence: 0.97,
    pattern: /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}/gd },
  { id: 'github-token', category: 'secrets', confidence: 0.99,
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,})\b/gd },
  { id: 'gitlab-token', category: 'secrets', confidence: 0.99, pattern: /\bglpat-[A-Za-z0-9_-]{20,}\b/gd },
  { id: 'slack-token', category: 'secrets', confidence: 0.99, pattern: /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/gd },
  { id: 'slack-webhook', category: 'secrets', confidence: 0.99,
    pattern: /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/]+/gd },
  { id: 'google-api-key', category: 'secrets', confidence: 0.98, pattern: /\bAIza[0-9A-Za-z_-]{35}\b/gd },
  { id: 'huggingface-token', category: 'secrets', confidence: 0.98, pattern: /\bhf_[A-Za-z0-9]{30,}\b/gd },
  { id: 'npm-token', category: 'secrets', confidence: 0.98, pattern: /\bnpm_[A-Za-z0-9]{36}\b/gd },
  { id: 'sendgrid-key', category: 'secrets', confidence: 0.98,
    pattern: /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/gd },
  { id: 'jwt', category: 'secrets', confidence: 0.97,
    pattern: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/gd, validate: isJwt },
  { id: 'bearer-token', category: 'secrets', confidence: 0.85, group: 1,
    pattern: /\bBearer\s+([A-Za-z0-9._~+/-]{16,}=*)/gd },
  { id: 'connection-string-password', category: 'secrets', confidence: 0.95, group: 1,
    pattern: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:([^\s@/]{3,})@/gid },
  { id: 'env-assignment', category: 'secrets', confidence: 0.9, group: 1,
    // FOO_API_KEY=value · "client_secret": "value" · password: value
    pattern: /\b[A-Za-z0-9_.-]*(?:key|secret|token|passw(?:or)?d|pwd|passphrase|auth|credentials?|dsn|private)[A-Za-z0-9_]*["']?\s*[:=]\s*["']?([^\s"',;<>]{6,})/gid,
    validate: (v) => !/^(?:true|false|null|undefined|none|string|number|required|optional|\*+|x+|\.\.\.)$/i.test(v) },

  // ── PII ────────────────────────────────────────────────────────────────
  { id: 'email', category: 'pii', confidence: 0.95,
    pattern: /(?<![\w.%+:/-])[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/gd, validate: isEmail },
  { id: 'ipv4', category: 'pii', confidence: 0.8,
    pattern: /(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])/gd, validate: isIPv4 },
  { id: 'phone', category: 'pii', confidence: 0.7,
    pattern: /(?<![\w+])\+\d{1,3}[\s.-]?\(?\d{1,4}\)?(?:[\s.-]?\d{2,4}){2,4}(?!\w)/gd },
  { id: 'us-ssn', category: 'pii', confidence: 0.85, pattern: /\b\d{3}-\d{2}-\d{4}\b/gd },

  // ── Financial ──────────────────────────────────────────────────────────
  { id: 'credit-card', category: 'financial', confidence: 0.95,
    pattern: /\b(?:\d[ -]?){12,18}\d\b/gd, validate: luhn },
  { id: 'iban', category: 'financial', confidence: 0.9,
    pattern: /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,3})?\b/gd },
  { id: 'currency', category: 'financial', confidence: 0.85,
    pattern: /(?:[$€£¥₹]\s?-?\d{1,3}(?:[,.\s]\d{3})*(?:[.,]\d{1,2})?(?:\s?[kKmMbB]\b)?|\b\d{1,3}(?:[,.]\d{3})*(?:[.,]\d{2})?\s?(?:USD|EUR|GBP|CAD|AUD|JPY|INR|CHF)\b|-?\d+(?:[.,]\d{2})?\s?[€£])/gd },
];
