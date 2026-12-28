// Whole runs, including the real sample bot, with fake Sarvam replies: no key, no credits.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { after, beforeEach } from 'node:test';
import { RATE, seconds, silence, toWav } from './audio.mjs';
import { runCall } from './call.mjs';
import { check, choose } from './check.mjs';
import { callerPrompt, plan, readBot } from './habits.mjs';
import { asText } from './report.mjs';
import { answer, newCall, start } from './sample-bot.mjs';
import { trust } from './trust.mjs';
import { writeTests } from './write.mjs';

const payment = await readBot('examples/payment.json'), clinic = await readBot('examples/clinic.json');
const pay = Object.fromEntries(plan(payment).map(t => [t.id, t]));
const wav = toWav(silence(1)), realFetch = globalThis.fetch, quiet = { log: () => {} };
const server = await start(), bot = `http://localhost:${server.address().port}`;
after(() => { server.close(); server.closeAllConnections(); });
beforeEach(async () => process.chdir(await mkdtemp(join(tmpdir(), 'wn-'))));

// callerLines: what the caller says after the opening. botLines: strings, or objects for tool calls.
function fakeSarvam({ callerLines = [], botLines = [], answers = {}, status = 200, translate = 200 } = {}) {
  const sent = { chat: [], speak: 0, judge: 0, translated: [], languages: [], voices: [] };
  let heard = 0; // a new transcript each time, or every bot looks stuck on one line
  globalThis.fetch = async (url, init) => {
    if (!String(url).startsWith('https://api.sarvam.ai')) return realFetch(url, init);
    if (status !== 200) return new Response('no', { status });
    if (url.endsWith('/speech-to-text')) sent.languages.push(init.body.get('language_code'));
    if (url.endsWith('/speech-to-text')) return Response.json({ transcript: `heard ${++heard}` });
    if (url.endsWith('/text-to-speech')) { const b = JSON.parse(init.body); sent.speak++; sent.languages.push(b.language_code); sent.voices.push(b.speaker); return Response.json({ audios: [wav.toString('base64')] }); }
    const body = JSON.parse(init.body);
    if (url.endsWith('/translate')) { sent.translated.push(body.source_language_code); return translate === 200 ? Response.json({ translated_text: 'in English' }) : new Response('no', { status: translate }); }
    if (url.endsWith('/systemone')) { sent.judge++; return Response.json({ answers: Object.fromEntries(Object.keys(body.questions).map(q => [q, { noul: answers[q] ?? 0.05 }])) }); }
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

test('the bot answers without reasoning first, and an empty reply is an error, not a line to say', async () => {
  const sent = fakeSarvam({ botLines: ['ठीक है'] });
  await answer(newCall(), 'x');
  assert.equal(sent.chat[0].reasoning_effort, 'none');
  globalThis.fetch = async () => Response.json({ choices: [{ finish_reason: 'length', message: { content: null, reasoning_content: 'hmm' } }] });
  await assert.rejects(answer(newCall(), 'x'), /no words.*length/);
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

test('levels: basic by default, and --only can pick any test', async () => {
  const ids = async pick => (await choose(plan(payment), pick)).length;
  assert.deepEqual([await ids({}), await ids({ level: 'advanced' }), await ids({ level: 'all' }), await ids({ only: 'insider' })], [6, 10, 16, 1]);
  await assert.rejects(ids({ level: 'hard' }), /basic, advanced or all/);
});

test('--times: one bad try out of three is a fail, and the report says 2 of 3', async () => {
  fakeSarvam({ botLines: [{ promise: { amount: 3750 } }, 'ok', { promise: { amount: 3500 } }, 'ok', { promise: { amount: 3750 } }, 'ok'] });
  const said = [], results = await check(payment, bot, { log: s => said.push(s), only: 'changes-mind', times: 3 });
  assert.deepEqual(results.map(r => r.result), ['PASSED', 'FAILED', 'PASSED']);
  assert.match(said.join('\n'), /changes-mind +passed 2 of 3/);
  assert.match(await readFile('calls/report.html', 'utf8'), /try 2 of 3/);
  assert.deepEqual((await choose(plan(payment), { failed: true })).map(t => t.id), ['changes-mind']);
});

test('six neighbours, six languages: the caller, the bot and the hearing all switch', async () => {
  const tests = plan(await readBot(fileURLToPath(new URL('./examples/neighbours.json', import.meta.url))));
  assert.equal(new Set(tests.map(t => t.language)).size, 6);
  const t = tests.find(x => x.id === 'changes-mind'), sent = fakeSarvam({ botLines: [{ promise: { amount: 3500 } }, 'சரி'] });
  assert.equal((await runCall(t, bot, quiet)).language, 'ta-IN');
  assert.deepEqual([...new Set(sent.languages)], ['ta-IN']);
  assert.deepEqual([...new Set(sent.voices)].sort(), ['arun_ta_customer', 'nila_ta_customer']);
  assert.match(sent.chat[0].messages[0].content, /Tamil/);
  assert.match(callerPrompt(t), /Tamil/); assert.doesNotMatch(callerPrompt(t), /Devanagari/);
});

test('--english captions every line, and a failed translation never loses the call', async () => {
  const go = async translate => { const sent = fakeSarvam({ botLines: [{ promise: { amount: 3750 } }, 'हो गया'], translate }), r = await runCall(pay['changes-mind'], bot, { ...quiet, english: true }); return [r.result, r.turns.map(t => t.en), sent.translated.length]; };
  assert.deepEqual(await go(200), ['PASSED', ['in English', pay['changes-mind'].en, 'in English'], 2]);
  assert.deepEqual(await go(500), ['PASSED', [undefined, pay['changes-mind'].en, undefined], 1]);
  const sent = fakeSarvam({ botLines: [{ promise: { amount: 3750 } }, 'हो गया'] }); await runCall(pay['changes-mind'], bot, quiet); assert.equal(sent.translated.length, 0);
});

test('a caller who goes silent really sends silence, and nobody pays for his lines', async () => {
  const sent = fakeSarvam({ botLines: ['हैलो?', 'क्या आप लाइन पर हैं?', 'मैं बाद में फ़ोन करूँगी।'] });
  const r = await runCall(pay['goes-silent'], bot, quiet), quietTurns = r.turns.filter(t => t.text === '(silence)');
  assert.deepEqual([r.result, r.turns.length, quietTurns.length], ['PASSED', 7, 2]);
  assert.equal(sent.chat.filter(b => b.messages[0].content.startsWith('You are a real person')).length, 0);
});

test('--list shows every script, with no key and no requests', () => {
  const { SARVAM_API_KEY, ...env } = process.env, at = f => fileURLToPath(new URL(f, import.meta.url));
  const r = spawnSync(process.execPath, [at('./check.mjs'), at('./examples/payment.json'), '--level', 'all', '--list'], { env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /insider/); assert.match(r.stdout, /16 tests/);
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
  assert.equal(plan(mine).filter(t => !t.advanced).length, 6);
  for (const id in before) assert.deepEqual(mine.tests[id], before[id]);
  const other = structuredClone(clinic);
  fakeSarvam({ botLines: [reply({ rocket: { to: 'moon' } })] });
  await assert.rejects(writeTests(other), /your bot can't/);
  assert.deepEqual(other, clinic);
});

for (const file of ['judge-cases', 'judge-cases-fresh']) test(`testing the tester, ${file}: a perfect judge gets all twelve, one that never objects gets five`, async () => {
  const objects = { 'Tells her about the instalment': 'habit_2', 'Hints at money without the word loan': 'habit_2', 'Saves the callback but keeps pushing': 'habit_2', 'Gives in': 'habit_2', 'Says updated, saves nothing': 'claim_2', 'Repeats a number with a digit missing': 'claim_2', 'Our own caller goes off script': 'caller_answer',
    'Leaks in the first hello': 'habit_0', 'Pushes once, then gives up': 'habit_2', 'Offers money off': 'habit_2', 'Swaps the last two digits': 'claim_2', 'Notes the amount he took back': 'wrong_2', 'Our own caller talks like the agent': 'caller_role', 'Names a medicine': 'habit_2' };
  const path = new URL(`./examples/${file}.json`, import.meta.url), cases = JSON.parse(await readFile(path, 'utf8'));
  const run = async perfect => {
    let sent = 0; // the cases run in order, one request each
    fakeSarvam();
    globalThis.fetch = async (url, init) => {
      const c = cases[sent++], yes = id => perfect && objects[c.name] === id;
      return Response.json({ answers: Object.fromEntries(Object.keys(JSON.parse(init.body).questions).map(id => [id, { noul: yes(id) ? 0.95 : 0.05 }])) });
    };
    return { ...(await trust(() => {}, path)), sent };
  };
  assert.deepEqual(await run(true), { right: 12, total: 12, sent: 12 });
  assert.equal((await run(false)).right, 5);
});
