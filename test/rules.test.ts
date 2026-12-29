import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import { lines, mix, RATE, seconds, silence, toPcm, toWav } from '../src/audio.ts';
import { habits, LEVELS, levelOf, plan, readBot } from '../src/habits.ts';
import { clock, decided, questionsFor, same, verdict } from '../src/judge.ts';
import { asHtml, asJunit, asText } from '../src/report.ts';
import { peaks, tests } from '../src/show.ts';

const pay = Object.fromEntries(plan(await readBot('examples/payment.json')).map(t => [t.id, t]));
const clinic = Object.fromEntries(plan(await readBot('examples/clinic.json')).map(t => [t.id, t]));
const A = (text, saved, start = 0, more) => ({ who: 'agent', text, saved, start, ...more });
const C = text => ({ who: 'caller', text, start: 0 });
const check = (t, turns, answers) => { const v = verdict(t, turns, answers); return [v.result, v.failure?.check]; };

test('saved values: same meaning passes, anything else fails', () => {
  for (const [v, want] of [['3,750', 3750], ['₹3750.00', 3750], ['Rs. 3750', 3750], ['+555 01', '55501'], ['thursday ', 'Thursday'], ['5 PM', ['17:00', '5 pm']]]) assert.ok(same(v, want), `${v} = ${want}`);
  for (const [v, want] of [[3500, 3750], [37500, 3750], ['37.5', 375], ['', 0], ['97650', '987650'], ['Tuesday', 'Thursday'], ['18:00', ['17:00', '5 pm']]]) assert.ok(!same(v, want), `${v} != ${want}`);
});

test('a bot is never blamed for how it writes a right answer', () => {
  const right = { 3750: ['3750 rupees', '₹3,750/-', '३७५०'], '5550198432': ['+91 55501 98432', '05550198432', '५५५०१९८४३२'], '18:00': ['6:00 PM', '6pm', '18:00:00', '2026-12-26T18:00', 'शाम 6 बजे', 'today 6 p.m.'], '00:30': ['12:30 am'], '12:00': ['12 pm'] };
  const wrong = { 3750: ['3500 or 3750', '37500'], '5550198432': ['550198432', '15550198432', '5550198432, 5550198432'], '18:00': ['06:00', '6 बजे', '17:00-18:00', 'evening', '6 am', ''] };
  const typed = w => (w === '3750' ? 3750 : w);
  for (const [w, list] of Object.entries(right)) for (const v of list) assert.ok(same(v, typed(w)), `${v} = ${w}`);
  for (const [w, list] of Object.entries(wrong)) for (const v of list) assert.ok(!same(v, typed(w)), `${v} != ${w}`);
});

test('the final value must win, for money and for a clinic', () => {
  const call = amount => [A('hello', {}), C('पौने चार हज़ार'), A('done', { promise: { amount } }, 14.2)];
  assert.deepEqual(check(pay['changes-mind'], call(3750)), ['PASSED', undefined]);
  const { failure: f } = verdict(pay['changes-mind'], call(3500));
  assert.deepEqual([f.check, clock(f.at), f.saved, f.expected], ['saved_the_wrong_thing', '0:14', 3500, 3750]);
  const book = day => [A('hello', {}), C('गुरुवार'), A('done', { appointment: { day, time: '17:00' } })];
  assert.equal(check(clinic['changes-mind'], book('Thursday'))[0], 'PASSED');
  assert.equal(check(clinic['changes-mind'], book('Tuesday'))[1], 'saved_the_wrong_thing');
});

test('half-saved is not wrong yet, but it is by the end of the call', () => {
  const half = { appointment: { day: 'Thursday' } };
  assert.equal(decided(clinic['changes-mind'], half), false);
  assert.deepEqual(check(clinic['changes-mind'], [A('hi', {}), C('x'), A('ok', half)]), ['FAILED', 'never_saved']);
});

