import { browser } from 'wxt/browser';
import type { NerStatus } from '@/shared/settings';

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
let nextId = 1;
const pending = new Map<number, (res: unknown) => void>();

worker.onmessage = (e: MessageEvent<{ id?: number; type?: string; status?: NerStatus }>) => {
  const data = e.data;
  if (data.type === 'status' && data.status) {
    browser.runtime.sendMessage({ type: 'veil:ner-status', status: data.status }).catch(() => {});
    return;
  }
  if (typeof data.id === 'number') {
    pending.get(data.id)?.(data);
    pending.delete(data.id);
  }
};

function callWorker<T>(msg: { type: 'warmup' | 'detect'; text?: string }): Promise<T> {
  const id = nextId++;
  return new Promise((resolve) => {
    pending.set(id, resolve as (res: unknown) => void);
    worker.postMessage({ id, ...msg });
  });
}

browser.runtime.onMessage.addListener((raw: unknown, _sender, sendResponse) => {
  const msg = raw as { type?: string; text?: string };
  if (msg?.type === 'veil:offscreen-warmup') {
    callWorker({ type: 'warmup' }).then(sendResponse);
    return true;
  }
  if (msg?.type === 'veil:offscreen-ner' && typeof msg.text === 'string') {
    callWorker({ type: 'detect', text: msg.text }).then(sendResponse);
    return true;
  }
});
