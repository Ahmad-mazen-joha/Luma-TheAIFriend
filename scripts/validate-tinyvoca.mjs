/**
 * Dev-only sanity check: runs the real Arabic model in Node via the wasm build,
 * to verify the phonemizer + tensor contract produce non-silent audio.
 *
 *   node --import tsx scripts/validate-tinyvoca.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import * as ort from 'onnxruntime-web/wasm';
import { arabicPhonemize } from '../src/lib/tinyvoca/arabicFrontend.ts';
import { createSymbolMap } from '../src/lib/tinyvoca/symbols.ts';

ort.env.wasm.numThreads = 1;

const wasmBuffer = fs.readFileSync(path.resolve('public/ort/ort-wasm-simd-threaded.wasm'));
ort.env.wasm.wasmBinary = wasmBuffer.buffer.slice(
  wasmBuffer.byteOffset,
  wasmBuffer.byteOffset + wasmBuffer.byteLength
);
ort.env.wasm.wasmPaths = path.resolve('public/ort') + '/';

const meta = JSON.parse(fs.readFileSync('public/models/tinyvoca/model.json', 'utf8'));
const symbolMap = createSymbolMap(meta.symbols);

const text = 'مَرْحَبًا بِكُمْ فِي عَالَمِ الذَّكَاءِ الاِصْطِنَاعِيّ.';
const phonemized = arabicPhonemize(text, symbolMap);
console.log('tokens:', phonemized.ids.length, 'stress:', phonemized.stress.length);
console.log('symbols:', phonemized.symbols.join(' '));

const modelBytes = fs.readFileSync('public/models/tinyvoca/model.onnx');
const session = await ort.InferenceSession.create(modelBytes, {
  executionProviders: ['wasm'],
});
console.log('inputs:', session.inputNames, 'outputs:', session.outputNames);

const toBigInt64 = (values) => BigInt64Array.from(values, (value) => BigInt(value));
const feeds = {
  tokens: new ort.Tensor('int64', toBigInt64(phonemized.ids), [1, phonemized.ids.length]),
  stress: new ort.Tensor('int64', toBigInt64(phonemized.stress), [1, phonemized.stress.length]),
  voice: new ort.Tensor('int64', BigInt64Array.of(0n), [1]),
  speed: new ort.Tensor('float32', Float32Array.of(1.1), [1]),
  pitch_shift: new ort.Tensor('float32', Float32Array.of(0.0), [1]),
  pitch_range: new ort.Tensor('float32', Float32Array.of(1.0), [1]),
};

const result = await session.run(feeds);
const audio = result.audio.data;
let peak = 0;
let energy = 0;
for (let i = 0; i < audio.length; i++) {
  peak = Math.max(peak, Math.abs(audio[i]));
  energy += audio[i] * audio[i];
}
console.log(
  `audio samples: ${audio.length}  duration: ${(audio.length / 24000).toFixed(2)}s  ` +
    `peak: ${peak.toFixed(4)}  rms: ${Math.sqrt(energy / Math.max(1, audio.length)).toFixed(4)}`
);
