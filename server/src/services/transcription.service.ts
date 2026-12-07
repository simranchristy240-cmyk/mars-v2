import fs from 'fs';
import OpenAI from 'openai';
import { ENV } from '../config/env';

let client: OpenAI | null = null;

/** Speech-to-text for a stored voice note. Returns null when not configured or when the call fails. */
export const transcribeAudio = async (filePath: string): Promise<string | null> => {
  if (!ENV.OPENAI_API_KEY) return null;
  try {
    client = client || new OpenAI({ apiKey: ENV.OPENAI_API_KEY, timeout: 60_000, maxRetries: 1 });
    const result = await client.audio.transcriptions.create({
      file: fs.createReadStream(filePath),
      model: ENV.OPENAI_TRANSCRIBE_MODEL,
    });
    return (result.text || '').trim() || null;
  } catch (err: any) {
    console.warn('[Transcription] Failed:', err?.message || err);
    return null;
  }
};
