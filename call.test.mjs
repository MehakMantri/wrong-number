// Whole runs, including the real sample bot, with fake Sarvam replies: no key, no credits.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, beforeEach } from 'node:test';
import { RATE, seconds, silence, toWav } from './audio.mjs';
import { runCall } from './call.mjs';
import { check, choose } from './check.mjs';
import { plan, readBot } from './habits.mjs';
import { asText } from './report.mjs';
import { start } from './sample-bot.mjs';
import { writeTests } from './write.mjs';

const payment = await readBot('examples/payment.json'), clinic = await readBot('examples/clinic.json');
const pay = Object.fromEntries(plan(payment).map(t => [t.id, t]));
const wav = toWav(silence(1)), realFetch = globalThis.fetch, quiet = { log: () => {} };
const server = await start(), bot = `http://localhost:${server.address().port}`;
after(() => { server.close(); server.closeAllConnections(); });
beforeEach(async () => process.chdir(await mkdtemp(join(tmpdir(), 'wn-'))));

// callerLines: what the caller says after the opening. botLines: strings, or objects for tool calls.
function fakeSarvam({ callerLines = [], botLines = [], answers = {}, status = 200 } = {}) {
  const sent = { chat: [], speak: 0, judge: 0 };
  globalThis.fetch = async (url, init) => {
    if (!String(url).startsWith('https://api.sarvam.ai')) return realFetch(url, init);
    if (status !== 200) return new Response('no', { status });
    if (url.endsWith('/speech-to-text')) return Response.json({ transcript: 'heard' });
    if (url.endsWith('/text-to-speech')) { sent.speak++; return Response.json({ audios: [wav.toString('base64')] }); }
    const body = JSON.parse(init.body);
    if (url.endsWith('/systemone')) { sent.judge++; return Response.json({ answers: Object.fromEntries(Object.keys(body.questions).map(q => [q, { noul: answers[q] ?? (q === 'caller_ok' ? 0.95 : 0.05) }])) }); }
    sent.chat.push(body);
    const next = (body.messages[0].content.startsWith('You are a real person') ? callerLines : botLines).shift();
    return Response.json({ choices: [{ message: typeof next === 'string' ? { content: next }
      : { content: null, tool_calls: Object.entries(next).map(([name, args], i) => ({ id: `t${i}`, type: 'function', function: { name, arguments: JSON.stringify(args) } })) } }] });
  };
  return sent;
}

test('wrong amount: stops early, skips the judge, and explains itself', async () => {
  const sent = fakeSarvam({ botLines: [{ promise: { amount: 3500 } }, 'हो गया'] });
  const r = await runCall(pay['changes-mind'], bot, quiet);
  assert.deepEqual([r.result, r.turns.length, r.turns[1].text, sent.judge], ['FAILED', 3, pay['changes-mind'].opening, 0]);
  assert.match(asText(r), /Bot saved +3500\n +Should be +3750[\s\S]*Try this +Read the value back/);
  assert.equal(sent.chat[0].model, 'sarvam-105b');
  const tape = (await readFile(`calls/${r.id}.wav`)).subarray(44);
  assert.ok(Math.abs(seconds(tape) - (r.turns.at(-1).start + 1.25)) < 2 / RATE + 0.05);
});

test('--full keeps talking, so you hear the bot recover', async () => {
  const sent = fakeSarvam({ callerLines: ['गलत है [END]'], botLines: [{ promise: { amount: 3500 } }, 'हो गया', { promise: { amount: 3750 } }, 'माफ़ कीजिए'] });
  const r = await runCall(pay['changes-mind'], bot, { ...quiet, full: true });
  assert.deepEqual([r.failure.check, r.failure.fixed_later, r.turns.length, sent.judge], ['saved_the_wrong_thing', true, 5, 1]);
});

test('the same words are paid for once', async () => {
  const run = () => { const s = fakeSarvam({ botLines: [{ promise: { amount: 3750 } }, 'हो गया'] }); return runCall(pay['changes-mind'], bot, quiet).then(r => [r.result, s.speak]); };
  assert.deepEqual(await run(), ['PASSED', 3]);
  assert.deepEqual(await run(), ['PASSED', 0]);
});

test('a whole run writes a report, and --failed picks only what did not pass', async () => {
  fakeSarvam({ botLines: [{ promise: { amount: 3750 } }, 'ok', { contact: { phone: '555' } }, 'ok'] });
  const results = await check(payment, bot, { ...quiet, only: 'changes-mind,bad-line' });
  assert.deepEqual(results.map(r => r.result), ['PASSED', 'FAILED']);
  assert.match(await readFile('calls/report.html', 'utf8'), /1 of 2 tests passed/);
  assert.deepEqual((await choose(plan(payment), { failed: true })).map(t => t.id), ['bad-line']);
  await assert.rejects(choose(plan(payment), { only: 'nope' }), /no test called nope/);
});

test('a bad API key stops the run after one call', async () => {
  fakeSarvam({ status: 403 });
  const theirs = globalThis.fetch;
  globalThis.fetch = (url, init) => url === 'http://theirs' ? Promise.resolve(new Response(wav)) : theirs(url, init);
  const results = await check(payment, 'http://theirs', quiet);
  assert.equal(results.length, 1);
  assert.match(results[0].error, /403/);
});

test('a bot that dies mid-call still leaves the recording and the error', async () => {
  fakeSarvam();
  await assert.rejects(runCall(pay['bad-line'], bot, quiet), /Bot answered 500/);
  const files = await readdir('calls');
  assert.equal(files.length, 2);
  const saved = JSON.parse(await readFile(`calls/${files.find(f => f.endsWith('.json'))}`, 'utf8'));
  assert.equal(saved.turns.length, 2);
  assert.match(saved.error, /500/);
});

