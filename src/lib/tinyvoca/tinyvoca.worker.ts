/// <reference lib="webworker" />

// The CPU-only build: we only use the wasm execution provider, so the smaller
// `onnxruntime-web/wasm` entry is enough (no WebGPU/JSEP wasm blobs).
import * as ort from 'onnxruntime-web/wasm';
import { arabicPhonemize } from './arabicFrontend';
import { expandNumbers } from './numbers';

/**
 * Dedicated worker that owns the ~21 MB TinyVoca ONNX session.
 * It receives Arabic text, phonemizes it, runs the model, and returns raw PCM.
 * The main thread is responsible for playback (AudioContext / AnalyserNode).
 */

// Serve the runtime's wasm from a fixed public path so it works identically in
// Vite dev and production builds (this is a runtime fetch, not a source import).
ort.env.wasm.wasmPaths = '/ort/';
// One thread avoids needing COOP/COEP cross-origin-isolation headers.
ort.env.wasm.numThreads = 1;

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

const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void;
};

let session: ort.InferenceSession | null = null;
let symbolToId = new Map<string, number>();
let sampleRate = 24000;
let maxTokens = 512;
let initPromise: Promise<void> | null = null;

async function init(): Promise<void> {
  if (session) {
    return;
  }

  if (!initPromise) {
    initPromise = (async () => {
      const response = await fetch('/models/tinyvoca/model.json');
      if (!response.ok) {
        throw new Error(`Failed to load model.json (HTTP ${response.status})`);
      }

      const meta = (await response.json()) as {
        symbols?: string[];
        sample_rate?: number;
        max_tokens?: number;
      };
      if (!Array.isArray(meta.symbols) || !meta.symbols.length) {
        throw new Error('model.json is missing its symbol table');
      }

      symbolToId = new Map(meta.symbols.map((symbol, index) => [symbol, index]));
      sampleRate = meta.sample_rate ?? 24000;
      maxTokens = meta.max_tokens ?? 512;

      session = await ort.InferenceSession.create('/models/tinyvoca/model.onnx', {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
      });
    })().catch((error: unknown) => {
      initPromise = null;
      throw error;
    });
  }

  await initPromise;
}

async function runModel(
  phonemized: ReturnType<typeof arabicPhonemize>,
  speed: number
): Promise<Float32Array> {
  const tokens = BigInt64Array.from(phonemized.ids, (value) => BigInt(value));
  const stress = BigInt64Array.from(phonemized.stress, (value) => BigInt(value));

  const feeds: Record<string, ort.Tensor> = {
    tokens: new ort.Tensor('int64', tokens, [1, phonemized.ids.length]),
    stress: new ort.Tensor('int64', stress, [1, phonemized.stress.length]),
    voice: new ort.Tensor('int64', BigInt64Array.of(0n), [1]),
    speed: new ort.Tensor('float32', Float32Array.of(speed), [1]),
    pitch_shift: new ort.Tensor('float32', Float32Array.of(0.0), [1]),
    pitch_range: new ort.Tensor('float32', Float32Array.of(1.0), [1]),
  };

  const result = await (session as ort.InferenceSession).run(feeds);
  return result.audio.data as unknown as Float32Array;
}

function splitSentences(text: string): string[] {
  const matches = text.match(/[^.!?؟…؛:]+[.!?؟…؛:]?/g) ?? [text];
  const sentences = matches.map((sentence) => sentence.trim()).filter(Boolean);
  return sentences.length ? sentences : [text];
}

/**
 * Synthesizes one phrase, splitting recursively until each model call is under
 * `max_tokens`. The limit counts phonemes (BOS/EOS included), so we measure the
 * actual phonemized length instead of estimating from characters.
 */
async function synthesizePhrase(text: string, speed: number): Promise<Float32Array[]> {
  const phonemized = arabicPhonemize(expandNumbers(text), symbolToId);

  if (phonemized.ids.length <= maxTokens - 8) {
    return [await runModel(phonemized, speed)];
  }

  const words = text.split(/\s+/).filter(Boolean);
  if (words.length <= 1) {
    // A single word cannot be split further; let the model handle or reject it.
    return [await runModel(phonemized, speed)];
  }

  const middle = Math.floor(words.length / 2);
  const firstHalf = await synthesizePhrase(words.slice(0, middle).join(' '), speed);
  const secondHalf = await synthesizePhrase(words.slice(middle).join(' '), speed);
  return [...firstHalf, ...secondHalf];
}

async function synthesizeText(text: string, speed: number): Promise<Float32Array> {
  await init();

  const parts: Float32Array[] = [];
  for (const sentence of splitSentences(text)) {
    if (!sentence.trim()) {
      continue;
    }
    parts.push(...(await synthesizePhrase(sentence, speed)));
  }

  const total = parts.reduce((sum, part) => sum + part.length, 0);
  if (!total) {
    return new Float32Array(0);
  }

  const joined = new Float32Array(total);
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    offset += part.length;
  }
  return joined;
}

scope.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;

  void (async () => {
    try {
      if (request.type === 'init') {
        await init();
        scope.postMessage({ id: request.id, ok: true, sampleRate });
        return;
      }

      if (request.type === 'synthesize') {
        const speed =
          typeof request.speed === 'number' && request.speed > 0 ? request.speed : 1.1;
        const pcm = await synthesizeText(request.text ?? '', speed);
        scope.postMessage({ id: request.id, ok: true, pcm, sampleRate }, [
          pcm.buffer as ArrayBuffer,
        ]);
        return;
      }

      scope.postMessage({ id: request.id, ok: false, error: 'Unknown request type' });
    } catch (error) {
      scope.postMessage({
        id: request.id,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  })();
};
