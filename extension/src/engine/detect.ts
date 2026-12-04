import { detectEntropy } from './entropy';
import { RULES } from './patterns';
import type { CustomRule, Detection, DetectOptions } from './types';

const DEFAULTS: Required<DetectOptions> = {
  categories: { secrets: true, pii: true, financial: true, custom: true },
  entropy: true,
  custom: [],
};

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const compiled = new Map<string, RegExp | null>();

/** Compile (and cache) a custom rule. Returns null for invalid regexes instead of throwing. */
export function compileCustomRule(r: CustomRule): RegExp | null {
  const key = `${r.regex ? 1 : 0}${r.caseSensitive ? 1 : 0}:${r.pattern}`;
  if (!compiled.has(key)) {
    let re: RegExp | null = null;
    try {
      if (r.pattern) re = new RegExp(r.regex ? r.pattern : escapeRegex(r.pattern), r.caseSensitive ? 'gd' : 'gid');
    } catch {
      /* invalid user regex */
    }
    compiled.set(key, re);
  }
  return compiled.get(key)!;
}

function detectCustom(text: string, rules: CustomRule[]): Detection[] {
  const out: Detection[] = [];
  for (const r of rules) {
    const re = compileCustomRule(r);
    if (!re) continue;
    re.lastIndex = 0;
    for (const m of text.matchAll(re)) {
      if (!m[0]) continue; // ignore zero-length matches
      out.push({ start: m.index!, end: m.index! + m[0].length, category: 'custom', rule: `custom:${r.id}`, confidence: 1 });
    }
  }
  return out;
}

/** Drop overlaps: keep the earliest, then longest, then most confident span. */
export function mergeDetections(dets: Detection[]): Detection[] {
  dets.sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start) || b.confidence - a.confidence);
  const out: Detection[] = [];
  for (const d of dets) {
    const last = out[out.length - 1];
    if (last && d.start < last.end) {
      if (d.end > last.end && d.confidence > last.confidence) last.end = d.end; // extend
      continue;
    }
    out.push({ ...d });
  }
  return out;
}

/** Synchronous Layers 1 + 2. Returns non-overlapping spans sorted by offset. */
export function detect(text: string, options: DetectOptions = {}): Detection[] {
  const cats = { ...DEFAULTS.categories, ...options.categories };
  const entropy = options.entropy ?? DEFAULTS.entropy;
  // Custom rules run first and on short text too (a user term may be 3 chars).
  const found: Detection[] = cats.custom && options.custom?.length ? detectCustom(text, options.custom) : [];
  if (text.length < 5 || !/[0-9A-Za-z@]/.test(text)) return mergeDetections(found);

  for (const rule of RULES) {
    if (!cats[rule.category]) continue;
    rule.pattern.lastIndex = 0;
    for (const m of text.matchAll(rule.pattern)) {
      const span = rule.group ? m.indices?.[rule.group] : m.indices?.[0];
      if (!span) continue;
      const value = text.slice(span[0], span[1]);
      if (rule.validate && !rule.validate(value)) continue;
      found.push({ start: span[0], end: span[1], category: rule.category, rule: rule.id, confidence: rule.confidence });
    }
  }

  if (entropy && cats.secrets) {
    const covered = (s: number, e: number) => found.some((d) => s < d.end && e > d.start);
    for (const d of detectEntropy(text)) if (!covered(d.start, d.end)) found.push(d);
  }

  return mergeDetections(found);
}
