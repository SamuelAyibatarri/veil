import { z } from 'zod';

const count = z.number().int().nonnegative();
export const StatsSchema = z.object({
  secrets: count,
  pii: count,
  financial: count,
  shields: count,
  total: count,
});
export type Stats = z.infer<typeof StatsSchema>;

export const EMPTY_STATS: Stats = { secrets: 0, pii: 0, financial: 0, shields: 0, total: 0 };

/** popup → content */
export const ContentMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('veil:get-stats') }),
  z.object({ type: z.literal('veil:start-picker') }),
]);
export type ContentMessage = z.infer<typeof ContentMessageSchema>;

/** content → background */
export const BackgroundMessageSchema = z.object({ type: z.literal('veil:stats'), stats: StatsSchema });
export type BackgroundMessage = z.infer<typeof BackgroundMessageSchema>;
