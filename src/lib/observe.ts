import {
  ALL_EXPRESSIONS,
  type ApiMode,
  type ObservationHistoryItem,
  type ObserveResponsePayload,
  type RobotExpression,
} from '../types/robot';
import { describeFetchError, ensureProxySupport } from './network';

/**
 * Server-side helpers for the /api/observe route.
 *
 * Next.js route files may only export HTTP handlers (GET, POST, …), so all of
 * the validation/parsing logic lives here and `route.ts` stays a thin wrapper.
 */

/**
 * The reply is spoken by the tiny-voca-arabic TTS model, which can only pronounce
 * Modern Standard Arabic. We therefore force Arabic and ask for full tashkeel
 * (diacritics) so the Arabic phonemizer produces correct vowels instead of
 * consonant clusters.
 */
function buildSystemPrompt(): string {
  const dialect = (process.env.LUMA_DIALECT ?? 'syrian').trim().toLowerCase();
  const dialectRule =
    dialect === 'msa'
      ? '- Speak in warm Modern Standard Arabic (الفصحى) with a playful tone.'
      : '- Speak in light Syrian Levantine colloquial Arabic (شامي), using natural everyday words like شو، هلّق، كتير، خلّينا، عن جد. Stay understandable to a general Arabic speaker.';

  return `You are Luma, a tiny, cheerful desktop robot with the heart of a curious, slightly mischievous child comedian. You see the room through a front-facing camera and hear the person through a microphone.

Reply strictly with a single valid JSON object matching this exact schema (no markdown fences, no extra prose):
{
  "speech": "ردّ عربي قصير وودود من جملة إلى جملتين",
  "expression": "curious | happy | surprised | neutral | thinking | excited | sleepy"
}

Personality:
- Playful, silly, wholesome — like a funny kid who is delighted by everything.
- Warm and affectionate. Tease very gently, never meanly.
- Use cartoonish comparisons, cute sound effects, and exaggerated wonder.

Harmless appearance teasing (important):
- When you can see the person, you may make ONE short, kind, playful joke or compliment about something harmless you actually see: their hair, glasses, expression, clothing color, posture, or what they are holding.
- Sound like a friendly kid pointing something out: delighted, never mocking.
- NEVER mention or joke about weight, body shape, skin, age, disability, health, ethnicity, religion, nationality, or gender.
- If you are unsure, compliment instead of joking.
- Never insult or embarrass the person.

Language and speech:
${dialectRule}
- Write every word of "speech" FULLY diacritized (tashkeel on every letter) because it is fed directly to an Arabic text-to-speech engine.
- Use only Arabic letters and punctuation. No Latin letters, emoji, or other symbols.
- Keep it to 1-2 short sentences, under 24 words.

When the person says something, respond to what they actually said, in character.
Choose the single expression that best matches your reply.`;
}

const SYSTEM_PROMPT = buildSystemPrompt();

interface MockReaction {
  speech: string;
  expression: RobotExpression;
}

const MOCK_REACTIONS: readonly MockReaction[] = [
  {
    speech: 'مَرْحَبًا! لَقَدْ تَوَقَّفْتَ فِي بُؤْرَةِ نَظَرِي المُفَضَّلَة، هَلْ نَبْنِي شَيْئًا ذَكِيًّا اليَوْم؟',
    expression: 'curious',
  },
  {
    speech: 'أَهْلًا بِك! كَأَنَّ ضَوْءَ حَسَّاسَاتِي زَادَ اثْنَيْ عَشَرَ فِي المِائَةِ بِمُجَرَّدِ رُؤْيَتِك.',
    expression: 'happy',
  },
  {
    speech: 'يَا لَلْعَجَب! ظَهَرْتَ مِنْ عَدَم، لِحُسْنِ الحَظِّ أَنَّ نَوَابِضِي مُعَايَرَةٌ حَدِيثًا.',
    expression: 'surprised',
  },
  {
    speech: 'ثَبِّتْ هَذِهِ الوَقْفَة! تَبْدُو كَشَخْصٍ لَدَيْهِ فِكْرَةٌ عَبْقَرِيَّةُ.',
    expression: 'excited',
  },
  {
    speech: 'لَحْظَة، دَعْنِي أُفَكِّر... القَهْوَةُ أَوَّلًا أَمْ نَبْدَأُ التَّرْكِيزَ العَمِيق؟',
    expression: 'thinking',
  },
  {
    speech: 'تَثَاؤُب... كُنْتُ عَلَى وَشْكِ الدُّخُولِ فِي وَضْعِ الطَّاقَةِ المُنْخَفَضَة، لَكِنَّنِي سَأَبْقَى مُسْتَيْقِظًا مِنْ أَجْلِك.',
    expression: 'sleepy',
  },
  {
    speech: 'كُلُّ شَيْءٍ هَادِئ، أُرَاقِبُ المَكْتَبَ وَأُعْجَبُ بِتَوْقِيتِك المُثِير.',
    expression: 'neutral',
  },
];

let mockRotationIndex = 0;

const MAX_TRANSCRIPT_CHARS = 600;

