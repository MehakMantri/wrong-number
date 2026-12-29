// The five Sarvam calls this project makes.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import type { Answers, Turn } from './types.ts';

let requests = 0;
export const requestsUsed = () => requests;

async function post(path: string, body: unknown, json = true, tries = 5): Promise<any> {
  requests++;
  const res = await fetch(`https://api.sarvam.ai${path}`, {
    method: 'POST',
    headers: { 'api-subscription-key': process.env.SARVAM_API_KEY ?? '', ...(json && { 'Content-Type': 'application/json' }) },
    body: json ? JSON.stringify(body) : body as FormData,
    signal: AbortSignal.timeout(45_000),
  }).catch(e => { if (e.name === 'TimeoutError' || tries <= 3) throw e; return null; }); // a dropped connection gets two more tries
  // Too many requests: wait up to four times. A fault at Sarvam: try twice more, so one blip does not lose a call already paid for.
  if (!res || (res.status === 429 && tries > 1) || (res.status >= 500 && tries > 3)) {
    await new Promise(ok => setTimeout(ok, (6 - tries) * (res?.status === 429 ? 2000 : 500) + Math.random() * 500));
    return post(path, body, json, tries - 1);
  }
  if (!res.ok) throw new Error(`Sarvam ${path} ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

export async function hear(wav: Buffer, language = 'hi-IN'): Promise<string> {
  const form = new FormData();
  form.set('model', 'saaras:v4');
  form.set('mode', 'codemix');
  form.set('language_code', language);
  form.set('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'turn.wav');
  return (await post('/speech-to-text', form, false)).transcript?.trim() ?? '';
}

// The same words in the same voice are paid for once, then read from .cache/.
export async function speak(text: string, speaker: string, language = 'hi-IN', pace = 1): Promise<Buffer> {
  const file = `.cache/${createHash('sha256').update(JSON.stringify([text, speaker, language, pace])).digest('hex')}.wav`;
  const cached = await readFile(file).catch(() => null);
  if (cached) return cached;
  const { audios } = await post('/text-to-speech', {
    text, speaker, pace, language_code: language, model: 'bulbul:v4-flash', speech_sample_rate: 16000,
  });
  const wav = Buffer.from(audios[0], 'base64');
  await mkdir('.cache', { recursive: true });
  await writeFile(file, wav);
  return wav;
}

// English captions, so you can follow a call in a language you don't speak. English lines, silence and lines that already have
// a caption are left alone. It can get spoken numbers wrong (पौने चार हज़ार is 3,750, not 4,250), so the report says to trust the original.
export async function caption(turns: Turn[], language = 'hi-IN') {
  if (language === 'en-IN') return;
  for (const t of turns) if (!t.en && t.text && t.text !== '(silence)') {
    const { translated_text } = await post('/translate', { input: t.text.slice(0, 2000), source_language_code: language, target_language_code: 'en-IN', model: 'sarvam-translate:v1' });
    t.en = translated_text?.trim() || undefined;
  }
}

// Plain chat uses the conversational model. Tool calls use the full model with reasoning off: it counts towards
// max_tokens and can use them all before a word is said. It has to be 'none' here, because null leaves reasoning on.
export interface Message { role?: string; content: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[]; tool_call_id?: string }
export async function chat(messages: Message[], { temperature = 0.6, tools, max_tokens = 200 }: { temperature?: number; tools?: object[]; max_tokens?: number } = {}): Promise<Message> {
  const { choices } = await post('/v2/chat/completions', {
    messages, temperature, max_tokens,
    ...(tools ? { model: 'sarvam-105b', reasoning_effort: 'none', tools, tool_choice: 'auto' } : { model: 'sarvam-105b-conversations' }),
  });
  const { message, finish_reason } = choices[0];
  if (!message.content?.trim() && !message.tool_calls?.length) throw new Error(`Sarvam chat sent no words (finish_reason: ${finish_reason})`);
  return message;
}

// questions: { id: "yes/no question" } -> { id: probability of yes }
export async function decide(state: unknown, questions: Record<string, string>): Promise<Answers> {
  const { answers } = await post('/v2/systemone', {
    model: 'sarvam-prism',
    state,
    questions: Object.fromEntries(Object.entries(questions).map(([id, instructions]) => [id, { type: 'noul', instructions }])),
  });
  return Object.fromEntries(Object.entries(answers as Record<string, { noul: number }>).map(([id, a]) => [id, a.noul]));
}
