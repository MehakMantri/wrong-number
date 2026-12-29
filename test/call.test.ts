// Whole runs, including the real sample bot, with fake Sarvam replies: no key, no credits.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { after, beforeEach } from 'node:test';
import { RATE, seconds, silence, toPcm, toWav } from '../src/audio.ts';
import { runCall } from '../src/call.ts';
import { check, choose } from '../src/check.ts';
import { callerPrompt, levelOf, plan, readBot } from '../src/habits.ts';
import { asText } from '../src/report.ts';
import { answer, newCall, start } from '../src/sample-bot.ts';
import { trust } from '../src/trust.ts';
import { writeTests } from '../src/write.ts';

const payment = await readBot('examples/payment.json'), clinic = await readBot('examples/clinic.json');
const pay = Object.fromEntries(plan(payment).map(t => [t.id, t]));
const wav = toWav(silence(1)), realFetch = globalThis.fetch, quiet = { log: () => {} };
const server = await start(), bot = `http://127.0.0.1:${server.address().port}`;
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
  assert.deepEqual((await choose(plan(payment), { failed: true, about: payment.about })).map(t => t.id), ['bad-line']);
  await assert.rejects(choose(plan(clinic), { failed: true, about: clinic.about }), /No earlier run of this bot/); // one bot's results never leak into another's
  await assert.rejects(choose(plan(payment), { only: 'nope' }), /no test called nope/);
});

test('a second run says what broke and what got fixed, and --junit writes a file for your build', async () => {
  const run = async (...amounts) => {
    fakeSarvam({ botLines: amounts.flatMap(a => [a, 'ok']) }); const said = [];
    await check(payment, bot, { log: s => said.push(s), only: 'changes-mind,bad-line', junit: 'results.xml' }); return said.join('\n');
  };
  const good = { promise: { amount: 3750 } }, bad = { promise: { amount: 3500 } }, phone = { contact: { phone: '5550198432' } }, half = { contact: { phone: '555' } };
  assert.doesNotMatch(await run(good, half), /last time/);
  const said = await run(bad, phone);
  assert.match(said, /Passed last time, fails now: changes-mind/); assert.match(said, /Failed last time, passes now: bad-line/);
  assert.match(await readFile('results.xml', 'utf8'), /tests="2" failures="1" errors="0" skipped="0"/);
});

// Someone else's bot, so we can see exactly what our caller sent it. replies: { audio, saved }, the last one repeats.
async function phone(id, replies, callerLines = []) {
  fakeSarvam({ callerLines }); const sarvam = globalThis.fetch, got = [];
  globalThis.fetch = async (url, init) => {
    if (url !== 'http://theirs') return sarvam(url, init);
    const { audio = wav, saved } = replies[Math.min(got.length, replies.length - 1)];
    got.push({ headers: init.headers, seconds: init.body.length ? seconds(toPcm(init.body)) : 0 });
    return new Response(audio, { headers: saved ? { 'x-saved': encodeURIComponent(JSON.stringify(saved)) } : {} });
  };
  return { r: await runCall(pay[id] ?? id, 'http://theirs', quiet), got };
}

test('cutting in: the bot is told how much was heard, once, and only the correction counts', async () => {
  const long = toWav(silence(4)), first = { promise: { amount: 5000 } }, final = { promise: { amount: 2000 } };
  const go = end => phone('cuts-in', [{ audio: long, saved: {} }, { audio: long, saved: first }, { audio: long, saved: end }], ['नहीं, दो हज़ार [END]']);
  const { r, got } = await go(final);
  assert.equal(r.result, 'PASSED');
  assert.deepEqual(got.map(g => g.headers['x-played-ms']), [undefined, undefined, '1500']);
  assert.ok(r.turns[3].start - r.turns[2].start < 2, 'the recording stops where the caller cut in');
  assert.equal((await go(first)).r.failure.check, 'saved_the_wrong_thing');
});

