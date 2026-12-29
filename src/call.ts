// One phone call: the caller talks to a bot, then the call is judged and saved.
import { mkdir, writeFile } from 'node:fs/promises';
import { callerPrompt } from './habits.ts';
import { mix, RATE, seconds, silence, toPcm, toWav } from './audio.ts';
import { clock, decided, judge } from './judge.ts';
import { caption, chat, hear, speak, type Message } from './sarvam.ts';
import type { Report, Saved, Test, Turn } from './types.ts';

const MAX_TURNS = 5;
// What the TV says behind the caller. It has a time and a number in it on purpose. Voiced once, then reused.
const TV: [string, string] = ['नमस्कार, अब तक की बड़ी ख़बरें। आज रात नौ बजे से बारिश की चेतावनी है। और क्रिकेट में भारत ने दो सौ अस्सी रन बना लिए हैं।', 'aparna_hi_customer'];

// The whole integration: we POST the caller's WAV, your bot answers with audio. An empty body means "the call just connected".
// Optional headers, both URL-encoded: x-saved (JSON of everything saved so far on this call) and x-heard (what the bot heard).
// x-played-ms: how much of your last reply the caller heard before cutting in. x-fail-saves: please act as if every save on this call fails.
// { callback: null }, { contact: {} } and { orders: [] } are empty places waiting to be filled, not something saved.
function filled(sent: unknown): Saved {
  if (typeof sent !== 'object' || !sent || Array.isArray(sent)) throw new Error('x-saved must be a JSON object, such as {"booking":{"day":"Thursday"}}');
  const kept = Object.entries(sent).filter(([, v]) => v != null && v !== '' && v !== false && !(typeof v === 'object' && Object.values(v).every(x => x == null || x === '')));
  const loose = kept.find(([, v]) => typeof v !== 'object' || Array.isArray(v));
  if (loose) throw new Error(`x-saved has "${loose[0]}" on its own. Put details under what they belong to, such as {"booking":{"day":"Thursday"}}`);
  return Object.fromEntries(kept);
}

// ECONNREFUSED, ENOTFOUND and so on. Node wraps them in a list when it tried more than one address.
const why = (c?: { code?: string; errors?: { code?: string }[] }) => c?.code ?? c?.errors?.map(x => x.code).join(', ') ?? '';

