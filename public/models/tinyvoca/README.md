# TinyVoca Arabic (oddadmix/tiny-voca-arabic)

Local ONNX TTS model files used by the robot:

- `model.onnx` — the 4.5M-parameter acoustic model + synthesizer (24 kHz mono).
- `model.json` — runtime metadata: symbol table, `sample_rate`, `max_tokens`, I/O names.
- `config.json` — architecture metadata (not read at runtime).

Source: <https://huggingface.co/oddadmix/tiny-voca-arabic> (Apache-2.0).

## How it is wired

1. `src/lib/tts.ts` detects `/models/tinyvoca/model.json` and, when the
   **TinyVoca Local** voice mode is selected, delegates synthesis.
2. `src/lib/tinyvoca/client.ts` posts text to
   `src/lib/tinyvoca/tinyvoca.worker.ts` (one long-lived worker caches the ONNX session).
3. The worker runs the Arabic front end (`src/lib/tinyvoca/arabicFrontend.ts`
   and `numbers.ts`) to turn text into `tokens` + `stress`, then calls
   `onnxruntime-web`.
4. The returned `Float32Array` (24 kHz) is played on the main thread through the
   existing `AudioContext` + `AnalyserNode`, which also drives mouth animation.

## Requirements

- The model only speaks **Modern Standard Arabic**. Latin text falls back to the
  browser Web Speech voice.
- The text must be **fully diacritized (tashkeel)**. The DeepSeek route prompt
  enforces this so the neural CATT diacritizer is not needed.
- ONNX Runtime wasm loader files are served from `public/ort/`
  (`ort-wasm-simd-threaded.wasm` + `.mjs`). They are already included.

## Replacing the model

To use another tiny-voca variant, replace `model.onnx` and `model.json` with the
new export. The symbol table is read from `model.json` at runtime, so no code
change is required as long as the input/output contract is the same.
