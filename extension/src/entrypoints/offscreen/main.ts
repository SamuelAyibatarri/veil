import { browser } from 'wxt/browser';
import { pipeline, env } from '@huggingface/transformers';
import type { Detection } from '@/engine';

// Run 100% locally in the extension offscreen document; cache weights in IndexedDB.
env.allowLocalModels = false;
env.useBrowserCache = true;

type NerItem = {
  entity_group?: string;
  entity?: string;
  score: number;
  word: string;
  start?: number;
  end?: number;
};

let nerPromise: Promise<(text: string, opts?: Record<string, unknown>) => Promise<NerItem[]>> | null = null;

function getNer() {
  if (!nerPromise) {
    nerPromise = pipeline('token-classification', 'Xenova/bert-base-NER', {
      dtype: 'q8',
    }) as unknown as Promise<(text: string, opts?: Record<string, unknown>) => Promise<NerItem[]>>;
  }
  return nerPromise;
}

browser.runtime.onMessage.addListener((raw: unknown, _sender, sendResponse) => {
  const msg = raw as { type?: string; text?: string };
  if (msg?.type !== 'veil:offscreen-ner' || typeof msg.text !== 'string') return;

  const text = msg.text;
  getNer()
    .then((run) => run(text, { ignore_labels: ['O'] }))
    .then((items) => {
      const dets: Detection[] = [];
      for (const item of items) {
        const label = item.entity_group ?? item.entity ?? '';
        // Flag person names (PER) and locations/addresses (LOC) as PII
        if (!/PER|LOC/.test(label) || item.score < 0.85) continue;
        if (typeof item.start === 'number' && typeof item.end === 'number' && item.end > item.start) {
          dets.push({
            start: item.start,
            end: item.end,
            category: 'pii',
            rule: label.includes('PER') ? 'ner-person' : 'ner-location',
            confidence: item.score,
          });
        }
      }
      sendResponse({ detections: dets });
    })
    .catch(() => sendResponse({ detections: [] }));

  return true; // keep channel open for async response
});
