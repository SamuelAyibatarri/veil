import { browser } from 'wxt/browser';
import { Redactor, type RedactorConfig } from '@/content/redactor';
import { installPeek } from '@/content/peek';
import { pickElement } from '@/content/picker';
import { cloak, domReady, uncloak } from '@/content/cloak';
import {
  DEFAULT_SETTINGS,
  domainOf,
  getSettings,
  sharingItem,
  updateDomain,
  watchSettings,
  type VeilSettings,
} from '@/shared/settings';
import { ContentMessageSchema, type BackgroundMessage } from '@/shared/messages';

const host = location.hostname || 'local-file';

const nerProvider = {
  async detect(text: string) {
    try {
      const res = (await browser.runtime.sendMessage({
        type: 'veil:ner-detect',
        text,
      } satisfies BackgroundMessage)) as { detections?: import('@/engine').Detection[] } | undefined;
      return res?.detections ?? [];
    } catch {
      return [];
    }
  },
};

const toConfig = (s: VeilSettings): RedactorConfig => ({
  detect: {
    categories: s.categories,
    entropy: s.entropy,
    custom: s.customRules.filter((r) => r.enabled),
  },
  shields: domainOf(s, host).shields,
  ner: s.localAi ? nerProvider : undefined,
});

const isActive = (s: VeilSettings, sharing: boolean) =>
  s.enabled && !domainOf(s, host).disabled && (s.activation === 'always' || sharing);

export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_start',
  allFrames: true,
  matchAboutBlank: true,

  async main(ctx) {
    cloak();
    const redactor = new Redactor(toConfig(DEFAULT_SETTINGS));
    redactor.start();

    if (window === window.top) {
      redactor.onChange = (stats) => {
        try {
          browser.runtime.sendMessage({ type: 'veil:stats', stats } satisfies BackgroundMessage).catch(() => {});
        } catch {
          // Extension context invalidated after reload — ignore
        }
      };
    }

    // Bridge MAIN-world getDisplayMedia detector -> background service worker.
    const onWindowMsg = (e: MessageEvent) => {
      if (e.source !== window || e.data?.__veil !== 'sharing') return;
      try {
        browser.runtime
          .sendMessage({ type: 'veil:sharing', sharing: Boolean(e.data.sharing) } satisfies BackgroundMessage)
          .catch(() => {});
      } catch {
        // Extension context invalidated after reload — ignore
      }
    };
    window.addEventListener('message', onWindowMsg);

    let removePeek: (() => void) | null = installPeek();
    let currentSettings = DEFAULT_SETTINGS;
    let currentSharing = false;

    const apply = (s: VeilSettings, sharing: boolean) => {
      currentSettings = s;
      currentSharing = sharing;
      if (isActive(s, sharing)) {
        redactor.configure(toConfig(s));
        redactor.start();
        removePeek ??= installPeek();
      } else {
        redactor.stop();
        removePeek?.();
        removePeek = null;
      }
    };

    const [initialSettings, initialSharing] = await Promise.all([getSettings(), sharingItem.getValue()]);
    apply(initialSettings, initialSharing);
    const unwatchSettings = watchSettings((s) => apply(s, currentSharing));
    const unwatchSharing = sharingItem.watch((sh) => apply(currentSettings, sh));

    if (isActive(initialSettings, initialSharing)) {
      await domReady();
      redactor.rescan();
    }
    uncloak();

    const onMessage = (raw: unknown, _sender: unknown, respond: (r: unknown) => void) => {
      const parsed = ContentMessageSchema.safeParse(raw);
      if (!parsed.success) return;
      const msg = parsed.data;
      if (msg.type === 'veil:sync') {
        Promise.all([getSettings(), sharingItem.getValue()]).then(([s, sh]) => apply(s, sh));
        respond(true);
        return;
      }
      if (window !== window.top) return;
      if (msg.type === 'veil:get-stats') respond(redactor.stats());
      if (msg.type === 'veil:start-picker') {
        pickElement().then((sel) => {
          if (sel) updateDomain(host, (d) => ({ ...d, shields: [...new Set([...d.shields, sel])] }));
        });
        respond(true);
      }
    };
    browser.runtime.onMessage.addListener(onMessage);

    ctx.onInvalidated(() => {
      unwatchSettings();
      unwatchSharing();
      window.removeEventListener('message', onWindowMsg);
      browser.runtime.onMessage.removeListener(onMessage);
      removePeek?.();
      redactor.stop();
    });
  },
});