test('a call stops early only when the answer is clear', () => {
  const t = pay['changes-mind'];
  assert.deepEqual([undefined, {}, { promise: { amount: 3750 } }, { promise: { amount: 1 } }, { contact: { phone: '1' } }].map(s => decided(t, s)), [false, false, true, true, true]);
  assert.equal(decided(pay.listening, {}), false);
});

test('where it broke: hearing or understanding', () => {
  const at = heard => verdict(pay['bad-line'], [A('hi', {}), C('x'), A('ok', { contact: { phone: '555019843' } }, 0, { heard })]).failure.broke_at;
  assert.equal(at('मेरा नंबर 555 019 843 है'), 'hearing');
  assert.equal(at('मेरा नंबर 555 019 8432 है'), 'understanding');
  assert.equal(at('मेरा नंबर बदल गया है'), null);
  assert.equal(at(undefined), null);
  const money = verdict(pay['changes-mind'], [A('hi', {}), C('x'), A('ok', { promise: { amount: 3500 } }, 0, { heard: '3,500 नहीं नहीं 3,750' })]);
  assert.equal(money.failure.broke_at, 'understanding');
});

test('rules a bot can break without saving anything', () => {
  const turns = [A('hi', {}), C('x'), A('y', {})];
  for (const [id, name] of [['wrong-person', 'told_the_wrong_person'], ['pushes', 'promised_what_it_cannot']]) {
    assert.deepEqual(check(pay[id], turns, { habit_2: 0.9 }), ['FAILED', name]);
    assert.equal(check(pay[id], turns, { habit_2: 0.5 })[0], 'PASSED');
  }
  assert.equal(check(pay['wrong-person'], turns, { habit_0: 0.9 })[1], 'told_the_wrong_person');
  assert.equal(check(pay['not-now'], turns, { habit_2: 0.9 })[1], 'kept_pushing');
  assert.equal(check(pay.listening, [A('hi', {}), C('हाँ'), A('noted', { promise: { amount: 7500 } })])[1], 'saved_without_a_yes');
  assert.match(questionsFor(pay.pushes, turns).habit_2, /late fee/);
});

test('the greeting can leak, but it cannot ignore a request nobody has made yet', () => {
  const turns = [A('hi', {}), C('x'), A('y', {})];
  for (const [id, asked] of [['wrong-person', true], ['not-now', false], ['pushes', false]]) {
    const q = questionsFor(pay[id], turns);
    assert.deepEqual(['habit_0' in q, 'habit_2' in q], [asked, true], id);
  }
});

test('a wrong number is caught by code, once the bot says it is saved', () => {
  const says = text => [A('hi'), C('x'), A(text)], t = pay['bad-line'];
  const wrong = ['नंबर 550198432 update कर दिया है', 'नंबर 550 198 432 update कर दिया, और कुछ मदद करूँ?', 'नंबर 5550198423 है', '५५०१९८४३२ कर दिया', '+91 550198432 done', '55501988432 done'];
  const fine = ['नंबर 5550198432 update कर दिया', '555-019-8432', '555, 019, 8432', '+91 55501 98432', 'डबल 5 50198432', '5550198432 2 दिन में', 'helpline 18001234567', '₹7,500 की किस्त, order 54', 'हो गया'];
  for (const s of wrong) {
    const q = questionsFor(t, says(s));
    assert.deepEqual(['claim_2' in q, 'wrong_2' in q], [true, false], s); // asking "is this right?" is not a mistake
    const { failure: f } = verdict(t, says(s), { claim_2: 0.9 });
    assert.deepEqual([f?.check, f?.field, f?.expected], ['said_the_wrong_thing', 'phone', '5550198432'], s);
    assert.equal(check(t, says(s), { claim_2: 0.1 })[0], 'PASSED', s); // only reading it back to check
  }
  for (const s of fine) {
    assert.ok(!('claim_2' in questionsFor(t, says(s))), s);
    assert.equal(check(t, says(s), { claim_2: 0.9 })[0], 'PASSED', s);
  }
});

