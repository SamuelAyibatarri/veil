import { pipeline, env } from '@huggingface/transformers';
import type { Detection } from '@/engine';

env.allowLocalModels = false;
env.useBrowserCache = true;
if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.wasmPaths = `${self.location.origin}/ort/`;
  env.backends.onnx.wasm.numThreads = 1;
}

type NerItem = {
  entity_group?: string;
  entity?: string;
  score: number;
  start?: number;
  end?: number;
};

let nerPromise: Promise<(text: string, opts?: Record<string, unknown>) => Promise<NerItem[]>> | null = null;

const post = (msg: unknown) => self.postMessage(msg);

function getNer() {
  if (!nerPromise) {
    post({ type: 'status', status: { state: 'downloading', progress: 0 } });
    nerPromise = (
      pipeline('token-classification', 'Xenova/bert-base-NER', {
        dtype: 'q8',
        progress_callback: (info: { status?: string; progress?: number; file?: string }) => {
          if (info.status === 'progress' && typeof info.progress === 'number') {
            post({ type: 'status', status: { state: 'downloading', progress: Math.round(info.progress), file: info.file } });
          } else if (info.status === 'ready') {
            post({ type: 'status', status: { state: 'ready' } });
          }
        },
      }) as unknown as Promise<(text: string, opts?: Record<string, unknown>) => Promise<NerItem[]>>
    )
      .then((fn) => {
        post({ type: 'status', status: { state: 'ready' } });
        return fn;
      })
      .catch((err) => {
        nerPromise = null;
        post({ type: 'status', status: { state: 'error', message: err instanceof Error ? err.message : 'Failed to load model' } });
        throw err;
      });
  }
  return nerPromise;
}

self.onmessage = async (e: MessageEvent<{ id: number; type: 'warmup' | 'detect'; text?: string }>) => {
  const { id, type, text } = e.data;
  if (type === 'warmup') {
    try {
      await getNer();
      post({ id, ok: true });
    } catch {
      post({ id, ok: false });
    }
    return;
  }

  if (type === 'detect' && typeof text === 'string') {
    try {
      const run = await getNer();
      const items = await run(text, { ignore_labels: ['O'] });
      const detections: Detection[] = [];
      for (const item of items) {
        const label = item.entity_group ?? item.entity ?? '';
        if (!/PER|LOC/.test(label) || item.score < 0.85) continue;
        if (typeof item.start === 'number' && typeof item.end === 'number' && item.end > item.start) {
          detections.push({
            start: item.start,
            end: item.end,
            category: 'pii',
            rule: label.includes('PER') ? 'ner-person' : 'ner-location',
            confidence: item.score,
          });
        }
      }
      post({ id, detections });
    } catch {
      post({ id, detections: [] });
    }
  }
};
