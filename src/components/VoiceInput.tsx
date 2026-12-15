'use client';

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
} from 'react';
import type { VoiceStatus } from '../types/robot';

export interface VoiceInputHandle {
  /** Creates/resumes the AudioContext inside the enabling user gesture. */
  prime: () => void;
}

export interface VoiceInputProps {
  /** Microphone capture is allowed at all (user toggled it on). */
  enabled: boolean;
  /** A person is facing the robot and it is not busy speaking/thinking. */
  armed: boolean;
  onStatusChange?: (status: VoiceStatus, detail?: string) => void;
  onTranscript: (text: string) => void;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0?: { transcript?: string };
  }>;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

const START_RMS = 0.02;
const STOP_RMS = 0.012;
const START_MS = 150;
const STOP_MS = 800;
const MIN_SEGMENT_MS = 400;
const MAX_SEGMENT_MS = 12_000;
const PRE_ROLL_SECONDS = 0.4;
const TARGET_SAMPLE_RATE = 16_000;

function getRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** Linear resampling of mono float PCM. */
function resample(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate || input.length === 0) return input;
  const ratio = fromRate / toRate;
  const length = Math.max(1, Math.round(input.length / ratio));
  const output = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    const position = i * ratio;
    const i0 = Math.min(input.length - 1, Math.floor(position));
    const i1 = Math.min(input.length - 1, i0 + 1);
    const fraction = position - i0;
    output[i] = input[i0] * (1 - fraction) + input[i1] * fraction;
  }
  return output;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i += 1) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

/** Encodes mono float PCM as a 16-bit little-endian WAV blob. */
function encodeWav(samples: Float32Array, sampleRate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Blob([view], { type: 'audio/wav' });
}

/**
 * Ambient voice capture.
 *
 * Doesn't listen continuously: it only records when `armed` (a face is looking
 * at the robot). A small energy VAD splits speech into short clips, each clip is
 * sent to Groq Whisper, and browser SpeechRecognition is kept as a fallback.
 */