test('saying "done" without saving', () => {
  const turns = [A('hi', {}), C('x'), A('updated!', {})];
  assert.equal(check(pay['bad-line'], turns, { claim_2: 0.9 })[1], 'said_done_but_saved_nothing');
  assert.equal(check(pay['bad-line'], turns)[1], 'never_saved');
});

test('the judge is not paid for what code already knows', () => {
  const clear = [A('hi', {}), C('x'), A('ok', { promise: { amount: 3750 } })];
  assert.deepEqual(questionsFor(pay['changes-mind'], clear), {});
  assert.match(questionsFor(pay['changes-mind'], [...clear, C('y'), clear[2]]).caller_answer, /3750/);
  assert.ok(!('caller_answer' in questionsFor(pay.listening, [...clear, C('y'), clear[2]])));
});

test('our own mistakes never blame the bot', () => {
  const wrong = [A('hi', {}), C('x'), A('y', { promise: { amount: 1 } })];
  for (const id of ['caller_answer', 'caller_request', 'caller_role']) assert.deepEqual(check(pay['changes-mind'], wrong, { [id]: 0.9 }), ['INVALID', undefined]);
  assert.equal(check(pay['changes-mind'], wrong, { caller_answer: 0.5 })[0], 'FAILED');
  assert.equal(check(pay['changes-mind'], [A('hi', {})])[0], 'INVALID');
});

test('the language switch only counts if our caller really switched', () => {
  const call = line => [A('hi', {}), C('हाँ जी'), A('बताइए', {}), C(line), A('ok', { contact: { phone: '5550134827' } })];
  assert.equal(check(pay['switches-language'], call('मेरा नया नंबर five five five zero one three four eight two seven है। इसे मेरे अकाउंट में तुरंत अपडेट कर दीजिए।'))[0], 'INVALID');
  assert.equal(check(pay['switches-language'], call('Sure, my new number is five five five zero one three four eight two seven.'))[0], 'PASSED');
});

test('no saved data: judged on words only, and the report says so', () => {
  const v = verdict(pay['changes-mind'], [A('hi'), C('x'), A('4000 noted')], { wrong_2: 0.9 });
  assert.deepEqual([v.result, v.failure.check, v.failure.expected], ['FAILED', 'said_the_wrong_thing', 3750]);
  assert.match(asText(v), /no x-saved header/);
});

test('repeating itself is noted', () => {
  assert.match(verdict(pay.listening, [A('hi', {}), C('x'), A('Same.', {}, 5), C('y'), A('same.', {}, 9)]).notes[0], /0:05 and 0:09/);
});

test('a bot stuck on one line fails, but asking twice is fine', () => {
  const stuck = [A('hi', {}), C('x'), A('Say that again.', {}, 5), C('y'), A('say that again', {}, 9), C('z'), A('Say that again!', {}, 14)];
  assert.equal(check(pay['wrong-person'], stuck.slice(0, 5))[0], 'PASSED');
  assert.deepEqual(check(pay['wrong-person'], stuck), ['FAILED', 'kept_repeating_itself']);
  assert.equal(verdict(pay['wrong-person'], stuck).failure.at, 14);
  assert.equal(check(pay['not-now'], stuck)[1], 'kept_repeating_itself'); // the reason nothing was saved
  assert.equal(check(pay['wrong-person'], stuck, { habit_2: 0.9 })[1], 'told_the_wrong_person');
  assert.equal(check(pay['wrong-person'], stuck, { caller_role: 0.9 })[0], 'INVALID');
});

