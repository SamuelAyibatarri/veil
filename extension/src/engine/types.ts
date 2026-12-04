/** Pure engine types — no DOM / extension APIs so `web/` can reuse the engine. */
export type Category = 'secrets' | 'pii' | 'financial' | 'custom';

export interface Detection {
  start: number;
  end: number;
  category: Category;
  /** Rule id, e.g. `aws-access-key`, `entropy`, `ner-person`. */
  rule: string;
  /** 0..1 */
  confidence: number;
}

export interface DetectOptions {
  categories?: Partial<Record<Category, boolean>>;
  /** Layer 2: Shannon-entropy catch-all for unknown tokens (counts as `secrets`). */
  entropy?: boolean;
  /** User-defined terms / regexes (category `custom`). */
  custom?: CustomRule[];
}

export interface CustomRule {
  id: string;
  /** Literal text, or a regex source when `regex` is true. */
  pattern: string;
  regex?: boolean;
  caseSensitive?: boolean;
}

export interface Rule {
  id: string;
  category: Category;
  /** Must carry the `g` and `d` flags (we use match indices for capture groups). */
  pattern: RegExp;
  /** Redact only this capture group (e.g. the value of `API_KEY=value`). */
  group?: number;
  validate?: (match: string) => boolean;
  confidence: number;
}

/** Layer 3 hook: async contextual detector (e.g. Transformers.js NER), plugged in later. */
export interface NerProvider {
  detect(text: string): Promise<Detection[]>;
}
