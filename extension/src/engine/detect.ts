import { detectEntropy } from './entropy';
import { RULES } from './patterns';
import type { Detection, DetectOptions } from './types';

const DEFAULTS: Required<DetectOptions> = {
  categories: { secrets: true, pii: true, financial: true },
  entropy: true,
};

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
  if (text.length < 5 || !/[0-9A-Za-z@]/.test(text)) return [];
  const cats = { ...DEFAULTS.categories, ...options.categories };
  const entropy = options.entropy ?? DEFAULTS.entropy;
  const found: Detection[] = [];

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
