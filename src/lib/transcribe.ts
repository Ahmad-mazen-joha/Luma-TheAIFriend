import Groq, { toFile } from 'groq-sdk';
import { describeFetchError, ensureProxySupport } from './network';

export const ASR_MAX_BYTES = 25 * 1024 * 1024;
export const GROQ_TRANSCRIPTION_MODEL = 'whisper-large-v3-turbo';

export interface TranscriptionResult {
  text: string;
  durationMs: number;
  language?: string;
}

/**
 * Accepts either a base URL (`https://api.groq.com/openai/v1`) or the full
 * transcriptions endpoint; the SDK needs the base URL.
 */
export function normalizeGroqBaseUrl(raw?: string): string | undefined {
  const value = raw?.trim();
  if (!value) return undefined;

  try {
    const url = new URL(value);
    url.pathname = url.pathname.replace(/\/audio\/transcriptions\/?$/, '');
    const path = url.pathname.replace(/\/+$/, '');
    return `${url.origin}${path}`;
  } catch {
    return value
      .replace(/\/+$/, '')
      .replace(/\/audio\/transcriptions$/, '');
  }
}

/**
 * Transcribes a WAV/Opus audio clip with Groq's Whisper Large v3 Turbo.
 * The API key stays on the server.
 */
export async function transcribeAudio(file: Blob): Promise<TranscriptionResult> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GROQ_API_KEY is not configured');
  }
  if (!file || file.size === 0) {
    throw new Error('Audio clip is empty');
  }
  if (file.size > ASR_MAX_BYTES) {
    throw new Error('Audio clip exceeds the 25 MiB limit');
  }

  ensureProxySupport();

  const model = process.env.GROQ_ASR_MODEL?.trim() || GROQ_TRANSCRIPTION_MODEL;
  const baseURL = normalizeGroqBaseUrl(process.env.GROQ_BASE_URL);
  const language = process.env.GROQ_ASR_LANGUAGE?.trim() || undefined;

  const bytes = Buffer.from(await file.arrayBuffer());
  const upload = await toFile(bytes, 'speech.wav', {
    type: file.type || 'audio/wav',
  });

  console.info('[transcribe] Groq Whisper request', {
    model,
    baseURL: baseURL ?? '(default)',
    bytes: file.size,
    language: language ?? '(auto)',
  });

  try {
    const groq = new Groq({
      apiKey,
      ...(baseURL ? { baseURL } : {}),
    });

    const transcription = (await groq.audio.transcriptions.create({
      file: upload,
      model,
      temperature: 0,
      response_format: 'verbose_json',
      ...(language ? { language } : {}),
    })) as unknown as {
      text?: string;
      duration?: number;
      language?: string;
    };

    const text = (transcription.text ?? '').trim();
    const durationSeconds =
      typeof transcription.duration === 'number' ? transcription.duration : 0;

    return {
      text,
      durationMs: Math.round(durationSeconds * 1000),
      language: typeof transcription.language === 'string' ? transcription.language : undefined,
    };
  } catch (error) {
    const reason = describeFetchError(error);
    const status = (error as { status?: number }).status;
    console.warn('[transcribe] Groq request failed', { model, status, reason });
    throw new Error(
      `Groq Whisper transcription failed${status ? ` (HTTP ${status})` : ''}: ${reason}`
    );
  }
}