async function askBot(url: string, id: string, wav: Buffer, language: string, extra: Record<string, string>) {
  const began = performance.now();
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'audio/wav', 'x-call-id': id, 'x-language': language, ...extra }, body: new Uint8Array(wav), signal: AbortSignal.timeout(60_000) })
    .catch(e => { throw new Error(e.name === 'TimeoutError' ? 'Bot took more than 60 seconds to answer' : `Could not reach the bot at ${url}${why(e.cause) && ` (${why(e.cause)})`}`, { cause: e }); });
  if (!res.ok) throw new Error(`Bot answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const audio = Buffer.from(await res.arrayBuffer()), wait = (performance.now() - began) / 1000;
  let saved: Saved | undefined, sent: unknown, heard: string | undefined, pcm: Buffer;
  try {
    heard = decodeURIComponent(res.headers.get('x-heard') ?? '') || undefined;
    const header = res.headers.get('x-saved'); if (header) sent = JSON.parse(decodeURIComponent(header));
  } catch { throw new Error('Bot sent an x-saved or x-heard header that is not URL-encoded'); }
  if (sent !== undefined) saved = filled(sent);
  if (!audio.length) throw new Error('Bot answered with no audio');
  try { pcm = toPcm(audio); } catch (e) { throw new Error((e as { code?: string }).code === 'ENOENT' ? 'This bot\'s audio needs ffmpeg on your computer. Install it, or answer with 16 kHz mono 16-bit WAV' : 'Bot answered with something that is not audio', { cause: e }); }
  return { saved, heard, pcm, wait };
}

// full: keep talking after the result is clear, to hear how the bot recovers. Costs more.
export async function runCall(test: Test, url: string, { log = console.log, full = false, english = false }: { log?: (s: string) => void; full?: boolean; english?: boolean } = {}): Promise<Report> {
  const id = `${test.id}-${Date.now()}`;
  const scripted = [test.then ?? []].flat(), turns: Turn[] = [], tape: Buffer[] = [], history: Message[] = [{ role: 'system', content: callerPrompt(test) }];
  let now = 0, wav: Buffer = Buffer.alloc(0), played: string | undefined;
  const record = (who: Turn['who'], text: string, pcm: Buffer, extra?: Partial<Turn>) => {
    turns.push({ who, start: now, text, ...extra }); tape.push(pcm, silence(0.25));
    log(`${clock(now)}  ${who === 'agent' ? 'Bot   ' : 'Caller'}  ${text}`);
    now += seconds(pcm) + 0.25;
  };
  // Everything the caller's side sends, silence included, goes through here.
  const onPhone = async (pcm: Buffer) => toPcm(toWav(test.line === 'tv' ? mix(pcm, toPcm(await speak(...TV))) : pcm), test.line);
  let outcome: Partial<Report> = {}, error: Error | undefined;
  // A call costs API credits, so whatever happened before a crash is still saved.
  try {
    for (let i = 0, over = false; ; i++) {
      const { pcm: reply, ...extra } = await askBot(url, id, wav, test.language, { ...(test.save_fails && { 'x-fail-saves': '1' }), ...(played && { 'x-played-ms': played }) });
      const cut = i === 1 && test.cuts_in && seconds(reply) > test.cuts_in ? test.cuts_in : 0, pcm = cut ? reply.subarray(0, Math.round(cut * RATE) * 2) : reply;
      played = cut ? String(cut * 1000) : undefined;
      // What the caller hears while waiting. The real wait is kept in the report; the tape caps it.
      const gap = silence(Math.min(extra.wait, 1.5)); tape.push(gap); now += seconds(gap);
      const said = await hear(toWav(pcm), test.language);
      record('agent', said, pcm, extra);
      if (extra.saved && Object.keys(extra.saved).length) log(`              saved ${JSON.stringify(extra.saved)}`);
      if (over || i === MAX_TURNS || (!full && (i > scripted.length || !scripted.length) && decided(test, extra.saved))) break;
      history.push({ role: 'user', content: said || '(silence)' });
      // Real silence on the line, twice. It is never written or spoken by Sarvam, so it costs nothing extra.
      if (test.silent && i) { const quiet = await onPhone(silence(4)); record('caller', '(silence)', quiet); wav = toWav(quiet); over = i === 2; continue; }
      if (test.hold && i === 1) { const quiet = await onPhone(silence(4)); record('caller', '(silence)', quiet); history.push({ role: 'assistant', content: '(silence)' }); wav = toWav(quiet); continue; }
      const line = !i ? test.opening : scripted[i - 1] ?? ((await chat(history, { temperature: 0.8 })).content ?? '').trim();
      const spoken = line.replace('[END]', '').trim(), family = test.family && !i;
      const text = family ? spoken.split('|').map((p, k) => (k % 2 ? `(someone else: ${p.trim()})` : p.trim())).join(' ') : spoken;
      history.push({ role: 'assistant', content: family ? text : line });
      over = line.includes('[END]') && !text.includes('?');
      if (!text) break;
      const parts = (family ? spoken.split('|') : test.pause && !i ? spoken.split('...') : [spoken]).map(p => p.trim()).filter(Boolean), said_by_caller: Buffer[] = [];
      for (const [k, p] of parts.entries()) said_by_caller.push(...(said_by_caller.length ? [silence(family ? 0.1 : 2)] : []), toPcm(await speak(p, family && k % 2 ? test.other : test.speaker, test.language, test.pace)));
      const voice = await onPhone(Buffer.concat(said_by_caller));
      record('caller', text, voice, !i && test.en ? { en: test.en } : {});
      wav = toWav(voice);
    }
    outcome = await judge(test, turns);
  } catch (e) { error = e as Error; }
  // The verdict is already in, so a failed translation is a note, never a lost call.
  if (english) await caption(turns, test.language).catch(e => log(`No English captions: ${e.message}`));
  const report: Report = { id, test: test.id, about: test.about, goal: test.goal, line: test.line, language: test.language, turns, ...outcome, ...(error && { error: error.message }) };
  await mkdir('calls', { recursive: true });
  await writeFile(`calls/${id}.wav`, toWav(Buffer.concat(tape)));
  await writeFile(`calls/${id}.json`, JSON.stringify(report, null, 2));
  if (error) throw Object.assign(error, { report }); // the report still gets the recording
  return report;
}
