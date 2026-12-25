// Usage: npm run call -- [sharma|kitchen|signal] [bot url]
import { mkdir, writeFile } from 'node:fs/promises';
import { callers, callerPrompt } from './callers.mjs';
import { seconds, silence, toPcm, toWav } from './audio.mjs';
import { clock, judge } from './judge.mjs';
import { hear, speak, think } from './sarvam.mjs';

const MAX_TURNS = 6;

// The whole integration: we POST the caller's WAV, your bot answers with audio. An empty body means "the call just connected".
async function askBot(url, id, wav) {
  const began = performance.now();
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'audio/wav', 'x-call-id': id }, body: wav, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`Bot answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return { pcm: toPcm(Buffer.from(await res.arrayBuffer())), wait: (performance.now() - began) / 1000 };
}

export async function runCall(key, url, log = console.log) {
  const caller = callers[key];
  const id = `${key}-${Date.now()}`;
  const turns = [], tape = [], history = [{ role: 'system', content: callerPrompt(caller) }];
  let now = 0, wav = Buffer.alloc(0);
  const record = (who, text, pcm, extra) => {
    const turn = { who, start: now, text, ...extra };
    turns.push(turn); tape.push(pcm, silence(0.25)); now += seconds(pcm) + 0.25;
    log(`${clock(turn.start)}  ${who === 'agent' ? 'Agent ' : caller.name}: ${text}`);
  };
  let verdict = {}, error;
  // A call costs API credits, so whatever happened before a crash is still saved.
  try {
    for (let i = 0; i < MAX_TURNS; i++) {
      const { pcm, wait } = await askBot(url, id, wav);
      // What the caller hears while waiting. The real wait is kept in the report; the tape caps it.
      const gap = silence(Math.min(wait, 1.5)); tape.push(gap); now += seconds(gap);
      const heard = await hear(toWav(pcm));
      record('agent', heard, pcm, { wait });
      history.push({ role: 'user', content: heard || '(silence)' });
      const line = await think(history, 0.8);
      history.push({ role: 'assistant', content: line });
      const said = line.replace('[END]', '').trim();
      if (said) {
        const voice = toPcm(await speak(said, caller.speaker, 'hi-IN', caller.pace), caller.line);
        record('caller', said, voice);
        wav = toWav(voice);
      }
      if (!said || (line.includes('[END]') && !said.includes('?'))) break;
    }
    verdict = await judge(caller.goal, turns);
  } catch (e) { error = e; }
  const report = { id, caller: caller.name, goal: caller.goal, line: caller.line, turns, ...verdict, ...(error && { error: error.message }) };
  await mkdir('calls', { recursive: true });
  await writeFile(`calls/${id}.wav`, toWav(Buffer.concat(tape)));
  await writeFile(`calls/${id}.json`, JSON.stringify(report, null, 2));
  if (error) throw error;
  return report;
}

if (process.argv[1]?.endsWith('call.mjs')) {
  const [key = 'sharma', url] = process.argv.slice(2);
  if (!callers[key] || !process.env.SARVAM_API_KEY) {
    console.error(`Usage: npm run call -- <${Object.keys(callers).join('|')}> [bot url]   (needs SARVAM_API_KEY in .env)`);
    process.exit(1);
  }
  const server = url ? null : await (await import('./sample-bot.mjs')).start();
  const report = await runCall(key, url ?? `http://localhost:${server.address().port}`);
  const f = report.failure;
  console.log(f ? `\nFAILED at ${clock(f.at)}: ${f.check} (${Math.round(f.confidence * 100)}% sure)` : '\nSURVIVED');
  console.log(`Recording: calls/${report.id}.wav`);
  server?.close(); server?.closeAllConnections();
}
