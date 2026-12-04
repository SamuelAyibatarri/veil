import { storage } from 'wxt/utils/storage';
import { z } from 'zod';

const DomainSettingsSchema = z.object({
  /** Veil turned off for this host. */
  disabled: z.boolean().optional(),
  /** Click-to-Shield CSS selectors, persisted per host. */
  shields: z.array(z.string()).default([]),
});

export const CustomRuleSchema = z.object({
  id: z.string(),
  pattern: z.string().min(1),
  regex: z.boolean().default(false),
  caseSensitive: z.boolean().default(false),
  enabled: z.boolean().default(true),
});
export type CustomRuleSetting = z.infer<typeof CustomRuleSchema>;

/** Form validation for adding a rule (regex must compile). */
export const NewRuleSchema = z
  .object({ pattern: z.string().trim().min(1, 'Enter something to blur'), regex: z.boolean() })
  .refine(
    (r) => {
      if (!r.regex) return true;
      try {
        new RegExp(r.pattern);
        return !new RegExp(r.pattern).test(''); // reject patterns that match empty string
      } catch {
        return false;
      }
    },
    { message: 'Invalid regex (or it matches empty text)', path: ['pattern'] },
  );

/** Every field has a default → old, partial or corrupted storage always parses to something valid. */
export const SettingsSchema = z.object({
  enabled: z.boolean().default(true),
  categories: z
    .object({
      secrets: z.boolean().default(true),
      pii: z.boolean().default(true),
      financial: z.boolean().default(true),
      custom: z.boolean().default(true),
    })
    .prefault({}),
  entropy: z.boolean().default(true),
  /** `always`, or only while a browser screen-share is active. */
  activation: z.enum(['always', 'sharing']).default('always'),
  /** User-defined things to blur, applied on every site. */
  customRules: z.array(CustomRuleSchema).default([]),
  /** Layer 3 (local NER) — wired in a later step. */
  localAi: z.boolean().default(false),
  domains: z.record(z.string(), DomainSettingsSchema).default({}),
});

export type DomainSettings = z.infer<typeof DomainSettingsSchema>;
export type VeilSettings = z.infer<typeof SettingsSchema>;

export const DEFAULT_SETTINGS: VeilSettings = SettingsSchema.parse({});

const parse = (raw: unknown): VeilSettings => {
  const r = SettingsSchema.safeParse(raw ?? {});
  return r.success ? r.data : DEFAULT_SETTINGS;
};

const settingsItem = storage.defineItem<unknown>('local:settings');

export const getSettings = async () => parse(await settingsItem.getValue());
export const setSettings = (s: VeilSettings) => settingsItem.setValue(SettingsSchema.parse(s));
export const watchSettings = (cb: (s: VeilSettings) => void) => settingsItem.watch((raw) => cb(parse(raw)));

export const domainOf = (s: VeilSettings, host: string): DomainSettings =>
  s.domains[host] ?? { shields: [] };

export async function updateDomain(host: string, fn: (d: DomainSettings) => DomainSettings) {
  const s = await getSettings();
  await setSettings({ ...s, domains: { ...s.domains, [host]: fn(domainOf(s, host)) } });
}

/** Is any tab currently screen-sharing (via getDisplayMedia)? Session-scoped: resets on browser restart. */
export const sharingItem = storage.defineItem<boolean>('session:sharing', { fallback: false });

export type NerStatus =
  | { state: 'idle' }
  | { state: 'downloading'; progress: number; file?: string }
  | { state: 'ready' }
  | { state: 'error'; message: string };

export const nerStatusItem = storage.defineItem<NerStatus>('session:nerStatus', {
  fallback: { state: 'idle' },
});
