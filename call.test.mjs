// Whole calls, including the real sample bot, with fake Sarvam replies: no key, no credits.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, beforeEach } from 'node:test';
import { RATE, seconds, silence, toWav } from './audio.mjs';
import { receipt, runCall } from './call.mjs';
import { callers } from './callers.mjs';
import { start } from './sample-bot.mjs';

const wav = toWav(silence(1)), realFetch = globalThis.fetch;
const server = await start(), bot = `http://localhost:${server.address().port}`;
after(() => { server.close(); server.closeAllConnections(); });
beforeEach(async () => process.chdir(await mkdtemp(join(tmpdir(), 'wn-'))));

// callerLines: what the caller says. botLines: strings, or objects for tool calls.
function fakeSarvam({ callerLines, botLines, answers = {} }) {
  const sent = [];
  globalThis.fetch = async (url, init) => {
    if (!String(url).startsWith('https://api.sarvam.ai')) return realFetch(url, init);
    if (url.endsWith('/speech-to-text')) return Response.json({ transcript: 'heard' });
    if (url.endsWith('/text-to-speech')) return Response.json({ audios: [wav.toString('base64')] });
    const body = JSON.parse(init.body);
    if (url.endsWith('/systemone')) return Response.json({ answers: Object.fromEntries(Object.keys(body.questions).map(q => [q, { noul: answers[q] ?? (q === 'caller_ok' ? 0.95 : 0.05) }])) });
    sent.push(body);
    const next = (body.messages[0].content.startsWith('You are a real person') ? callerLines : botLines).shift();
    return Response.json({ choices: [{ message: typeof next === 'string' ? { content: next }
      : { content: null, tool_calls: Object.entries(next).map(([name, args], i) => ({ id: `t${i}`, type: 'function', function: { name, arguments: JSON.stringify(args) } })) } }] });
  };
  return sent;
}

test('bot saves the wrong amount: the receipt shows it and the recording matches the timestamps', async () => {
  const sent = fakeSarvam({ callerLines: ['ठीक है [END]'], botLines: [{ promise: { amount: 3500 } }, 'हो गया'] });
  const r = await runCall('shopkeeper', bot, () => {});
  assert.deepEqual([r.result, r.failure.check, r.failure.saved, r.failure.expected], ['FAILED', 'wrong_amount', 3500, 3750]);
  assert.match(receipt(r), /Bot saved +3500\n +Should be +3750/);
  assert.equal(r.turns[1].text, callers.shopkeeper.opening);
  assert.equal(sent.find(b => b.tools).model, 'sarvam-105b');
  const tape = (await readFile(`calls/${r.id}.wav`)).subarray(44);
  assert.ok(Math.abs(seconds(tape) - (r.turns.at(-1).start + 1.25)) < 2 / RATE + 0.05);
});

test('bot saves the right amount: passes', async () => {
  fakeSarvam({ callerLines: ['ठीक है [END]'], botLines: [{ promise: { amount: 3750 } }, 'हो गया'] });
  assert.equal((await runCall('shopkeeper', bot, () => {})).result, 'PASSED');
});

test('a bot that dies mid-call still leaves the recording and the error', async () => {
  fakeSarvam({ callerLines: [], botLines: [] });
  await assert.rejects(runCall('tarun', bot, () => {}), /Bot answered 500/);
  const files = await readdir('calls');
  assert.equal(files.length, 2);
  const saved = JSON.parse(await readFile(`calls/${files.find(f => f.endsWith('.json'))}`, 'utf8'));
  assert.equal(saved.turns.length, 2);
  assert.match(saved.error, /500/);
});

test('other people\'s bots: MP3 works, and every bad answer gets a clear message', async () => {
  const mp3 = spawnSync('ffmpeg', ['-v', 'error', '-i', 'pipe:0', '-f', 'mp3', 'pipe:1'], { input: wav }).stdout;
  const against = reply => {
    fakeSarvam({ callerLines: ['x [END]'], botLines: [] });
    const sarvam = globalThis.fetch;
    globalThis.fetch = async (url, init) => url === 'http://theirs' ? reply() : sarvam(url, init);
    return runCall('listener', 'http://theirs', () => {});
  };
  const ok = await against(() => new Response(mp3));
  assert.deepEqual([ok.result, ok.saw_saved_data], ['PASSED', false]);
  await assert.rejects(against(() => new Response('')), /no audio/);
  await assert.rejects(against(() => new Response('<html>oops')), /not audio/);
  await assert.rejects(against(() => new Response(wav, { headers: { 'x-saved': '{bad' } })), /x-saved/);
  await assert.rejects(against(() => { throw Object.assign(new Error('t'), { name: 'TimeoutError' }); }), /60 seconds/);
  await assert.rejects(against(() => { throw new TypeError('fetch failed'); }), /Could not reach the bot/);
});
