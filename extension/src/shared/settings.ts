import { storage } from 'wxt/utils/storage';
import { z } from 'zod';

const DomainSettingsSchema = z.object({
  /** Veil turned off for this host. */
  disabled: z.boolean().optional(),
  /** Click-to-Shield CSS selectors, persisted per host. */
  shields: z.array(z.string()).default([]),
});

/** Every field has a default → old, partial or corrupted storage always parses to something valid. */
export const SettingsSchema = z.object({
  enabled: z.boolean().default(true),
  categories: z
    .object({
      secrets: z.boolean().default(true),
      pii: z.boolean().default(true),
      financial: z.boolean().default(true),
    })
    .prefault({}),
  entropy: z.boolean().default(true),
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