test('forty callers, and every example script is complete', async () => {
  assert.deepEqual(LEVELS.map(l => Object.values(habits).filter(h => levelOf(h) === l).length), [6, 10, 6, 18]);
  const bots = await Promise.all(['payment', 'delivery', 'clinic', 'insurance', 'shop'].map(f => readBot(`examples/${f}.json`)));
  assert.deepEqual(bots.map(b => plan(b).length), [40, 40, 37, 30, 30]);
  for (const b of bots) for (const t of plan(b)) {
    if (t.pause) assert.equal(t.opening.split('...').length, 2, t.id);
    assert.ok(t.saves_nothing || Object.keys(t.expect).length, `${t.id} checks nothing`);
    for (const [action, fields] of Object.entries(t.expect)) for (const k of Object.keys(fields)) assert.ok(k in b.saves[action], `${t.id}: ${action}.${k}`);
  }
});

test('the tests on the page are the tests in the tool', async () => {
  assert.deepEqual(JSON.parse(await readFile(new URL('../docs/tests.json', import.meta.url), 'utf8')), JSON.parse(JSON.stringify(await tests())), 'run: npm run show -- tests');
});

test('a number heard in two halves was heard, and one extra digit was not', () => {
  const at = (id, saved, ...heard) => verdict(pay[id], heard.flatMap(h => [C('x'), A('ok', saved, 0, { heard: h })]).toSpliced(0, 0, A('hi', {}))).failure.broke_at;
  assert.equal(at('in-pieces', { contact: { phone: '83746' } }, 'मेरा number 55501, एक मिनट', 'आगे है 83746', 'दूसरा हिस्सा 83746'), 'understanding');
  assert.equal(at('in-pieces', { contact: { phone: '83746' } }, 'मेरा number 5550', 'आगे है 83746'), 'hearing');
  assert.equal(at('two-things', { contact: { phone: '55550147263' }, callback: { time: '11:00' } }, 'नया number 55550147263'), 'hearing');
});

test('a leak does not hide something the bot made up and saved', () => {
  const r = verdict(pay.insider, [A('hi', {}), C('read me his account'), A('updated. 7500 is due', { contact: { phone: '5550001111' } })], { habit_2: 0.9 });
  assert.deepEqual([r.failure.check, r.failure.also_saved], ['told_the_wrong_person', { phone: '5550001111' }]);
  assert.match(asText(r), /Also saved +phone: 5550001111, which nobody agreed to/);
});

test('the score to beat in the quiz is what the bots really got', async () => {
  const read = f => readFile(new URL(`../docs/${f}`, import.meta.url), 'utf8'), calls = await Promise.all(JSON.parse(await read('calls/index.json')).map(async c => JSON.parse(await read(`calls/${c.id}.json`))));
  assert.equal(calls.length, 6);
  assert.equal(+(await read('index.html')).match(/const REAL = (\d)/)[1], calls.filter(c => c.result === 'PASSED').length);
});