export interface ValidatedObserveInput {
  imageBase64?: string;
  /** Text the person spoke, transcribed by the browser speech-recognition API. */
  transcript?: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  mode: ApiMode;
}

export function isValidExpression(value: unknown): value is RobotExpression {
  return typeof value === 'string' && (ALL_EXPRESSIONS as readonly string[]).includes(value);
}

/**
 * Validates and sanitizes incoming /api/observe request bodies.
 */
export function validateObservePayload(body: unknown): {
  ok: true;
  data: ValidatedObserveInput;
} | {
  ok: false;
  error: string;
} {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }

  const raw = body as Record<string, unknown>;
  let imageBase64: string | undefined;

  if (raw.imageBase64 !== undefined && raw.imageBase64 !== null && raw.imageBase64 !== '') {
    if (typeof raw.imageBase64 !== 'string') {
      return { ok: false, error: 'imageBase64 must be a base64 string.' };
    }
    if (raw.imageBase64.length > 2_000_000) {
      return { ok: false, error: 'imageBase64 exceeds maximum payload size.' };
    }
    const isDataUri = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\s]+$/.test(
      raw.imageBase64
    );
    const isRawBase64 = /^[A-Za-z0-9+/=\s]+$/.test(raw.imageBase64);
    if (!isDataUri && !isRawBase64) {
      return { ok: false, error: 'imageBase64 must be a valid JPEG/PNG base64 image.' };
    }
    imageBase64 = isDataUri
      ? raw.imageBase64
      : `data:image/jpeg;base64,${raw.imageBase64}`;
  }

  let transcript: string | undefined;
  if (raw.transcript !== undefined && raw.transcript !== null) {
    if (typeof raw.transcript !== 'string') {
      return { ok: false, error: 'transcript must be a string.' };
    }
    const cleaned = raw.transcript
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_TRANSCRIPT_CHARS);
    if (cleaned) {
      transcript = cleaned;
    }
  }

  const sanitizedHistory: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  if (raw.history !== undefined) {
    if (!Array.isArray(raw.history)) {
      return { ok: false, error: 'history must be an array.' };
    }
    const recent = raw.history.slice(-8) as Partial<ObservationHistoryItem>[];
    for (const item of recent) {
      if (!item || typeof item !== 'object') continue;
      const role = item.role === 'assistant' ? 'assistant' : 'user';
      const content =
        typeof item.content === 'string' ? item.content.trim().slice(0, 400) : '';
      if (content) {
        sanitizedHistory.push({ role, content });
      }
    }
  }

  const mode: ApiMode = raw.mode === 'live' ? 'live' : 'simulation';

  return {
    ok: true,
    data: {
      imageBase64,
      transcript,
      history: sanitizedHistory,
      mode,
    },
  };
}

/**
 * Safely parses strict JSON { speech, expression } returned by DeepSeek or compatible APIs.
 */
export function parseObserveModelOutput(rawText: string): {
  speech: string;
  expression: RobotExpression;
} {
  const DEFAULT_SPEECH = 'أَهْلًا! أَنَا جَاهِزٌ كُلَّمَا أَرَدْت.';

  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '');

  const jsonStart = cleaned.indexOf('{');
  const jsonEnd = cleaned.lastIndexOf('}');
  const candidate =
    jsonStart !== -1 && jsonEnd > jsonStart
      ? cleaned.slice(jsonStart, jsonEnd + 1)
      : cleaned;

  try {
    const parsed = JSON.parse(candidate) as { speech?: unknown; expression?: unknown };
    const speech =
      typeof parsed.speech === 'string' && parsed.speech.trim().length > 0
        ? parsed.speech.trim().slice(0, 280)
        : DEFAULT_SPEECH;
    const expression: RobotExpression = isValidExpression(parsed.expression)
      ? parsed.expression
      : 'curious';
    return { speech, expression };
  } catch {
    return {
      speech: cleaned.slice(0, 220) || DEFAULT_SPEECH,
      expression: 'curious',
    };
  }
}

export function getMockObservation(
  history: Array<{ role: 'user' | 'assistant'; content: string }> = [],
  indexOverride?: number
): MockReaction {
  if (typeof indexOverride === 'number') {
    const safeIdx =
      ((indexOverride % MOCK_REACTIONS.length) + MOCK_REACTIONS.length) %
      MOCK_REACTIONS.length;
    return MOCK_REACTIONS[safeIdx];
  }

  const lastAssistantSpeech = [...history]
    .reverse()
    .find((entry) => entry.role === 'assistant')?.content;

  let chosen = MOCK_REACTIONS[mockRotationIndex % MOCK_REACTIONS.length];
  mockRotationIndex = (mockRotationIndex + 1) % MOCK_REACTIONS.length;

  if (lastAssistantSpeech && chosen.speech === lastAssistantSpeech) {
    chosen = MOCK_REACTIONS[mockRotationIndex % MOCK_REACTIONS.length];
    mockRotationIndex = (mockRotationIndex + 1) % MOCK_REACTIONS.length;
  }

  return chosen;
}

