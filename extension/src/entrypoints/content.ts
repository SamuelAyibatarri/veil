import { browser } from 'wxt/browser';
import { Redactor, type RedactorConfig } from '@/content/redactor';
import { installPeek } from '@/content/peek';
import { pickElement } from '@/content/picker';
import { cloak, domReady, uncloak } from '@/content/cloak';
import { DEFAULT_SETTINGS, domainOf, getSettings, updateDomain, watchSettings, type VeilSettings } from '@/shared/settings';
import { ContentMessageSchema, type BackgroundMessage } from '@/shared/messages';

const host = location.hostname;

const toConfig = (s: VeilSettings): RedactorConfig => ({
  detect: { categories: s.categories, entropy: s.entropy },
  shields: domainOf(s, host).shields,
});
const isActive = (s: VeilSettings) => s.enabled && !domainOf(s, host).disabled;

export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_start',
  allFrames: true,
  matchAboutBlank: true,

  async main(ctx) {
    // Hide the page until the first full redaction pass is done (no flash of secrets).
    cloak();
    // Fail-safe: start immediately with defaults so nothing paints unblurred while storage loads.
    const redactor = new Redactor(toConfig(DEFAULT_SETTINGS));
    redactor.start();

    if (window === window.top) {
      redactor.onChange = (stats) => {
        browser.runtime.sendMessage({ type: 'veil:stats', stats } satisfies BackgroundMessage).catch(() => {});
      };
    }

    let removePeek: (() => void) | null = installPeek();

    const apply = (s: VeilSettings) => {
      if (isActive(s)) {
        redactor.configure(toConfig(s));
        redactor.start();
        removePeek ??= installPeek();
      } else {
        redactor.stop();
        removePeek?.();
        removePeek = null;
      }
    };
    const initial = await getSettings();
    apply(initial);
    const unwatch = watchSettings(apply);
    if (isActive(initial)) {
      await domReady();
      redactor.rescan();
    }
    uncloak();

    const onMessage = (raw: unknown, _sender: unknown, respond: (r: unknown) => void) => {
      if (window !== window.top) return; // only the top frame answers the popup
      const parsed = ContentMessageSchema.safeParse(raw);
      if (!parsed.success) return;
      const msg = parsed.data;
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
      unwatch();
      browser.runtime.onMessage.removeListener(onMessage);
      removePeek?.();
      redactor.stop();
    });
  },
});
