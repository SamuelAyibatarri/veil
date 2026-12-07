import { z } from 'zod';

const count = z.number().int().nonnegative();
export const StatsSchema = z.object({
  secrets: count,
  pii: count,
  financial: count,
  custom: count,
  shields: count,
  total: count,
});
export type Stats = z.infer<typeof StatsSchema>;

export const EMPTY_STATS: Stats = { secrets: 0, pii: 0, financial: 0, custom: 0, shields: 0, total: 0 };

/** popup → content */
export const ContentMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('veil:get-stats') }),
  z.object({ type: z.literal('veil:start-picker') }),
  z.object({ type: z.literal('veil:sync') }),
]);
export type ContentMessage = z.infer<typeof ContentMessageSchema>;

/** content/offscreen/popup → background */
export const BackgroundMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('veil:stats'), stats: StatsSchema }),
  z.object({ type: z.literal('veil:sharing'), sharing: z.boolean() }),
  z.object({ type: z.literal('veil:ner-detect'), text: z.string() }),
  z.object({ type: z.literal('veil:ner-warmup') }),
  z.object({
    type: z.literal('veil:ner-status'),
    status: z.discriminatedUnion('state', [
      z.object({ state: z.literal('idle') }),
      z.object({ state: z.literal('downloading'), progress: z.number(), file: z.string().optional() }),
      z.object({ state: z.literal('ready') }),
      z.object({ state: z.literal('error'), message: z.string() }),
    ]),
  }),
]);
export type BackgroundMessage = z.infer<typeof BackgroundMessageSchema>;
