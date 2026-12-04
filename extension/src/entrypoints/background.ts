import { browser } from 'wxt/browser';
import { BackgroundMessageSchema } from '@/shared/messages';
import { nerStatusItem, sharingItem } from '@/shared/settings';

const OFFSCREEN_URL = 'offscreen.html';
let creatingOffscreen: Promise<void> | null = null;

async function ensureOffscreen() {
  const offscreen = (
    browser as unknown as {
      offscreen?: { createDocument: (opts: { url: string; reasons: string[]; justification: string }) => Promise<void> };
    }
  ).offscreen;
  if (!offscreen) return;
  const contexts = await (browser.runtime as unknown as { getContexts?: (q: unknown) => Promise<unknown[]> })
    .getContexts?.({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (contexts && contexts.length > 0) return;

  if (!creatingOffscreen) {
    creatingOffscreen = offscreen
      .createDocument({
        url: OFFSCREEN_URL,
        reasons: ['WORKERS'],
        justification: 'Run local ONNX/Transformers.js NER model offline without blocking pages',
      })
      .finally(() => {
        creatingOffscreen = null;
      });
  }
  await creatingOffscreen;
}

export default defineBackground(() => {
  browser.storage.session.setAccessLevel?.({ accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS' });

  const sharingTabs = new Set<number>();
  const syncSharing = async () => {
    const sharing = sharingTabs.size > 0;
    await sharingItem.setValue(sharing);
    browser.action.setBadgeBackgroundColor({ color: sharing ? '#e5484d' : '#7c5cff' });
  };
  syncSharing();

  browser.runtime.onMessage.addListener((raw, sender, sendResponse) => {
    const parsed = BackgroundMessageSchema.safeParse(raw);
    if (!parsed.success) return;
    const msg = parsed.data;

    if (msg.type === 'veil:ner-status') {
      nerStatusItem.setValue(msg.status);
      return;
    }

    if (msg.type === 'veil:ner-warmup') {
      ensureOffscreen()
        .then(() => browser.runtime.sendMessage({ type: 'veil:offscreen-warmup' }))
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: false }));
      return true;
    }

    if (msg.type === 'veil:ner-detect') {
      ensureOffscreen()
        .then(() => browser.runtime.sendMessage({ type: 'veil:offscreen-ner', text: msg.text }))
        .then((res) => sendResponse(res ?? { detections: [] }))
        .catch(() => sendResponse({ detections: [] }));
      return true;
    }

    const tabId = sender.tab?.id;
    if (tabId == null) return;

    if (msg.type === 'veil:stats') {
      const n = msg.stats.total;
      browser.action.setBadgeText({ tabId, text: n ? (n > 999 ? '999+' : String(n)) : '' });
    } else if (msg.type === 'veil:sharing') {
      msg.sharing ? sharingTabs.add(tabId) : sharingTabs.delete(tabId);
      syncSharing();
    }
  });

  browser.tabs.onRemoved.addListener((tabId) => {
    if (sharingTabs.delete(tabId)) syncSharing();
  });
});