export const VoiceInput = forwardRef<VoiceInputHandle, VoiceInputProps>(
  function VoiceInput({ enabled, armed, onStatusChange, onTranscript }, ref) {
  const enabledRef = useRef(enabled);
  const armedRef = useRef(armed);
  const onStatusRef = useRef(onStatusChange);
  const onTranscriptRef = useRef(onTranscript);

  const startRecognitionRef = useRef<(() => void) | null>(null);
  const stopRecognitionRef = useRef<(() => void) | null>(null);
  const abortSegmentRef = useRef<(() => void) | null>(null);
  const finalizeRef = useRef<(() => void) | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);

  const prime = useCallback(() => {
    if (typeof window === 'undefined') return;
    try {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!audioContextRef.current) {
        audioContextRef.current = new AudioCtor();
      }
      void audioContextRef.current.resume().catch(() => {});
    } catch {
      // AudioContext unavailable; the effect will report it.
    }
  }, []);

  useImperativeHandle(ref, () => ({ prime }), [prime]);

  // These logs appear in the BROWSER DevTools console, not the server terminal.
  useEffect(() => {
    console.info('[VoiceInput] component mounted');
  }, []);

  useEffect(() => {
    console.info('[VoiceInput] props', { enabled, armed });
  }, [enabled, armed]);

  useEffect(() => {
    onStatusRef.current = onStatusChange;
  }, [onStatusChange]);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);

  useEffect(() => {
    enabledRef.current = enabled;
  }, [enabled]);

  // Start/stop capture and the browser STT fallback as arming changes.
  useEffect(() => {
    armedRef.current = armed;
    if (!enabled) return;
    console.info('[VoiceInput] armed =', armed);

    if (armed) {
      onStatusRef.current?.('armed');
      startRecognitionRef.current?.();
    } else {
      stopRecognitionRef.current?.();
      // Finish (and send) any clip already in progress instead of discarding it.
      finalizeRef.current?.();
      onStatusRef.current?.('idle');
    }
  }, [armed, enabled]);

  useEffect(() => {
    if (!enabled) {
      onStatusRef.current?.('off');
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      onStatusRef.current?.('unsupported', 'Microphone capture is unavailable in this browser.');
      return;
    }

    let cancelled = false;
    let stream: MediaStream | null = null;
    let context: AudioContext | null = null;
    let processor: ScriptProcessorNode | null = null;
    let sink: GainNode | null = null;
    let analyser: AnalyserNode | null = null;
    let timeData: Uint8Array | null = null;
    let vadTimer: number | null = null;
    let recognition: SpeechRecognitionLike | null = null;
    let recognitionRunning = false;
    let restartTimer: number | null = null;
    let sttLast: { text: string; at: number } | null = null;

    let recording = false;
    let segmentStart = 0;
    let loudSince: number | null = null;
    let lastLoud = 0;
    let noiseFloor = 0.01;
    let pcmChunks: Float32Array[] = [];
    let preRoll: Float32Array[] = [];
    let processing = false;

    const resumeOnGesture = () => {
      void context?.resume().catch(() => {});
    };

    const setStatus = (status: VoiceStatus, detail?: string) => {
      if (!cancelled) onStatusRef.current?.(status, detail);
    };

    const clearSegment = () => {
      recording = false;
      pcmChunks = [];
      loudSince = null;
      segmentStart = 0;
    };
    abortSegmentRef.current = clearSegment;

    const startRecognition = () => {
      if (!recognition || recognitionRunning || !armedRef.current || cancelled) return;
      try {
        recognition.start();
        recognitionRunning = true;
      } catch {
        // Already started or blocked; ignore.
      }
    };

    const stopRecognition = () => {
      if (restartTimer !== null) {
        clearTimeout(restartTimer);
        restartTimer = null;
      }
      if (recognition && recognitionRunning) {
        try {
          recognition.stop();
        } catch {
          // Already stopped.
        }
        recognitionRunning = false;
      }
    };
    startRecognitionRef.current = startRecognition;
    stopRecognitionRef.current = stopRecognition;

    const ensureRecognition = () => {
      const Ctor = getRecognitionCtor();
      if (!Ctor) {
        setStatus(
          'unsupported',
          'Browser speech recognition is unavailable; Groq Whisper will still transcribe clips.'
        );
        return;
      }

      recognition = new Ctor();
      recognition.lang = 'ar-SA';
      recognition.continuous = true;
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.onresult = (event) => {
        let finalText = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          if (result?.isFinal) {
            finalText += result[0]?.transcript ?? '';
          }
        }
        const text = finalText.trim();
        if (text) {
          sttLast = { text, at: performance.now() };
        }
      };
      recognition.onerror = (event) => {
        if (event?.error === 'not-allowed' || event?.error === 'service-not-allowed') {
          setStatus('unsupported', 'Microphone permission was denied.');
        }
      };
      recognition.onend = () => {
        recognitionRunning = false;
        if (!cancelled && armedRef.current && enabledRef.current) {
          restartTimer = window.setTimeout(() => {
            restartTimer = null;
            startRecognition();
          }, 300);
        }
      };
    };

    const finalizeSegment = async () => {
      if (!recording) return;
      recording = false;

      const chunks = pcmChunks;
      pcmChunks = [];

      if (processing) return;

      const sampleRate = context?.sampleRate ?? 48_000;
      const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
      if (total < (sampleRate * MIN_SEGMENT_MS) / 1000) {
        setStatus(armedRef.current ? 'armed' : 'idle');
        return;
      }

      processing = true;
      setStatus('transcribing');

      try {
        const merged = new Float32Array(total);
        let offset = 0;
        for (const chunk of chunks) {
          merged.set(chunk, offset);
          offset += chunk.length;
        }

        const resampled = resample(merged, sampleRate, TARGET_SAMPLE_RATE);
        const wav = encodeWav(resampled, TARGET_SAMPLE_RATE);
        console.info('[VoiceInput] sending clip to ASR', {
          durationMs: Math.round((resampled.length / TARGET_SAMPLE_RATE) * 1000),
          bytes: wav.size,
        });

        let text = '';
        try {
          const form = new FormData();
          form.append('file', wav, 'speech.wav');
          const response = await fetch('/api/transcribe', { method: 'POST', body: form });
          const data = (await response.json().catch(() => null)) as
            | { text?: string; error?: string }
            | null;
          if (response.ok && data?.text) {
            text = data.text.trim();
            console.info('[VoiceInput] Groq Whisper transcript:', text);
          } else {
            console.warn(
              '[VoiceInput] Groq Whisper failed',
              response.status,
              data?.error ?? ''
            );
          }
        } catch (error) {
          console.warn('[VoiceInput] ASR request error', error);
        }

        if (!text && sttLast && performance.now() - sttLast.at < 7000) {
          text = sttLast.text;
          console.info('[VoiceInput] using browser STT fallback:', text);
        }

        if (text) {
          sttLast = null;
          onTranscriptRef.current(text);
        } else {
          console.warn('[VoiceInput] no transcript produced');
          setStatus(armedRef.current ? 'armed' : 'idle', 'No speech was recognized.');
        }
      } finally {
        processing = false;
        if (!cancelled) {
          setStatus(armedRef.current ? 'armed' : 'idle');
        }
      }
    };

    const vadTick = () => {
      if (cancelled || !enabledRef.current) return;

      if (!armedRef.current) {
        clearSegment();
        return;
      }
      if (processing || !analyser || !timeData) return;

      analyser.getByteTimeDomainData(timeData as Uint8Array<ArrayBuffer>);
      let sumSquares = 0;
      for (let i = 0; i < timeData.length; i += 1) {
        const centered = (timeData[i] - 128) / 128;
        sumSquares += centered * centered;
      }
      const rms = Math.sqrt(sumSquares / timeData.length);
      const now = performance.now();

      if (!recording) {
        // Adaptive noise floor: in a loud room the gate rises instead of
        // triggering on constant background sound.
        noiseFloor = noiseFloor * 0.95 + rms * 0.05;
        const startThreshold = Math.max(START_RMS, noiseFloor * 2.4);
        if (rms > startThreshold) {
          if (loudSince === null) loudSince = now;
          if (now - loudSince >= START_MS) {
            recording = true;
            segmentStart = now;
            lastLoud = now;
            pcmChunks = preRoll.slice();
            preRoll = [];
            console.info('[VoiceInput] speech start', { rms: rms.toFixed(4) });
            setStatus('recording');
          }
        } else {
          loudSince = null;
        }
        return;
      }

      const stopThreshold = Math.max(STOP_RMS, noiseFloor * 1.5);
      if (rms > stopThreshold) {
        lastLoud = now;
      }
      if (now - lastLoud >= STOP_MS || now - segmentStart >= MAX_SEGMENT_MS) {
        void finalizeSegment();
      }
    };

    finalizeRef.current = () => {
      if (recording) {
        void finalizeSegment();
      }
    };

    const boot = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        const AudioCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;
        context = audioContextRef.current ?? new AudioCtor();
        audioContextRef.current = context;
        void context.resume().catch(() => {});
        window.addEventListener('pointerdown', resumeOnGesture);
        window.addEventListener('keydown', resumeOnGesture);

        const source = context.createMediaStreamSource(stream);
        analyser = context.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0.6;
        timeData = new Uint8Array(new ArrayBuffer(analyser.fftSize));
        source.connect(analyser);

        processor = context.createScriptProcessor(4096, 1, 1);
        processor.onaudioprocess = (event) => {
          if (cancelled) return;
          const copy = new Float32Array(event.inputBuffer.getChannelData(0));
          if (recording) {
            pcmChunks.push(copy);
          } else {
            preRoll.push(copy);
            const maxChunks = Math.max(
              2,
              Math.ceil(((context?.sampleRate ?? 48_000) * PRE_ROLL_SECONDS) / 4096)
            );
            while (preRoll.length > maxChunks) preRoll.shift();
          }
        };

        sink = context.createGain();
        sink.gain.value = 0;
        source.connect(processor);
        processor.connect(sink);
        sink.connect(context.destination);

        ensureRecognition();
        vadTimer = window.setInterval(vadTick, 50);
        console.info('[VoiceInput] microphone ready', {
          sampleRate: context.sampleRate,
          state: context.state,
        });
        setStatus(armedRef.current ? 'armed' : 'idle');
        if (armedRef.current) startRecognition();
      } catch (error) {
        console.warn('[VoiceInput] microphone capture failed', error);
        setStatus(
          'error',
          error instanceof Error ? error.message : 'Microphone permission was denied.'
        );
      }
    };
    void boot();

    return () => {
      cancelled = true;
      abortSegmentRef.current = null;
      finalizeRef.current = null;
      startRecognitionRef.current = null;
      stopRecognitionRef.current = null;
      if (vadTimer !== null) clearInterval(vadTimer);
      stopRecognition();
      if (processor) {
        processor.onaudioprocess = null;
        try {
          processor.disconnect();
        } catch {
          // Already disconnected.
        }
      }
      if (sink) {
        try {
          sink.disconnect();
        } catch {
          // Already disconnected.
        }
      }
      window.removeEventListener('pointerdown', resumeOnGesture);
      window.removeEventListener('keydown', resumeOnGesture);
      if (context) {
        void context.close().catch(() => {});
        if (audioContextRef.current === context) {
          audioContextRef.current = null;
        }
      }
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
      }
    };
  }, [enabled]);

  return null;
  }
);