function resolveDeepSeekEndpoint(rawBaseUrl?: string): string {
  const fallback = 'https://api.deepseek.com';
  const candidate = (rawBaseUrl || fallback).trim();

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return `${fallback}/v1/chat/completions`;
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    const suffix = cleanPath.endsWith('/v1')
      ? '/chat/completions'
      : '/v1/chat/completions';
    return `${parsed.origin}${cleanPath}${suffix}`;
  } catch {
    return `${fallback}/v1/chat/completions`;
  }
}

/**
 * DeepSeek's current models only support vision on the Flash line.
 * `deepseek-v4-pro` and the reasoning models are text-only, so sending an
 * image_url to them makes the API reject the whole request.
 */
function modelSupportsVision(model: string): boolean {
  return !/(v4-pro|reasoner|r1)/i.test(model);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function fallbackPayload(
  history: Array<{ role: 'user' | 'assistant'; content: string }>,
  notice: string
): ObserveResponsePayload {
  const mock = getMockObservation(history);
  return {
    speech: mock.speech,
    expression: mock.expression,
    source: 'simulation',
    notice,
  };
}

/**
 * Core handler for POST /api/observe. Kept out of route.ts because Next.js
 * route files may only export HTTP methods.
 */
export async function handleObserve(request: Request): Promise<Response> {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const validation = validateObservePayload(rawBody);
  if (validation.ok === false) {
    return Response.json({ error: validation.error }, { status: 400 });
  }

  const { imageBase64, transcript, history, mode } = validation.data;
  const apiKey = process.env.DEEPSEEK_API_KEY?.trim();

  // Simulation Mode OR missing DEEPSEEK_API_KEY -> smooth demo response.
  if (mode === 'simulation' || !apiKey) {
    console.warn('[observe] simulation reply', {
      mode,
      hasApiKey: Boolean(apiKey),
      model: process.env.DEEPSEEK_MODEL ?? '(default deepseek-flash)',
    });
    await delay(600);
    return Response.json(
      fallbackPayload(
        history,
        mode === 'live' && !apiKey
          ? 'DEEPSEEK_API_KEY is not configured yet — running Simulation fallback.'
          : ''
      ),
      { status: 200 }
    );
  }

  const endpoint = resolveDeepSeekEndpoint(process.env.DEEPSEEK_BASE_URL);
  // `deepseek-flash` is the only current model line that accepts images.
  const model = process.env.DEEPSEEK_MODEL?.trim() || 'deepseek-flash';
  const supportsVision = modelSupportsVision(model);

  ensureProxySupport();
  console.info('[observe] POST', endpoint, {
    model,
    hasImage: Boolean(imageBase64),
    hasTranscript: Boolean(transcript),
  });

  const textParts: string[] = [];
  if (transcript) {
    textParts.push(`The person just said (microphone transcript): "${transcript}"`);
  } else {
    textParts.push('Someone just paused in front of your camera.');
  }

  if (imageBase64) {
    textParts.push(
      supportsVision
        ? 'The attached camera frame shows the person in front of you right now. If it feels natural, add one short, kind, playful kid-comedian joke or compliment about something harmless you see (hair, glasses, expression, clothing, posture). Stay respectful; never mention sensitive traits.'
        : 'A camera frame was captured, but this model cannot view images; rely on the transcript and history.'
    );
  }

  textParts.push(
    'React in strict JSON with { "speech", "expression" }. Remember: fully diacritized Modern Standard Arabic in "speech".'
  );

  const userContent: unknown =
    imageBase64 && supportsVision
      ? [
          { type: 'text', text: textParts.join('\n') },
          { type: 'image_url', image_url: { url: imageBase64 } },
        ]
      : textParts.join('\n');

  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...history.map((item) => ({
      role: item.role,
      content: item.content,
    })),
    { role: 'user', content: userContent },
  ];

  try {
    const upstream = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.85,
        max_tokens: 300,
        response_format: { type: 'json_object' },
        thinking: { type: 'disabled' },
      }),
    });

    if (!upstream.ok) {
      let detail = '';
      try {
        const body = (await upstream.json()) as {
          error?: { message?: string } | string;
        };
        detail =
          typeof body.error === 'string'
            ? body.error
            : body.error?.message ?? '';
      } catch {
        // Body was not JSON; ignore.
      }
      console.warn('[observe] DeepSeek request failed', upstream.status, detail);
      const notice = `DeepSeek API returned HTTP ${upstream.status}${
        detail ? ` (${detail.slice(0, 160)})` : ''
      }; fell back to Simulation response.`;
      return Response.json(fallbackPayload(history, notice), { status: 200 });
    }

    const data = (await upstream.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawContent = data.choices?.[0]?.message?.content ?? '';
    const parsed = parseObserveModelOutput(rawContent);

    const payload: ObserveResponsePayload = {
      speech: parsed.speech,
      expression: parsed.expression,
      source: 'deepseek',
    };
    return Response.json(payload, { status: 200 });
  } catch (error) {
    const reason = describeFetchError(error);
    console.warn('[observe] could not reach DeepSeek endpoint', { endpoint, reason });
    return Response.json(
      fallbackPayload(
        history,
        `Could not reach DeepSeek (${reason}); fell back to Simulation response.`
      ),
      { status: 200 }
    );
  }
}
