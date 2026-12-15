import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GROQ_TRANSCRIPTION_MODEL,
  normalizeGroqBaseUrl,
  transcribeAudio,
} from './transcribe';

test('normalizeGroqBaseUrl accepts a base URL or the full transcriptions endpoint', () => {
  assert.equal(normalizeGroqBaseUrl(), undefined);
  assert.equal(
    normalizeGroqBaseUrl('https://api.groq.com/openai/v1'),
    'https://api.groq.com/openai/v1'
  );
  assert.equal(
    normalizeGroqBaseUrl('https://api.groq.com/openai/v1/'),
    'https://api.groq.com/openai/v1'
  );
  assert.equal(
    normalizeGroqBaseUrl('https://api.groq.com/openai/v1/audio/transcriptions/'),
    'https://api.groq.com/openai/v1'
  );
  assert.equal(GROQ_TRANSCRIPTION_MODEL, 'whisper-large-v3-turbo');
});

test('transcribeAudio requires GROQ_API_KEY', async () => {
  const original = process.env.GROQ_API_KEY;
  delete process.env.GROQ_API_KEY;

  try {
    await assert.rejects(
      () =>
        transcribeAudio(
          new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/wav' })
        ),
      /GROQ_API_KEY/
    );
  } finally {
    if (original !== undefined) {
      process.env.GROQ_API_KEY = original;
    }
  }
});