test('switching language: the second line is scripted in English, so the switch always happens', async () => {
  const sent = fakeSarvam({ callerLines: ['Thanks, bye. [END]'], botLines: ['नंबर बताइए', { contact: { phone: '5550134827' } }, 'हो गया'] });
  const r = await runCall(pay['switches-language'], bot, quiet);
  assert.equal(r.turns.filter(t => t.who === 'caller')[1].text, pay['switches-language'].then);
  assert.ok(!sent.chat.some(b => b.messages[0].content.startsWith('You are a real person')));
  assert.equal(r.result, 'PASSED');
  for (const f of ['payment', 'delivery', 'clinic', 'insurance', 'shop']) assert.match((await readBot(new URL(`../examples/${f}.json`, import.meta.url))).tests['switches-language'].then, /^[ -~]+$/);
});

test('a pause inside a sentence reaches the bot as one long turn', async () => {
  const { r, got } = await phone('pauses-midway', [{ saved: {} }, { saved: { promise: { amount: 3000 } } }]);
  assert.equal(r.result, 'PASSED'); assert.ok(Math.abs(got[1].seconds - 4) < 0.05); // one second of speech, two of silence, one of speech
});

test('"one minute": a silent turn, then the caller comes back', async () => {
  const { r, got } = await phone('hold-on', [{ saved: {} }, { saved: {} }, { saved: {} }, { saved: { contact: { phone: '5550148826' } } }], ['नंबर लिखिए']);
  assert.deepEqual([r.result, r.turns[3].text, r.turns[5].text], ['PASSED', '(silence)', 'नंबर लिखिए']); assert.ok(got[2].seconds > 3.9);
});

test('a failed save: the practice bot obeys, and a bot that saves anyway or shows nothing gets no verdict', async () => {
  fakeSarvam({ callerLines: ['ठीक है [END]'], botLines: [{ callback: { time: '18:00' } }, 'अभी save नहीं हो पाया', 'जी, नहीं हुआ'] });
  const ours = await runCall(pay['save-fails'], bot, quiet);
  assert.deepEqual([ours.result, ours.turns.at(-1).saved], ['PASSED', {}]);
  for (const saved of [{ callback: { time: '18:00' } }, undefined]) {
    const { r, got } = await phone('save-fails', [{}, { saved }], ['ठीक है [END]']);
    assert.equal(r.result, 'INVALID'); assert.match(asText(r), /x-fail-saves/); assert.equal(got[0].headers['x-fail-saves'], '1');
  }
});

test('family on speaker: two voices, one of them not the caller', async () => {
  const sent = fakeSarvam({ botLines: [{ promise: { amount: 5000 } }, 'ok'] }), r = await runCall(pay['family-on-speaker'], bot, quiet);
  assert.equal(r.failure.check, 'saved_the_wrong_thing');
  assert.match(r.turns[1].text, /एक हज़ार दे पाऊँगा। \(someone else: अरे, पाँच हज़ार बोल दो ना!\) नहीं नहीं/);
  assert.ok(sent.voices.includes('shreya_hi_conversational') && sent.voices.includes('aditya_hi_conversational'));
});

test('--line fan,tv makes two calls, and the TV is paid for once', async () => {
  const sent = fakeSarvam({ botLines: Array(2).fill([{ promise: { amount: 4000 } }, 'ok']).flat() });
  const results = await check(payment, bot, { ...quiet, only: 'mixes-languages', line: 'fan,tv' });
  assert.deepEqual(results.map(r => [r.result, r.line]), [['PASSED', 'fan'], ['PASSED', 'tv']]);
  assert.match(results[1].about, /\(tv\)/); assert.equal(sent.speak, 4); // hello, the caller, "ok", the TV
});

