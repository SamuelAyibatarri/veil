import { browser } from 'wxt/browser';
import { pipeline, env } from '@huggingface/transformers';
import type { Detection } from '@/engine';
import type { NerStatus } from '@/shared/settings';

// Run 100% locally in the extension offscreen document; cache weights in IndexedDB.
env.allowLocalModels = false;
env.useBrowserCache = true;
if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.wasmPaths = browser.runtime.getURL('/ort/' as Parameters<typeof browser.runtime.getURL>[0]);
  env.backends.onnx.wasm.numThreads = 1;
}

type NerItem = {
  entity_group?: string;
  entity?: string;
  score: number;
  word: string;
  start?: number;
  end?: number;
};

let nerPromise: Promise<(text: string, opts?: Record<string, unknown>) => Promise<NerItem[]>> | null = null;

const report = (status: NerStatus) => {
  browser.runtime.sendMessage({ type: 'veil:ner-status', status }).catch(() => {});
};

function getNer() {
  if (!nerPromise) {
    report({ state: 'downloading', progress: 0 });
    nerPromise = (
      pipeline('token-classification', 'Xenova/bert-base-NER', {
        dtype: 'q8',
        progress_callback: (info: { status?: string; progress?: number; file?: string }) => {
          if (info.status === 'progress' && typeof info.progress === 'number') {
            report({ state: 'downloading', progress: Math.round(info.progress), file: info.file });
          } else if (info.status === 'ready') {
            report({ state: 'ready' });
          }
        },
      }) as unknown as Promise<(text: string, opts?: Record<string, unknown>) => Promise<NerItem[]>>
    )
      .then((fn) => {
        report({ state: 'ready' });
        return fn;
      })
      .catch((err) => {
        nerPromise = null;
        report({ state: 'error', message: err instanceof Error ? err.message : 'Failed to load model' });
        throw err;
      });
  }
  return nerPromise;
}

browser.runtime.onMessage.addListener((raw: unknown, _sender, sendResponse) => {
  const msg = raw as { type?: string; text?: string };
  if (msg?.type === 'veil:offscreen-warmup') {
    getNer()
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (msg?.type !== 'veil:offscreen-ner' || typeof msg.text !== 'string') return;

  const text = msg.text;
  getNer()
    .then((run) => run(text, { ignore_labels: ['O'] }))
    .then((items) => {
      const dets: Detection[] = [];
      for (const item of items) {
        const label = item.entity_group ?? item.entity ?? '';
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

  return true;
});
