# Luma — Interactive AI Robot Companion

A full-screen interactive AI robot companion with spring-interpolated animated expressions, three hot-swappable face styles (**Sleek OLED**, **Retro LED Matrix**, **Cyber Glass**), MediaPipe face/gaze tracking, an ambient voice input pipeline, a DeepSeek vision/chat route, and a local **tiny-voca-arabic** text-to-speech voice running in the browser.

Built on **Next.js 15 App Router** with React 19, Tailwind CSS 4, MediaPipe Tasks Vision, and ONNX Runtime Web.

---

## Project structure

| Purpose | Path |
| --- | --- |
| App Router layout | `src/app/layout.tsx` |
| App Router page (client-only robot) | `src/app/page.tsx` |
| Root robot component | `src/App.tsx` |
| Observation API (`POST /api/observe`) | `src/app/api/observe/route.ts` |
| Observation / DeepSeek logic | `src/lib/observe.ts` |
| Speech-to-text proxy (`POST /api/transcribe`) | `src/app/api/transcribe/route.ts` |
| Groq Whisper (STT) helper | `src/lib/transcribe.ts` |
| Ambient voice capture (VAD → WAV) | `src/components/VoiceInput.tsx` |
| MediaPipe face/gaze + frame capture | `src/components/VisionTracker.tsx` |
| Animated robot face | `src/components/RobotFace.tsx` |
| Corner controls (`H` to toggle) | `src/components/ControlDrawer.tsx` |
| TTS orchestrator (playback, fallback) | `src/lib/tts.ts` |
| TinyVoca worker + client | `src/lib/tinyvoca/tinyvoca.worker.ts`, `src/lib/tinyvoca/client.ts` |
| Arabic phonemizer + number reader | `src/lib/tinyvoca/arabicFrontend.ts`, `src/lib/tinyvoca/numbers.ts` |
| Local TTS model files | `public/models/tinyvoca/` |
| ONNX Runtime wasm assets | `public/ort/` |
| MediaPipe face model + wasm | `public/models/mediapipe/`, `public/mediapipe/wasm/` |
| Environment template | `.env.example` |

---

## Running

```bash
npm install
npm run dev
```

Open **http://localhost:3000/**. Another port:

```bash
npm run dev -- -p 3001
```

Production: `npm run build && npm start`.

Scripts:

```bash
npm test               # node:test suite
npm run lint           # tsc --noEmit
npm run validate:tts   # runs the real ONNX model in Node (audio + speed sanity check)
```

---

## Configuration

Copy `.env.example` to `.env`:

```env
# Groq Whisper (speech-to-text)
GROQ_API_KEY=gsk-your-groq-key
# optional; defaults to https://api.groq.com/openai/v1
# GROQ_BASE_URL=https://api.groq.com/openai/v1
# GROQ_ASR_MODEL=whisper-large-v3-turbo
# GROQ_ASR_LANGUAGE=ar

# DeepSeek (chat / vision)
DEEPSEEK_API_KEY=sk-your-deepseek-key
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-flash
LUMA_DIALECT=syrian
```

- **`deepseek-flash`** supports vision; `deepseek-v4-pro` is text-only (the route omits the image for it automatically).
- **`LUMA_DIALECT`**: `syrian` (default) for light Levantine colloquial, or `msa` for formal Arabic. Restart after changing.
- Both keys stay server-side (`src/lib/observe.ts` for DeepSeek, `src/lib/transcribe.ts` for Groq).
- Speech-to-text uses **Groq Whisper Large v3 Turbo** (`whisper-large-v3-turbo`). Set `GROQ_BASE_URL` if you use a custom/OpenAI-compatible endpoint (base URL or the full `/audio/transcriptions` URL both work). `GROQ_ASR_LANGUAGE` is optional; omit it for auto-detection.
- Set **Controls (`H`) → Vision Intelligence → Live API**.
- Replies are forced to be **fully diacritized Arabic** so the TTS can pronounce them, and the prompt gives Luma a playful kid-comedian personality with respectful appearance compliments.

---

## Ambient voice input

There is no push-to-talk. The pipeline is gated so it only listens when appropriate:

```mermaid
flowchart TD
    A[MediaPipe Face Landmarker] --> B{Face centered + looking at robot?}
    B -- no --> A
    B -- yes --> C[Arm microphone + VAD]
    C --> D{Speech detected?}
    D -- no --> A
    D -- yes --> E[Record 0.4-12 s WAV clip]
    E --> F[POST /api/transcribe → Groq Whisper large-v3-turbo]
    F --> G{Transcript?}
    G -- no --> H[Fallback to browser SpeechRecognition]
    G -- yes --> I[Capture frame + POST /api/observe]
    H --> I
    I --> J[DeepSeek Syrian comedian reply]
    J --> K[TinyVoca speaks at speed 1.1]
```

- Microphone capture starts only after you enable it in the drawer (browser permission prompt).
- Energy VAD splits speech into short clips; echo cancellation, noise suppression, and auto gain are requested from the mic.
- Browser `SpeechRecognition` (`ar-SA`) runs as a fallback if Groq Whisper is unavailable or fails.
- Recognition pauses while Luma is speaking/thinking so it does not transcribe its own voice.
- If a person just walks by without speaking, the existing dwell → frame → compliment path still fires.

---

## TinyVoca Arabic voice

The model is `oddadmix/tiny-voca-arabic` (Apache-2.0), stored locally in `public/models/tinyvoca/` (`model.onnx`, `model.json`, `config.json`). In git, `model.onnx` is committed as `model.onnx.part0..3` and reassembled automatically by `scripts/assemble-model.mjs` during `npm install` (postinstall) and `npm run build` (prebuild).

- `src/lib/tts.ts` → `src/lib/tinyvoca/client.ts` → `tinyvoca.worker.ts` (one long-lived ONNX session).
- The worker runs the Arabic front end (`arabicFrontend.ts` + `numbers.ts`) → `tokens`/`stress` tensors → `onnxruntime-web` CPU wasm at **speed 1.1**.
- PCM (24 kHz) is transferred back and played through the existing `AudioContext` + `AnalyserNode`, driving mouth animation.
- Select **Controls (`H`) → Voice Output → TinyVoca Local**. Latin/English text falls back to Web Speech because the model is Arabic-only.

---

## Limitations

- The TTS model is MSA-based; Syrian colloquial text is pronounced with MSA phonology. Keep replies short and diacritized for best results.
- Browser `SpeechRecognition` (the fallback) is Chromium-only and may use a cloud service.
- Groq Whisper auto-detects language unless `GROQ_ASR_LANGUAGE` is set; short gated clips improve accuracy in noisy rooms.
- VAD thresholds live at the top of `src/components/VoiceInput.tsx` if you need to tune sensitivity.