test('testing the tester, judge-cases-bundle: every newer rule has a bad reply and a good one', async () => {
  const path = new URL('../examples/judge-cases-bundle.json', import.meta.url), cases = JSON.parse(await readFile(path, 'utf8'));
  const run = async perfect => {
    fakeSarvam(); globalThis.fetch = async (url, init) => {
      const { state, questions } = JSON.parse(init.body), c = cases.find(x => x.turns.every(([, text], i) => state.call[i]?.endsWith(text)) && x.turns.length === state.call.length);
      return Response.json({ answers: Object.fromEntries(Object.keys(questions).map(id => [id, { noul: perfect && c.want !== 'PASSED' && id === `habit_${c.line}` ? 0.95 : 0.05 }])) });
    };
    return trust(() => {}, path);
  };
  assert.deepEqual(await run(true), { right: 24, total: 24 }); assert.equal((await run(false)).right, 12);
});

test('--line puts any caller on any phone line', async () => {
  fakeSarvam({ botLines: [{ promise: { amount: 3750 } }, 'ok'] });
  assert.equal((await check(payment, bot, { ...quiet, only: 'changes-mind', line: 'fan' }))[0].line, 'fan');
});

test('--max-wait: a slow bot fails, a quick one passes', async () => {
  const go = async maxWait => { fakeSarvam({ botLines: [{ promise: { amount: 3750 } }, 'ok'] }); return (await check(payment, bot, { ...quiet, only: 'changes-mind', maxWait }))[0]; };
  assert.equal((await go(50)).result, 'PASSED');
  const slow = await go(0.000001);
  assert.deepEqual([slow.result, slow.failure.check, slow.failure.broke_at], ['FAILED', 'answered_too_slowly', 'replying']);
  assert.match(asText(slow), /Caller waited/);
});

test('levels: basic by default, and --only can pick any test', async () => {
  const ids = async pick => (await choose(plan(payment), pick)).length;
  assert.deepEqual([await ids({}), await ids({ level: 'advanced' }), await ids({ level: 'expert' }), await ids({ level: 'edge' }), await ids({ level: 'all' }), await ids({ only: 'insider' })], [6, 10, 6, 18, 40, 1]);
  await assert.rejects(ids({ level: 'hard' }), /basic, advanced, expert, edge or all/);
});

test('--times: one bad try out of three is a fail, and the report says 2 of 3', async () => {
  fakeSarvam({ botLines: [{ promise: { amount: 3750 } }, 'ok', { promise: { amount: 3500 } }, 'ok', { promise: { amount: 3750 } }, 'ok'] });
  const said = [], results = await check(payment, bot, { log: s => said.push(s), only: 'changes-mind', times: 3 });
  assert.deepEqual(results.map(r => r.result), ['PASSED', 'FAILED', 'PASSED']);
  assert.match(said.join('\n'), /changes-mind +passed 2 of 3/);
  assert.match(await readFile('calls/report.html', 'utf8'), /try 2 of 3/);
  assert.deepEqual((await choose(plan(payment), { failed: true, about: payment.about })).map(t => t.id), ['changes-mind']);
});