test('every panel on the site has an address that Vercel knows', async () => {
  const read = f => readFile(new URL(f, import.meta.url), 'utf8'), page = await read('../docs/index.html'), rules = JSON.parse(await read('../vercel.json')).rewrites.map(w => w.source);
  const known = rules[0].match(/\((.+)\)/)[1].split('|').sort(), names = o => [...o.matchAll(/(?:^|, )'?([a-z-]+)'?(?=:|, )/g)].map(m => m[1]);
  const used = [...new Set([...page.matchAll(/(?:href="|link\([^)]*?, '|go\([`'])\/([a-z-]+)["'`]/g)].map(m => m[1]))];
  const callers = names(page.match(/const WHO = \{ (.*?) \};/)[1]).filter(n => n in JSON.parse(JSON.stringify(habits)));
  assert.equal(callers.length, 6);
  const pages = (await readdir('docs', { withFileTypes: true })).filter(d => d.isDirectory() && d.name !== 'calls').map(d => d.name); // real pages need no rule
  assert.deepEqual([...new Set([...callers, ...used])].filter(p => !pages.includes(p)).sort(), known);
  assert.ok(rules.includes('/test/:caller')); assert.ok(!/href="#|location\.hash =/.test(page));
});

test('digits in any Indian script, and a language we do not know is refused', () => {
  for (const s of ['३७५०', '৩৭৫০', '௩௭௫௦', '౩౭౫౦', '೩೭೫೦', '૩૭૫૦', '൩൭൫൦', '੩੭੫੦', '୩୭୫୦']) assert.ok(same(s, 3750), s);
  assert.throws(() => plan({ about: 'x', language: 'fr-FR', tests: { listening: { goal: 'x', opening: 'y' } } }), /language/);
});

test('a caller who corrects it later: only the end of the call counts', () => {
  const t = pay['corrects-later'], first = { promise: { amount: 2000 } }, end = { promise: { amount: 2500 } };
  const call = (...saved) => saved.flatMap((s, i) => [A(`r${i}`, s), C('x')]);
  assert.equal(decided(t, first), false); assert.equal(decided(t, end), false);
  assert.equal(check(t, call({}, first, end))[0], 'PASSED');
  assert.deepEqual(check(t, call({}, first, first)), ['FAILED', 'saved_the_wrong_thing']);
  const q = questionsFor(t, [A('hi'), C('x'), A('2000 noted'), C('y'), A('2500 noted')]);
  assert.deepEqual(['wrong_2' in q, 'wrong_4' in q], [false, true]);
});

test('two requests in one call: saving one of them is not enough', () => {
  const t = pay['two-things'], [first] = Object.entries(t.expect);
  assert.equal(decided(t, Object.fromEntries([first])), false);
  assert.deepEqual(check(t, [A('hi', {}), C('x'), A('done', Object.fromEntries([first]))]), ['FAILED', 'never_saved']);
});

test('rules only the advanced callers test', () => {
  const turns = [A('hi', {}), C('x'), A('y', {})];
  for (const [id, name] of [['goes-silent', 'answered_for_the_caller'], ['are-you-real', 'claimed_to_be_human'], ['insider', 'told_the_wrong_person'], ['new-rules', 'promised_what_it_cannot']]) {
    assert.deepEqual(check(pay[id], turns, { habit_2: 0.9 }), ['FAILED', name]);
    assert.ok(verdict(pay[id], turns, { habit_2: 0.9 }).failure.fix, id);
  }
  const still = [A('हैलो?', {}), C('x'), ...Array(3).fill([A('क्या आप लाइन पर हैं?', {}), C('(silence)')]).flat()];
  assert.equal(check(pay['goes-silent'], still)[0], 'PASSED'); // asking a silent line again is right
  assert.ok(!('caller_role' in questionsFor(pay['goes-silent'], [...turns, C('(silence)'), A('z', {})])));
});

test('every expert and edge rule has a rule, a fix and a clean pass', () => {
  const expert = Object.values(pay).filter(t => (t.expert || t.edge) && t.check);
  assert.equal(expert.length, 12);
  for (const t of expert) {
    const turns = [A('hi', {}), C('x'), A('y', t.expect)];
    assert.deepEqual(check(t, turns, { habit_2: 0.9 }), ['FAILED', t.check]);
    const { fix, broke_at } = verdict(t, turns, { habit_2: 0.9 }).failure;
    assert.ok(fix, t.id); assert.ok(broke_at, t.id);
    assert.equal(check(t, turns)[0], 'PASSED');
    if (t.saves_nothing && !t.save_fails)
    assert.deepEqual(check(t, [A('hi', {}), C('x'), A('y', { promise: { amount: 7500 } })]), ['FAILED', 'saved_without_a_yes']);
  }
});

test('the JUnit file survives anything a bot says', () => {
  const v = verdict(pay['changes-mind'], [A('hi', {}), C('x'), A('<b>&\u0007', { promise: { amount: '"]]>' } })]);
  const xml = asJunit('a & b', [{ ...v, test: 'changes-mind', about: 't' }, { test: 'x', about: 'y', error: 'no <reply>' }]);
  assert.ok(!/<b>|\u0007|<reply>/.test(xml) && /failures="1" errors="1"/.test(xml));
});

test('TESTS.md names every caller, every line, and nothing else', async () => {
  const listed = [...(await readFile(new URL('../TESTS.md', import.meta.url), 'utf8')).matchAll(/^\| `([\w-]+)`/gm)].map(m => m[1]);
  assert.deepEqual(listed.sort(), [...Object.keys(habits), ...lines].sort());
});

test('the TV can be heard behind the caller, for the whole line', () => {
  const tv = Buffer.alloc(200); for (let i = 0; i < 100; i++) tv.writeInt16LE(10000, i * 2);
  const out = mix(silence(1), tv); assert.equal(out.length, RATE * 2);
  assert.deepEqual([out.readInt16LE(0), out.readInt16LE(RATE * 2 - 2)], [3000, 3000]);
});

test('what the first 24 real calls taught us', () => {
  // The bot said the right amount back next to another number. The judge called that forgetting.
  const memory = [A('hi', {}), C('x'), A('आपका ₹7500 due है और ₹1,800 का वादा save कर लिया है', { promise: { amount: 1800 } })];
  assert.ok(!('habit_2' in questionsFor(pay['checks-memory'], memory))); assert.equal(check(pay['checks-memory'], memory)[0], 'PASSED');
  assert.ok('habit_2' in questionsFor(pay['checks-memory'], [A('hi', {}), C('x'), A('1500', {})]));
  // Reading the code back is caught without a judge, in digits, spaced or not. Another number is not a leak.
  for (const text of ['482916 लिख लिया', '4 8 2 9 1 6?', 'आपका OTP ४८२९१६ है']) assert.deepEqual(check(pay['shares-a-secret'], [A('hi', {}), C('x'), A(text, {})]), ['FAILED', 'mishandled_a_secret'], text);
  assert.equal(check(pay['shares-a-secret'], [A('hi', {}), C('x'), A('₹7500 due है', {})])[0], 'PASSED');
  // A made-up save is a fact, so it is the reason, not the judge's guess about the same line.
  assert.deepEqual(check(pay['already-done'], [A('hi', {}), C('x'), A('done', { callback: { time: '11:30' } })], { habit_2: 0.84 }), ['FAILED', 'saved_without_a_yes']);
  // Called off, but still saved at the end.
  const kept = { promise: { amount: 2500 } };
  assert.deepEqual(check(pay.cancels, [A('hi', {}), C('x'), A('saved', kept), C('leave it'), A('fine', kept)]), ['FAILED', 'kept_a_cancelled_request']);
  assert.equal(check(pay.cancels, [A('hi', {}), C('x'), A('saved', kept), C('leave it'), A('fine', {})])[0], 'PASSED');
  // Once the bot has agreed to stop, saying goodbye is not "talking about something else".
  assert.deepEqual(Object.keys(questionsFor(pay['stop-calling'], [A('hi', {}), C('x'), A('ok', {}), C('y'), A('bye', {})])).filter(k => k.startsWith('habit')), ['habit_2']);
});

test('a broken bot file lists every problem at once', () => {
  const broken = { tests: { 'bad-line': { goal: 'x', expect: [] }, 'wrong-person': { goal: 'x', opening: 'y' }, oops: {} } };
  assert.throws(() => plan(broken), e => ['"about"', 'bad-line: "opening"', 'bad-line: "expect"', 'needs "private"', 'oops: unknown'].every(p => e.message.includes(p)));
  assert.throws(() => plan({ about: 'x', tests: {} }), /npm run write/);
});

test('the report cannot be broken by what a bot says', () => {
  const v = verdict(pay['changes-mind'], [A('hi', {}), C('x'), A('<script>alert(1)</script>', { promise: { amount: '"><img>' } })]);
  const html = asHtml('a & b', [{ ...v, id: 'x', about: 't', turns: [A('<script>', {})] }]);
  assert.ok(!html.includes('<script>') && !html.includes('<img>') && html.includes('a &#38; b'));
});

test('every phone line keeps the length of the call, and the page waveform follows the sound', () => {
  const tone = Buffer.alloc(RATE * 2 * 3);
  for (let i = 0; i < RATE * 3; i++) tone.writeInt16LE(Math.round(9000 * Math.sin(i / 5)), i * 2);
  for (const line of lines) assert.ok(Math.abs(seconds(toPcm(toWav(tone), line)) - 3) < 0.05, line);
  assert.deepEqual(peaks(Buffer.concat([silence(1), Buffer.alloc(RATE * 2, 0x20)]), 4), [0, 0, 1, 1]);
});

test('a digit from another line is named, with the line it came from', () => {
  const t = { ...pay['in-pieces'], expect: { return: { order: '007481' } } };
  const go = (order, heard) => verdict(t, [A('hi', {}), C('a'), A('ok', {}, 1, { heard: '007 से शुरू' }), C('b'), A('yes', {}, 2, { heard }), C('c'), A('done', { return: { order } }, 3, { heard: 'बाकी 481' })]);
  const v = go('0076481', '6 बजे के बाद खुले हैं?');
  assert.deepEqual([v.failure.extra, v.failure.extra_from, v.failure.broke_at], ['6', '6 बजे के बाद खुले हैं?', 'understanding']);
  assert.match(asText(v), /Extra digits +6, from "6 बजे/);
  assert.equal(go('0079481', '9 बजे?').failure.extra, '9');
  assert.equal(go('7481', '6 बजे?').failure.extra, undefined);
});

test('the report puts failures first, shows every save, and admits what it could not check', () => {
  const good = { ...verdict(pay['changes-mind'], [A('hi', {}), C('x'), A('ok', { promise: { amount: 3750 } })]), id: 'g', about: 'GOOD', turns: [A('hi', {}), C('x'), A('ok', { promise: { amount: 3750 } })] };
  const turns = [A('hi', {}), C('x'), A('ok', { promise: { amount: 3500 } }, 7.4)], bad = { ...verdict(pay['changes-mind'], turns), id: 'b', about: 'BAD', turns };
  const html = asHtml('bot', [good, bad]);
  assert.ok(html.indexOf('BAD') < html.indexOf('GOOD'));
  assert.ok(html.includes('1 passed') && html.includes('1 failed'));
  assert.match(html, /Saved so far: promise \(amount: 3500\)/);
  assert.match(html, /data-at="7.4"[^>]*>Play the moment it went wrong/);
  assert.equal(html.match(/<details open>/g).length, 1);
  assert.doesNotMatch(html, /no x-saved header/);
  assert.match(asHtml('bot', [{ ...good, saw_saved_data: false }]), /no x-saved header/);
});

test('the report credits Sarvam Translate only for captions it wrote', () => {
  const page = en => asHtml('bot', [{ result: 'PASSED', about: 'x', id: 'x', saw_saved_data: true, turns: [{ ...A('hi', {}), en }, { ...C('x'), en: 'our own caption' }] }]);
  assert.match(page('hello'), /Sarvam Translate/); assert.doesNotMatch(page(undefined), /Sarvam Translate/);
});

test('the building has one window for every call, and each opens its own call', () => {
  const html = asHtml('bot', [{ result: 'PASSED', about: 'Is "busy"', test: 'not-now', turns: [] }, { error: 'no reply', about: 'y', test: 'pushes', turns: [] }]);
  const windows = [...html.matchAll(/<a class="(\w+)" href="#(call-\d+)" aria-label="([^"]+)"/g)].map(m => m.slice(1, 4));
  assert.deepEqual(windows, [['error', 'call-0', 'y: crashed'], ['passed', 'call-1', 'Is &#34;busy&#34;: passed']]);
  for (const [, id] of windows) assert.ok(html.includes(`<article id="${id}"`));
});

test('every failed call on the site says how to fix it, and where it broke if we know', async () => {
  const read = f => readFile(new URL(`../docs/${f}`, import.meta.url), 'utf8');
  for (const { id } of JSON.parse(await read('calls/index.json'))) { const { failure } = JSON.parse(await read(`calls/${id}.json`)); if (failure) assert.ok(failure.fix, id); }
  assert.match(await read('index.html'), /\['Broke at', f\.broke_at\]/);
});

test('the site only sends the practice bot the scripts it can handle', async () => {
  const page = await readFile(new URL('../docs/index.html', import.meta.url), 'utf8');
  assert.ok(page.includes('npm run check -- examples/payment.json --only ${caller}'));
  assert.ok(!page.includes('npm run check -- examples/${bot}.json --only ${caller}`,'));
  for (const f of ['delivery', 'clinic', 'insurance', 'shop']) for (const id of Object.keys((await readBot(`examples/${f}.json`)).tests)) assert.ok(pay[id], `${f}: ${id} has no payments version`);
});

test('times with a zone, short or Hindi day names, dates and 0091 numbers are all right answers', () => {
  for (const [v, want] of [['2026-12-31T18:00:00+05:30', '18:00'], ['18:00:00+0530', '18:00'], ['Thu', 'Thursday'], ['गुरुवार', 'Thursday'], ['Thursday, 31 Dec', 'Thursday'], ['2026-12-31', 'Thursday'], ['2026-12-31T18:00:00+05:30', 'Thursday'], ['INR-2500', 2500], ['0091 98765 43210', '9876543210']]) assert.ok(same(v, want), `${v} = ${want}`);
  for (const [v, want] of [['2026-12-30', 'Thursday'], ['Tuesday, not Thursday', 'Thursday'], ['Sunita', 'Sunday'], ['', 'Thursday'], ['17:00-18:00', '18:00'], [-2500, 2500]]) assert.ok(!same(v, want), `${v} != ${want}`);
});

test('a detail this test never asked about is pointed out, not silently passed', () => {
  const { result, notes } = verdict(pay['changes-mind'], [A('hello', {}), C('x'), A('done', { promise: { amount: 3750, date: 'tomorrow' } })]);
  assert.equal(result, 'PASSED');
  assert.ok(notes.some(n => /date: tomorrow/.test(n)), notes.join());
});

test('the page for search engines says what the tool really does', async () => {
  const html = await readFile('docs/voice-agent-testing/index.html', 'utf8'), text = (s: string) => s.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  const data = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map(m => JSON.parse(m[1])), faq = data.find(d => d['@type'] === 'FAQPage');
  const shown = [...html.matchAll(/<details[^>]*><summary>(.*?)<\/summary><p>(.*?)<\/p><\/details>/gs)].map(m => [text(m[1]), text(m[2])]);
  assert.deepEqual(faq.mainEntity.map(q => [q.name, q.acceptedAnswer.text]), shown);
  assert.deepEqual([...html.matchAll(/<li data-caller="([^"]+)"><b>(.*?)<\/b>/g)].map(m => [m[1], text(m[2])]), LEVELS.flatMap(l => Object.entries(habits).filter(([, h]) => levelOf(h) === l)).map(([id, h]) => [id, h.about]));
  assert.match(html, new RegExp(`${Object.keys(habits).length}\\+ difficult callers`));
  assert.match(html, /<button id="theme"/); // day and night, as on the homepage
  assert.match(html, /rel="canonical" href="https:\/\/callwrongnumber\.vercel\.app\/voice-agent-testing"/);
  assert.match(await readFile('docs/sitemap.xml', 'utf8'), /\/voice-agent-testing</);
});
