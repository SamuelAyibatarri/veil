import { browser } from 'wxt/browser';
import { BackgroundMessageSchema } from '@/shared/messages';
import { sharingItem } from '@/shared/settings';

export default defineBackground(() => {
  // Let content scripts read session storage (the `sharing` flag).
  browser.storage.session.setAccessLevel?.({ accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS' });

  const sharingTabs = new Set<number>();
  const syncSharing = async () => {
    const sharing = sharingTabs.size > 0;
    await sharingItem.setValue(sharing);
    // Red badge while presenting, purple otherwise.
    browser.action.setBadgeBackgroundColor({ color: sharing ? '#e5484d' : '#7c5cff' });
  };
  // Service worker may restart mid-session; start from a clean slate.
  syncSharing();

  browser.runtime.onMessage.addListener((raw, sender) => {
    const parsed = BackgroundMessageSchema.safeParse(raw);
    const tabId = sender.tab?.id;
    if (!parsed.success || tabId == null) return;
    const msg = parsed.data;

    if (msg.type === 'veil:stats') {
      const n = msg.stats.total;
      browser.action.setBadgeText({ tabId, text: n ? (n > 999 ? '999+' : String(n)) : '' });
    } else {
      msg.sharing ? sharingTabs.add(tabId) : sharingTabs.delete(tabId);
      syncSharing();
    }
  });

  browser.tabs.onRemoved.addListener((tabId) => {
    if (sharingTabs.delete(tabId)) syncSharing();
  });
});
