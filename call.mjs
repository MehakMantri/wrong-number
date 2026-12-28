// One phone call: the caller talks to a bot, then the call is judged and saved.
import { mkdir, writeFile } from 'node:fs/promises';
import { callerPrompt } from './habits.mjs';
import { seconds, silence, toPcm, toWav } from './audio.mjs';
import { clock, decided, judge } from './judge.mjs';
import { caption, chat, hear, speak } from './sarvam.mjs';

const MAX_TURNS = 5;

// The whole integration: we POST the caller's WAV, your bot answers with audio. An empty body means "the call just connected".
// Optional headers, both URL-encoded: x-saved (JSON of everything saved so far on this call) and x-heard (what the bot heard).
async function askBot(url, id, wav, language) {
  const began = performance.now();
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'audio/wav', 'x-call-id': id, 'x-language': language }, body: wav, signal: AbortSignal.timeout(60_000) })
    .catch(e => { throw new Error(e.name === 'TimeoutError' ? 'Bot took more than 60 seconds to answer' : `Could not reach the bot at ${url}`, { cause: e }); });
  if (!res.ok) throw new Error(`Bot answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const audio = Buffer.from(await res.arrayBuffer()), wait = (performance.now() - began) / 1000;
  let saved, heard, pcm;
  try {
    heard = decodeURIComponent(res.headers.get('x-heard') ?? '') || undefined;
    if (res.headers.get('x-saved')) saved = JSON.parse(decodeURIComponent(res.headers.get('x-saved')));
  } catch { throw new Error('Bot sent an x-saved or x-heard header that is not URL-encoded'); }
  if (saved !== undefined && (typeof saved !== 'object' || !saved || Array.isArray(saved))) throw new Error('x-saved must be a JSON object, such as {"booking":{"day":"Thursday"}}');
  if (!audio.length) throw new Error('Bot answered with no audio');
  try { pcm = toPcm(audio); } catch (e) { throw new Error('Bot answered with something that is not audio', { cause: e }); }
  return { saved, heard, pcm, wait };
}

// full: keep talking after the result is clear, to hear how the bot recovers. Costs more.
export async function runCall(test, url, { log = console.log, full = false, english = false } = {}) {
  const id = `${test.id}-${Date.now()}`;
  const turns = [], tape = [], history = [{ role: 'system', content: callerPrompt(test) }];
  let now = 0, wav = Buffer.alloc(0);
  const record = (who, text, pcm, extra) => {
    turns.push({ who, start: now, text, ...extra }); tape.push(pcm, silence(0.25));
    log(`${clock(now)}  ${who === 'agent' ? 'Bot   ' : 'Caller'}  ${text}`);
    now += seconds(pcm) + 0.25;
  };
  let outcome = {}, error;
  // A call costs API credits, so whatever happened before a crash is still saved.
  try {
    for (let i = 0, over = false; ; i++) {
      const { pcm, ...extra } = await askBot(url, id, wav, test.language);
      // What the caller hears while waiting. The real wait is kept in the report; the tape caps it.
      const gap = silence(Math.min(extra.wait, 1.5)); tape.push(gap); now += seconds(gap);
      const said = await hear(toWav(pcm), test.language);
      record('agent', said, pcm, extra);
      if (extra.saved && Object.keys(extra.saved).length) log(`              saved ${JSON.stringify(extra.saved)}`);
      if (over || i === MAX_TURNS || (!full && decided(test, extra.saved))) break;
      history.push({ role: 'user', content: said || '(silence)' });
      // Real silence on the line, twice. It is never written or spoken by Sarvam, so it costs nothing extra.
      if (test.silent && i) { const quiet = silence(4); record('caller', '(silence)', quiet); wav = toWav(quiet); over = i === 2; continue; }
      const line = i ? (await chat(history, { temperature: 0.8 })).content.trim() : test.opening;
      history.push({ role: 'assistant', content: line });
      const text = line.replace('[END]', '').trim();
      over = line.includes('[END]') && !text.includes('?');
      if (!text) break;
      const voice = toPcm(await speak(text, test.speaker, test.language, test.pace), test.line);
      record('caller', text, voice, !i && test.en ? { en: test.en } : {});
      wav = toWav(voice);
    }
    outcome = await judge(test, turns);
  } catch (e) { error = e; }
  // The verdict is already in, so a failed translation is a note, never a lost call.
  if (english) await caption(turns, test.language).catch(e => log(`No English captions: ${e.message}`));
  const report = { id, test: test.id, about: test.about, goal: test.goal, line: test.line, language: test.language, turns, ...outcome, ...(error && { error: error.message }) };
  await mkdir('calls', { recursive: true });
  await writeFile(`calls/${id}.wav`, toWav(Buffer.concat(tape)));
  await writeFile(`calls/${id}.json`, JSON.stringify(report, null, 2));
  if (error) throw error;
  return report;
}
