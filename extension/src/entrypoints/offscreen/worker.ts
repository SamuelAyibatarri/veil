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
  word: string;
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
      const groups: Array<{ label: string; score: number; word: string }> = [];
      for (const item of items) {
        const raw = item.entity_group ?? item.entity ?? '';
        const label = raw.split('-').pop() ?? '';
        if (!/^(PER|LOC)$/.test(label)) continue;
        const isBegin = raw.startsWith('B-');
        const prev = groups[groups.length - 1];
        if (isBegin || !prev || prev.label !== label) {
          groups.push({ label, score: item.score, word: item.word.replace(/^##/, '') });
        } else {
          prev.score = Math.min(prev.score, item.score);
          prev.word += item.word.startsWith('##') ? item.word.slice(2) : ` ${item.word}`;
        }
      }

      const detections: Detection[] = [];
      let cursor = 0;
      for (const g of groups) {
        if (g.score < 0.85 || g.word.length < 2) continue;
        const idx = text.indexOf(g.word, cursor);
        if (idx === -1) continue;
        detections.push({
          start: idx,
          end: idx + g.word.length,
          category: 'pii',
          rule: g.label === 'PER' ? 'ner-person' : 'ner-location',
          confidence: g.score,
        });
        cursor = idx + g.word.length;
      }
      post({ id, detections });
    } catch {
      post({ id, detections: [] });
    }
  }
};