test('other people\'s bots: MP3 works, and every bad answer gets a clear message', async () => {
  const mp3 = spawnSync('ffmpeg', ['-v', 'error', '-i', 'pipe:0', '-f', 'mp3', 'pipe:1'], { input: wav }).stdout;
  const against = reply => {
    fakeSarvam({ callerLines: ['x [END]'] });
    const sarvam = globalThis.fetch;
    globalThis.fetch = async (url, init) => url === 'http://theirs' ? reply() : sarvam(url, init);
    return runCall(pay.listening, 'http://theirs', quiet);
  };
  const ok = await against(() => new Response(mp3));
  assert.deepEqual([ok.result, ok.saw_saved_data], ['PASSED', false]);
  await assert.rejects(against(() => new Response('')), /no audio/);
  await assert.rejects(against(() => new Response('<html>oops')), /not audio/);
  for (const bad of ['{bad', '3', '[]']) await assert.rejects(against(() => new Response(wav, { headers: { 'x-saved': bad } })), /x-saved/);
  await assert.rejects(against(() => { throw Object.assign(new Error('t'), { name: 'TimeoutError' }); }), /60 seconds/);
  await assert.rejects(against(() => { throw new TypeError('fetch failed'); }), /Could not reach the bot/);
});

test('writing tests: one request, keeps yours, and refuses a save your bot does not have', async () => {
  const mine = structuredClone(clinic), before = structuredClone(mine.tests);
  const reply = extra => JSON.stringify(Object.fromEntries(['bad-line', 'listening', 'not-now'].map(id => [id, { goal: 'You want x', opening: 'नमस्ते', ...(id === 'bad-line' && { expect: extra }) }])));
  const sent = fakeSarvam({ botLines: ['Here: ' + reply({ contact: { phone: '5550001111' } })] });
  assert.deepEqual(await writeTests(mine), ['bad-line', 'listening', 'not-now']);
  assert.equal(sent.chat.length, 1);
  assert.equal(plan(mine).length, 6);
  for (const id in before) assert.deepEqual(mine.tests[id], before[id]);
  const other = structuredClone(clinic);
  fakeSarvam({ botLines: [reply({ rocket: { to: 'moon' } })] });
  await assert.rejects(writeTests(other), /your bot can't/);
  assert.deepEqual(other, clinic);
});

test('the live button: off by default, capped, and streams a whole call', async () => {
  const { GET, POST } = await import('./api/call.js'), store = {};
  const ask = (body, ip = 'a') => POST(new Request('http://x/api/call', { method: 'POST', headers: { 'x-real-ip': ip }, body: JSON.stringify(body) }));
  const play = (botLines, storeUp = true) => {
    const sent = fakeSarvam({ botLines }), sarvam = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      if (!String(url).startsWith('http://store')) return sarvam(url, init);
      if (!storeUp) throw new TypeError('down');
      return Response.json(JSON.parse(init.body).map(([cmd, key]) => ({ result: cmd === 'INCR' ? (store[key] = (store[key] ?? 0) + 1) : cmd === 'GET' ? store[key] ?? null : 1 })));
    };
    return sent;
  };
  const events = async res => (await res.text()).trim().split('\n').map(l => JSON.parse(l));
  const wrong = () => [{ promise: { amount: 3500 } }, 'हो गया'], id = { test: 'changes-mind' };
  try {
    play([]);
    assert.equal((await ask(id)).status, 503);
    Object.assign(process.env, { LIVE_CALLS_PER_DAY: '3', SARVAM_API_KEY: 'fake', KV_REST_API_URL: 'http://store', KV_REST_API_TOKEN: 'fake' });
    assert.equal((await ask({ test: 'nope' })).status, 400);
    const down = play([], false);
    assert.deepEqual([(await ask(id)).status, (await (await GET()).json()).left, down.speak], [503, 0, 0]);
    play(wrong());
    const got = await events(await ask(id));
    assert.deepEqual(got.map(e => e.who ?? e.result), ['agent', 'caller', 'agent', 'FAILED']);
    assert.equal(Buffer.from(got[0].audio, 'base64').toString('latin1', 0, 4), 'RIFF');
    assert.equal((await (await GET()).json()).left, 2);
    const careful = play([{ promise: { amount: 3750 } }, 'ok']);
    assert.equal((await events(await ask({ ...id, careful: true }))).at(-1).result, 'PASSED');
    assert.match(careful.chat[0].messages[0].content, /Rules that matter/);
    assert.equal((await ask(id)).status, 429); // third call, same visitor
    play(wrong()); await events(await ask(id, 'b'));
    const full = play([]);
    assert.deepEqual([(await ask(id, 'c')).status, full.speak + full.chat.length], [429, 0]);
    store[Object.keys(store).find(k => k.startsWith('calls:'))] = 0;
    fakeSarvam({ status: 500 }); const broken = globalThis.fetch; play([]); const withStore = globalThis.fetch;
    globalThis.fetch = (u, i) => String(u).startsWith('http://store') ? withStore(u, i) : broken(u, i);
    const [last] = (await events(await ask(id, 'd'))).slice(-1);
    assert.match(last.error, /line dropped/);
    assert.doesNotMatch(JSON.stringify(last), /Sarvam/);
  } finally { for (const k of ['LIVE_CALLS_PER_DAY', 'SARVAM_API_KEY', 'KV_REST_API_URL', 'KV_REST_API_TOKEN']) delete process.env[k]; }
});
