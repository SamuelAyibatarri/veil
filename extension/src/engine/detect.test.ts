import { describe, expect, test } from 'bun:test';
import { detect } from './index';

const rules = (t: string) => detect(t).map((d) => d.rule);
const spans = (t: string) => detect(t).map((d) => t.slice(d.start, d.end));

describe('layer 1: regex', () => {
  test('cloud keys', () => {
    expect(rules('key AKIAIOSFODNN7EXAMPLE here')).toEqual(['aws-access-key']);
    // fixture split so GitHub push protection doesn't flag it
    expect(rules('sk_' + 'live_4eC39HqLyjWDarjtT1zdp7dc')).toEqual(['stripe-key']);
    expect(rules('ghp_1234567890abcdefghijklmnopqrstuvwxyzAB')).toEqual(['github-token']);
    expect(rules('OPENAI=sk-proj-abcDEF1234567890ghijKLMN')).toContain('openai-key');
  });
  test('env value only', () => {
    expect(spans('DATABASE_PASSWORD=hunter2hunter2')).toEqual(['hunter2hunter2']);
    expect(spans('postgres://admin:s3cretPw@db.local:5432/x')).toEqual(['s3cretPw']);
    expect(detect('password: required')).toEqual([]);
  });
  test('jwt', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U';
    expect(rules(`token ${jwt}`)).toEqual(['jwt']);
  });
  test('pii + financial', () => {
    expect(rules('mail jane.doe@acme.io now')).toEqual(['email']);
    expect(rules('host 192.168.1.20 up')).toEqual(['ipv4']);
    expect(detect('version 999.1.1.1')).toEqual([]);
    expect(rules('card 4242 4242 4242 4242')).toEqual(['credit-card']);
    expect(detect('order 1234 5678 9012 3456')).toEqual([]); // fails Luhn
    expect(spans('Total due: $12,480.50 this month')).toEqual(['$12,480.50']);
    expect(spans('MRR 9.300,00 EUR')).toEqual(['9.300,00 EUR']);
  });
  test('category toggles', () => {
    expect(detect('jane@acme.io $40', { categories: { pii: false } }).map((d) => d.rule)).toEqual(['currency']);
  });
});

describe('layer 2: entropy', () => {
  test('flags random tokens', () => {
    expect(rules('X-Internal: Zk9mQ2xpZW50U2VjcmV0X3Yy7Hq4')).toEqual(['entropy']);
    expect(rules('sha 9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08')).toEqual(['entropy']);
  });
  test('ignores normal text', () => {
    expect(detect('the quick brown fox jumps over the lazy dog')).toEqual([]);
    expect(detect('className="flex-col items-center justify-between"')).toEqual([]);
    expect(detect('id 550e8400-e29b-41d4-a716-446655440000')).toEqual([]);
    expect(detect('https://example.com/docs/getting-started/install')).toEqual([]);
    expect(detect('useCallbackWithDependencies')).toEqual([]);
  });
});

describe('custom rules', () => {
  test('literal, case-insensitive, short terms', () => {
    const custom = [{ id: '1', pattern: 'Acme' }];
    expect(detect('Client: ACME corp', { custom }).map((d) => d.rule)).toEqual(['custom:1']);
    expect(detect('acme', { custom }).length).toBe(1);
  });
  test('regex + invalid regex is ignored', () => {
    const custom = [
      { id: 'p', pattern: 'PRJ-\\d{4}', regex: true },
      { id: 'bad', pattern: '([', regex: true },
    ];
    expect(detect('ticket PRJ-1234 open', { custom }).map((d) => d.rule)).toEqual(['custom:p']);
  });
  test('literal special chars are escaped', () => {
    expect(detect('a.b.c', { custom: [{ id: 'x', pattern: 'a.b' }] }).length).toBe(1);
    expect(detect('axb', { custom: [{ id: 'x', pattern: 'a.b' }] }).length).toBe(0);
  });
});
