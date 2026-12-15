/**
 * Main-thread façade for the TinyVoca worker.
 *
 * Keeps one worker alive so the ONNX session is compiled only once, and
 * forwards PCM back via a transferable ArrayBuffer (no large copies).
 */

interface WorkerRequest {
  id: number;
  type: 'init' | 'synthesize';
  text?: string;
  speed?: number;
}

interface WorkerResponse {
  id: number;
  ok: boolean;
  pcm?: Float32Array;
  sampleRate?: number;
  error?: string;
}

interface PendingRequest {
  resolve: (response: WorkerResponse) => void;
  reject: (error: Error) => void;
}

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, PendingRequest>();

function createWorker(): Worker {
  const instance = new Worker(new URL('./tinyvoca.worker.ts', import.meta.url), {
    type: 'module',
  });

  instance.onmessage = (event: MessageEvent<WorkerResponse>) => {
    const entry = pending.get(event.data.id);
    if (!entry) {
      return;
    }
    pending.delete(event.data.id);
    if (event.data.ok) {
      entry.resolve(event.data);
    } else {
      entry.reject(new Error(event.data.error ?? 'TinyVoca worker error'));
    }
  };

  instance.onerror = (event) => {
    const error = new Error(event.message || 'TinyVoca worker crashed');
    for (const entry of pending.values()) {
      entry.reject(error);
    }
    pending.clear();
    instance.terminate();
    if (worker === instance) {
      worker = null;
    }
  };

  return instance;
}

function getWorker(): Worker {
  if (!worker) {
    worker = createWorker();
  }
  return worker;
}

function request(
  type: WorkerRequest['type'],
  text?: string,
  speed?: number
): Promise<WorkerResponse> {
  return new Promise<WorkerResponse>((resolve, reject) => {
    const id = nextId;
    nextId += 1;
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ id, type, text, speed } satisfies WorkerRequest);
  });
}

/**
 * Loads the model once. Call this when the user selects TinyVoca so the first
 * sentence is not delayed by the ~21 MB model download.
 */
export async function initTinyVoca(): Promise<number> {
  const response = await request('init');
  return response.sampleRate ?? 24000;
}

/**
 * Synthesizes Arabic text to 24 kHz mono PCM. Throws if the text is not
 * pronounceable Arabic (the caller then falls back to Web Speech).
 */
export async function synthesizeText(
  text: string,
  speed = 1.1
): Promise<Float32Array> {
  const response = await request('synthesize', text, speed);
  if (!response.pcm) {
    throw new Error('TinyVoca returned no audio');
  }
  return response.pcm;
}

export function disposeTinyVoca(): void {
  if (worker) {
    worker.terminate();
    worker = null;
  }
  for (const entry of pending.values()) {
    entry.reject(new Error('TinyVoca worker disposed'));
  }
  pending.clear();
}
