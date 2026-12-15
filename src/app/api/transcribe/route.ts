import { ASR_MAX_BYTES, transcribeAudio } from '../../../lib/transcribe';

export const runtime = 'nodejs';

/**
 * Proxies a browser audio clip to Groq Whisper (whisper-large-v3-turbo).
 * The API key stays on the server.
 */
export async function POST(request: Request): Promise<Response> {
  try {
    const form = await request.formData();
    const file = form.get('file');

    if (!(file instanceof Blob)) {
      return Response.json({ error: 'A "file" audio blob is required.' }, { status: 400 });
    }
    if (file.size > ASR_MAX_BYTES) {
      return Response.json({ error: 'Audio clip exceeds the 25 MiB limit.' }, { status: 413 });
    }

    const result = await transcribeAudio(file);
    if (!result.text) {
      return Response.json({ error: 'No speech was recognized.' }, { status: 422 });
    }

    return Response.json(result, { status: 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Transcription failed.';
    const status = message.includes('GROQ_API_KEY') ? 503 : 502;
    return Response.json({ error: message }, { status });
  }
}
