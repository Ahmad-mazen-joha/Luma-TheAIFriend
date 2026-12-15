import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getMockObservation,
  parseObserveModelOutput,
  validateObservePayload,
} from '../../../lib/observe';
import { POST } from './route';

test('validateObservePayload rejects malformed image data and accepts valid JPEG data URI', () => {
  const invalid = validateObservePayload({
    imageBase64: 'javascript:alert(1)',
    history: [],
  });
  assert.equal(invalid.ok, false);

  const valid = validateObservePayload({
    imageBase64: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
    history: [{ role: 'assistant', content: 'Hello!', timestamp: Date.now() }],
    mode: 'simulation',
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.data.mode, 'simulation');
    assert.equal(valid.data.history.length, 1);
  }
});

test('validateObservePayload sanitizes a voice transcript', () => {
  const result = validateObservePayload({
    transcript: '  مَرْحَبًا   بِكَ  ',
    history: [],
    mode: 'live',
  });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.data.transcript, 'مَرْحَبًا بِكَ');
  }
});

test('parseObserveModelOutput extracts strict JSON and falls back on unknown expressions', () => {
  const clean = parseObserveModelOutput(
    '```json\n{"speech": "Hey there, bright eyes!", "expression": "excited"}\n```'
  );
  assert.equal(clean.speech, 'Hey there, bright eyes!');
  assert.equal(clean.expression, 'excited');

  const invalidExpr = parseObserveModelOutput(
    '{"speech": "Testing fallback", "expression": "angry_laser"}'
  );
  assert.equal(invalidExpr.expression, 'curious');
});

test('POST /api/observe returns valid simulation response without DEEPSEEK_API_KEY', async () => {
  const originalKey = process.env.DEEPSEEK_API_KEY;
  delete process.env.DEEPSEEK_API_KEY;

  try {
    const req = new Request('http://localhost:3000/api/observe', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        imageBase64: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
        history: [],
        mode: 'simulation',
      }),
    });

    const res = await POST(req);
    assert.equal(res.status, 200);
    const data = (await res.json()) as {
      speech: string;
      expression: string;
      source: string;
    };
    assert.equal(data.source, 'simulation');
    assert.ok(data.speech.length > 5);
    assert.ok(
      ['neutral', 'curious', 'happy', 'surprised', 'thinking', 'excited', 'sleepy'].includes(
        data.expression
      )
    );
  } finally {
    if (originalKey !== undefined) {
      process.env.DEEPSEEK_API_KEY = originalKey;
    }
  }
});

test('getMockObservation cycles without repeating last assistant line', () => {
  const first = getMockObservation([], 0);
  const next = getMockObservation([{ role: 'assistant', content: first.speech }]);
  assert.notEqual(next.speech, first.speech);
});