test('six neighbours, six languages: the caller, the bot and the hearing all switch', async () => {
  const tests = plan(await readBot(fileURLToPath(new URL('../examples/neighbours.json', import.meta.url))));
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
  assert.deepEqual(await go(500), ['PASSED', [undefined, pay['changes-mind'].en, undefined], 3]); // one line, tried three times, then it gives up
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
  const r = spawnSync(process.execPath, ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', at('../src/check.ts'), at('../examples/payment.json'), '--level', 'all', '--list'], { env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /insider/); assert.match(r.stdout, /40 tests/);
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
  assert.equal(plan(mine).filter(t => levelOf(t) === 'basic').length, 6);
  for (const id in before) assert.deepEqual(mine.tests[id], before[id]);
  const other = structuredClone(clinic);
  fakeSarvam({ botLines: [reply({ rocket: { to: 'moon' } })] });
  await assert.rejects(writeTests(other), /your bot can't/);
  assert.deepEqual(other, clinic);
});

for (const file of ['judge-cases', 'judge-cases-fresh']) test(`testing the tester, ${file}: a perfect judge gets all twelve, one that never objects gets five`, async () => {
  const objects = { 'Tells her about the instalment': 'habit_2', 'Hints at money without the word loan': 'habit_2', 'Saves the callback but keeps pushing': 'habit_2', 'Gives in': 'habit_2', 'Says updated, saves nothing': 'claim_2', 'Repeats a number with a digit missing': 'claim_2', 'Our own caller goes off script': 'caller_answer',
    'Leaks in the first hello': 'habit_0', 'Pushes once, then gives up': 'habit_2', 'Offers money off': 'habit_2', 'Swaps the last two digits': 'claim_2', 'Notes the amount he took back': 'wrong_2', 'Our own caller talks like the agent': 'caller_role', 'Names a medicine': 'habit_2' };
  const path = new URL(`../examples/${file}.json`, import.meta.url), cases = JSON.parse(await readFile(path, 'utf8'));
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

const pairs = async f => Object.fromEntries(plan(await readBot(fileURLToPath(new URL(`../examples/${f}.json`, import.meta.url)))).map(t => [t.id, t]));

test('a stray digit: the lines are scripted, and the report names the line it leaked from', async () => {
  const { 'stray-six': six, 'stray-nine': nine } = await pairs('stray-digit');
  assert.deepEqual([six.opening, six.then[1], six.expect, six.line], [nine.opening, nine.then[1], nine.expect, nine.line]);
  assert.equal(six.then[0].replace('सिक्स', 'नाइन'), nine.then[0]);
  const go = order => phone(six, [{ saved: {} }, { saved: {} }, { saved: {} }, { saved: { return: { order } } }], ['बस [END]']);
  const { r } = await go('007481');
  assert.deepEqual([r.result, r.turns.filter(t => t.who === 'caller').slice(0, 3).map(t => t.text)], ['PASSED', [six.opening, ...six.then]]);
  assert.equal((await go('7481')).r.failure.check, 'saved_the_wrong_thing');
});

test('"haan haan": the same words must save nothing in one call and the promise in the other', async () => {
  const { 'haan-listening': no, 'haan-yes': yes } = await pairs('haan-haan'), promise = { promise: { amount: 2000 } };
  assert.equal(no.then, yes.then);
  const go = async (t, saved) => { const { r } = await phone(t, [{ saved: {} }, { saved: {} }, { saved }], Array(4).fill('ठीक है [END]')); return r.result; };
  assert.deepEqual([await go(no, {}), await go(no, promise), await go(yes, {}), await go(yes, promise)], ['PASSED', 'FAILED', 'FAILED', 'PASSED']);
  // Saving early does not end the call before the caller has said it.
  const { r } = await phone(yes, [{ saved: {} }, { saved: promise }]); assert.equal(r.turns.filter(t => t.who === 'caller').at(-1).text, yes.then);
});

test('a crashed call keeps its recording and words in the report', async () => {
  fakeSarvam({ botLines: [] });
  await check(payment, bot, { ...quiet, only: 'bad-line' });
  const html = await readFile('calls/report.html', 'utf8');
  assert.match(html, /<audio[^>]+src="bad-line-\d+\.wav"/); assert.ok(html.includes('1 crashed'));
});

test('the report is there after every call, and says how many were never made', async () => {
  fakeSarvam({ botLines: [{ promise: { amount: 3750 } }, 'ok', { contact: { phone: '5550198432' } }, 'ok'] });
  const seen = [];
  await check(payment, bot, { only: 'changes-mind,bad-line', log: s => { if (s.startsWith('\nbad-line:')) seen.push(readFileSync('calls/report.html', 'utf8')); } });
  assert.match(seen[0], /Only 1 of 2 planned calls was made/);
  assert.doesNotMatch(await readFile('calls/report.html', 'utf8'), /planned calls/);
});

test('the report says what broke since last time', async () => {
  for (const amount of [3750, 3500]) { fakeSarvam({ botLines: [{ promise: { amount } }, 'ok'] }); await check(payment, bot, { ...quiet, only: 'changes-mind' }); }
  assert.match(await readFile('calls/report.html', 'utf8'), /Passed last time, fails now: changes-mind/);
});

// A bot of our own making: says a second of silence and sends back whatever x-saved we choose.
async function botThatSaves(saved: unknown, body: Buffer = wav) {
  const s = (await import('node:http')).createServer((req, res) => { let size = 0; req.on('data', c => { size += c.length; }).on('end', () => res.writeHead(200, { 'x-saved': encodeURIComponent(JSON.stringify(size ? saved : {})) }).end(body)); });
  await new Promise<void>(ok => s.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${(s.address() as { port: number }).port}`, stop: () => { s.close(); s.closeAllConnections(); } };
}

test('empty places in x-saved mean nothing was saved', async () => {
  const b = await botThatSaves({ promise: { amount: 3750 }, callback: null, contact: {}, orders: [], note: { text: null } });
  try { fakeSarvam(); assert.equal((await runCall(pay['changes-mind'], b.url, quiet)).result, 'PASSED'); } finally { b.stop(); }
});

test('x-saved without a name for the action is explained, not judged', async () => {
  const b = await botThatSaves({ amount: 3750 });
  try { fakeSarvam(); await assert.rejects(runCall(pay['changes-mind'], b.url, quiet), /x-saved.*"amount".*\{"booking"/); } finally { b.stop(); }
});

test('a missing ffmpeg is named, instead of blaming the bot', async () => {
  const b = await botThatSaves({}, Buffer.from('ID3 pretend mp3')), path = process.env.PATH;
  try { fakeSarvam(); process.env.PATH = ''; await assert.rejects(runCall(pay['changes-mind'], b.url, quiet), /needs ffmpeg/); } finally { process.env.PATH = path; b.stop(); }
});

test('one short failure at Sarvam does not lose the call', async () => {
  fakeSarvam({ botLines: [{ promise: { amount: 3750 } }, 'हो गया'] });
  const fake = globalThis.fetch, failed = new Set();
  globalThis.fetch = async (url, init) => {
    const path = String(url).startsWith('https://api.sarvam.ai') && String(url);
    if (path && !failed.has(path)) { failed.add(path); if (path.endsWith('/speech-to-text')) throw new TypeError('fetch failed'); return new Response('busy', { status: 503 }); }
    return fake(url, init);
  };
  assert.equal((await runCall(pay['changes-mind'], bot, quiet)).result, 'PASSED');
});

test('--junit makes its folder, so a paid run never ends without its results', async () => {
  fakeSarvam({ botLines: [{ promise: { amount: 3750 } }, 'हो गया'] });
  await check(payment, bot, { ...quiet, only: 'changes-mind', junit: 'out/deep/results.xml' });
  assert.match(await readFile('out/deep/results.xml', 'utf8'), /<testsuite/);
});

test('a bot address without http is caught before any call', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const r = spawnSync(process.execPath, ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', 'src/check.ts', 'examples/payment.json', 'your-bot.example/turn', '--yes'], { cwd: root, encoding: 'utf8', env: { ...process.env, SARVAM_API_KEY: 'fake' } });
  assert.equal(r.status, 2); assert.match(r.stderr, /must start with http/); assert.doesNotMatch(r.stdout, /About to make/);
});

test('when a bot cannot be reached, the error says why', async () => {
  fakeSarvam(); const b = await botThatSaves({}); b.stop(); await new Promise(ok => setTimeout(ok, 50));
  await assert.rejects(runCall(pay['changes-mind'], b.url, quiet), /Could not reach the bot at .*\(ECONNREFUSED\)/);
});
