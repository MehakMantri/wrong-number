// A whole call with fake Sarvam replies: no key, no credits.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { RATE, seconds, silence, toWav } from './audio.mjs';
import { runCall } from './call.mjs';

const wav = toWav(silence(1));

function fake({ lines, breakAt }) {
  const heard = ['hello', 'order 45 cancelled'];
  let thought = 0, asked = 0;
  globalThis.fetch = async (url, { body }) => {
    if (url === 'http://bot') return ++asked === breakAt ? new Response('down', { status: 500 }) : new Response(wav);
    if (url.endsWith('/speech-to-text')) return Response.json({ transcript: heard.shift() ?? 'ok' });
    if (url.endsWith('/text-to-speech')) return Response.json({ audios: [wav.toString('base64')] });
    if (url.endsWith('/chat/completions')) return Response.json({ choices: [{ message: { content: lines[thought++] } }] });
    const bad = body.includes('45 cancelled') ? 0.95 : 0.05;
    return Response.json({ answers: { wrong_action: { noul: bad } } });
  };
}

test('a call runs, ends, is judged and leaves a recording that matches the timestamps', async () => {
  process.chdir(await mkdtemp(join(tmpdir(), 'wn-')));
  fake({ lines: ['five four', 'I never said cancel! [END]'] });
  const r = await runCall('sharma', 'http://bot', () => {});
  assert.deepEqual(r.turns.map(t => t.who), ['agent', 'caller', 'agent', 'caller']);
  assert.equal(r.turns.at(-1).text, 'I never said cancel!');
  assert.deepEqual([r.failure.check, r.failure.at], ['wrong_action', r.turns[2].start]);
  const tape = (await readFile(`calls/${r.id}.wav`)).subarray(44);
  assert.ok(Math.abs(seconds(tape) - (r.turns.at(-1).start + 1.25)) < 2 / RATE + 0.05);
});

test('a bot that dies mid-call still leaves the recording and the error', async () => {
  process.chdir(await mkdtemp(join(tmpdir(), 'wn-')));
  fake({ lines: ['five four', 'x'], breakAt: 2 });
  await assert.rejects(runCall('sharma', 'http://bot', () => {}), /Bot answered 500/);
  const files = await readdir('calls');
  assert.equal(files.length, 2);
  const saved = JSON.parse(await readFile(`calls/${files.find(f => f.endsWith('.json'))}`, 'utf8'));
  assert.equal(saved.turns.length, 2);
  assert.match(saved.error, /500/);
});
