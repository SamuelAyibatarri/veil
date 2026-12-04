import { browser } from 'wxt/browser';
import { BackgroundMessageSchema } from '@/shared/messages';

export default defineBackground(() => {
  browser.action.setBadgeBackgroundColor({ color: '#7c5cff' });

  browser.runtime.onMessage.addListener((raw, sender) => {
    const msg = BackgroundMessageSchema.safeParse(raw);
    if (!msg.success || sender.tab?.id == null) return;
    const n = msg.data.stats.total;
    browser.action.setBadgeText({ tabId: sender.tab.id, text: n ? (n > 999 ? '999+' : String(n)) : '' });
  });
});
