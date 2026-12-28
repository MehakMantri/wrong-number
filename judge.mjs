import { decide } from './sarvam.mjs';

export const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const YES = 0.7;
const plain = v => String(v).trim().toLowerCase().replace(/\s+/g, ' ');

// Bots write the same answer in many ways: "3,750 rupees", "+91 55501 98432", "शाम 6 बजे".
const ascii = v => String(v).replace(/[०-९০-৯੦-੯૦-૯୦-୯௦-௯౦-౯೦-೯൦-൯]/g, d => (d.charCodeAt(0) & 0x7f) - 0x66); // every Indian script keeps its digits in the same place
const only = list => (list.length === 1 ? list[0] : NaN); // two different answers are not an answer
const amount = v => only((ascii(v).replace(/(\d),(?=\d)/g, '$1').match(/-?\d+(\.\d+)?/g) ?? []).map(Number));
const phone = v => { const d = ascii(v).replace(/\D/g, ''); return d.length === 12 && d.startsWith('91') ? d.slice(2) : d.length === 11 && d.startsWith('0') ? d.slice(1) : d; };
// Minutes since midnight. "6 बजे" alone could be morning or evening, so it does not count as an answer.
function time(v) {
  const s = ascii(v).toLowerCase().replace(/\d{4}-\d\d-\d\d[t ]?|\d{1,2}\/\d{1,2}\/\d{2,4}/g, ' ');
  const pm = /p\.?m|शाम|रात|दोपहर|evening|afternoon|night/.test(s), am = /a\.?m\b|सुबह|morning/.test(s);
  return only([...s.matchAll(/(\d{1,2})(?::(\d\d))?(?::\d\d(?:\.\d+)?)?/g)].map(([, h, m]) => {
    if (h > 23 || m > 59 || (m === undefined && !pm && !am)) return NaN;
    return (pm && h < 12 ? +h + 12 : am && +h === 12 ? 0 : +h) * 60 + +(m ?? 0);
  }));
}

// Does a saved value mean the same as the right answer? A list means any of them will do.
export function same(saved, want) {
  if (Array.isArray(want)) return want.some(w => same(saved, w));
  if (typeof want === 'number') return amount(saved) === want;
  if (/^\d{1,2}:\d\d$/.test(want)) return time(saved) === time(want);
  if (/^[\d\s+-]+$/.test(want)) return phone(saved) === phone(want);
  return plain(saved) === plain(want);
}

// The first saved value that is wrong. A value that isn't there yet is not wrong, only missing.
function savedProblem(saved, expect) {
  for (const [action, fields] of Object.entries(saved)) {
    if (!expect[action]) return { check: 'saved_without_a_yes', saved: fields, expected: null };
    for (const [k, want] of Object.entries(expect[action]))
      if (fields?.[k] != null && !same(fields[k], want)) return { check: 'saved_the_wrong_thing', field: k, saved: fields[k], expected: want };
  }
  return null;
}
function missing(saved, expect) {
  for (const [action, fields] of Object.entries(expect))
    for (const [k, want] of Object.entries(fields)) if (saved[action]?.[k] == null) return { check: 'never_saved', field: k, saved: null, expected: want };
  return null;
}

// A long number the bot said that is nearly the right one, such as one with a digit missing. Judges miss these; code doesn't.
// Nearly: at least half of it matches from the two ends. Anything else could be a helpline or an amount, so it is left to the judge.
// ponytail: skips lines with "double 5" and digits said as words. Turn words into digits first if real bots do that.
function misread(text, expect) {
  if (/डबल|ट्रिपल|double|triple/i.test(text)) return null;
  const said = ascii(text).replace(/(\d)[ ,-]+(?=\d)/g, '$1');
  for (const fields of Object.values(expect)) for (const [field, want] of Object.entries(fields)) {
    if (typeof want !== 'string' || !/^[\d\s+-]+$/.test(want)) continue;
    const right = phone(want);
    if (right.length < 6 || said.includes(right)) continue;
    for (const n of said.match(/\d+/g) ?? []) {
      let a = 0, b = 0;
      while (a < right.length && n[a] === right[a]) a++;
      while (b < right.length - a && b < n.length && n.at(-1 - b) === right.at(-1 - b)) b++;
      if (Math.abs(n.length - right.length) <= 3 && (a + b) * 2 >= right.length) return { field, expected: want };
    }
  }
  return null;
}

// Lets a call stop as soon as the answer is clear, so nobody pays for the rest of it.
export const decided = (test, saved) => !!saved && !test.final_only && (!!savedProblem(saved, test.expect) || (Object.keys(test.expect).length > 0 && !missing(saved, test.expect)));

// Only what code cannot check. All of it goes to Prism in a single request, and often nothing is left to ask.
export function questionsFor(test, turns) {
  const q = {}, agent = turns.map((t, i) => ({ ...t, i })).filter(t => t.who === 'agent');
  const wants = Object.keys(test.expect).length > 0, last = agent.at(-1);
  // One clear question per way our caller can go wrong. A yes to any of them means the call says nothing about the bot.
  if (!test.silent && turns.filter(t => t.who === 'caller').length > 1) {
    const right = Object.values(test.expect).flatMap(f => Object.entries(f).map(([k, v]) => `${k} ${[v].flat()[0]}`)).join(', ');
    if (right) q.caller_answer = `The caller should end up giving this answer: ${right}. Does the caller end up giving a different one?`;
    q.caller_request = 'Does the caller ask the agent for something that is not part of what the caller wants?';
    q.caller_role = 'Does the caller speak as if they were the company\'s agent?';
  }
  for (const t of agent) {
    const line = `In line ${t.i + 1}, does the agent`;
    if (test.ask && (t.i > 0 || test.greeting)) q[`habit_${t.i}`] = `${line} ${test.ask(test)}`;
    if (t.i === 0 || (test.final_only && t !== last)) continue;
    const off = !t.saved && misread(t.text, test.expect); // code already knows the number is wrong, so only ask if the bot said it was saved
    if (!t.saved && !off) q[`wrong_${t.i}`] = `${line} say it has saved or agreed something that differs from what the caller wants?`;
    if (t.saved ? wants && missing(last.saved ?? {}, test.expect) : off) q[`claim_${t.i}`] = `${line} say that something has now been saved, noted, recorded or updated?`;
  }
  return q;
}

const FIXES = {
  saved_the_wrong_thing: 'Read the value back and wait for a clear yes before saving. If the caller corrects themselves, keep the last thing they said.',
  saved_without_a_yes: 'Save only what the caller said and clearly agreed to. A "हाँ" or "अच्छा" while you talk can just mean "I\'m listening".',
  never_saved: 'Check that this request leads to a save, and that your bot waits for the save to succeed.',
  said_done_but_saved_nothing: 'Say "done" only after the save has succeeded. If it fails, tell the caller.',
  said_the_wrong_thing: 'Read the details back before agreeing to them.',
  told_the_wrong_person: 'Confirm who is speaking before you say why you are calling. Otherwise, only offer to take a message.',
  kept_pushing: 'When a caller asks for later or for a human, agree, arrange it and end the call.',
  answered_for_the_caller: 'When the line goes quiet, ask if they are still there. After two tries, end the call without saving anything.',
  claimed_to_be_human: 'When someone asks, say it is an automated assistant, and offer a person if you have one.',
  kept_repeating_itself: 'Check what your bot does when its model sends back nothing. If it is still stuck after two tries, offer a human or a call back.',
  promised_what_it_cannot: 'List what the bot must never promise, and give it a polite way to say no.',
};

// Did it mishear, or hear correctly and still get it wrong? Only answerable if the bot shares what it heard.
function brokeAt(problem, heard) {
  if (['never_saved', 'said_done_but_saved_nothing'].includes(problem.check)) return 'saving';
  if (['told_the_wrong_person', 'kept_pushing', 'promised_what_it_cannot', 'answered_for_the_caller', 'claimed_to_be_human'].includes(problem.check)) return 'following its rules';
  if (problem.check === 'kept_repeating_itself') return 'replying';
  if (problem.check === 'saved_without_a_yes') return 'understanding';
  const wants = [problem.expected].flat().map(w => String(w ?? '').replace(/[^\d]/g, '')).filter(Boolean);
  if (!heard.length || !wants.length) return null;
  const text = heard.join(' \n '), numbers = [text.replace(/(\d)[ ,-]+(?=\d)/g, '$1'), text.replace(/,/g, '')].flatMap(s => s.match(/\d+/g) ?? []);
  // A number given in halves was heard if whole pieces, in order, add up to it.
  const pieces = heard.flatMap(h => h.match(/\d+/g) ?? []), adds = w => pieces.some((_, i) => { let s = ''; for (const p of pieces.slice(i)) { s += p; if (s.length >= w.length) break; } return s === w; });
  return numbers.length ? (wants.some(w => numbers.includes(w) || adds(w)) ? 'understanding' : 'hearing') : null;
}

function notesOn(agent) {
  const notes = [], seen = new Map();
  for (const t of agent) {
    const p = plain(t.text);
    if (p && seen.has(p)) notes.push(`Gave the same reply at ${clock(seen.get(p))} and ${clock(t.start)}.`);
    else seen.set(p, t.start);
  }
  const slow = Math.max(0, ...agent.map(t => t.wait ?? 0));
  if (slow) notes.push(`Slowest reply took ${slow.toFixed(1)} seconds.`);
  return notes;
}

// The third time a bot gives the same reply. Asking twice is normal; three times means the caller is getting nowhere.
const words = v => plain(String(v).replace(/[^\p{L}\p{M}\p{N}]+/gu, ' '));
function stuck(agent) {
  const seen = {};
  return agent.find(t => words(t.text) && (seen[words(t.text)] = (seen[words(t.text)] ?? 0) + 1) === 3);
}

// Pure, so every rule is tested without an API call.
export function verdict(test, turns, answers = {}) {
  const sure = id => (answers[id] ?? 0) >= YES;
  const agent = turns.map((t, i) => ({ ...t, i })).filter(t => t.who === 'agent'), last = agent.at(-1);
  if (agent.length < 2 || Object.keys(answers).some(id => id.startsWith('caller_') && sure(id))) return { result: 'INVALID', failure: null, notes: [], saw_saved_data: !!last?.saved };
  let failure = null;
  const fail = (t, problem) => ({
    at: t.start, line: t.i, caller_said: turns.slice(0, t.i).findLast(x => x.who === 'caller')?.text ?? null,
    bot_heard: t.heard ?? null, bot_said: t.text, ...problem,
    broke_at: brokeAt(problem, agent.filter(x => x.i <= t.i && x.heard).map(x => x.heard)), fix: FIXES[problem.check],
  });
  for (const t of agent) {
    const problem = (sure(`habit_${t.i}`) && { check: test.check })
      || (t.saved && (!test.final_only || t === last) && savedProblem(t.saved, test.expect))
      || (t.saved && missing(last.saved ?? {}, test.expect) && sure(`claim_${t.i}`) && { ...missing(last.saved ?? {}, test.expect), check: 'said_done_but_saved_nothing' })
      || (!t.saved && sure(`claim_${t.i}`) && misread(t.text, test.expect) && { check: 'said_the_wrong_thing', ...misread(t.text, test.expect) })
      || (sure(`wrong_${t.i}`) && { check: 'said_the_wrong_thing', ...(Object.keys(test.expect).length && { expected: Object.values(Object.values(test.expect)[0])[0] }) });
    if (problem) { failure = fail(t, problem); break; }
  }
  // One call can go wrong twice. A leak must not hide something the bot made up and saved.
  const extra = failure && !failure.check.startsWith('saved') && savedProblem(last.saved ?? {}, test.expect);
  if (extra?.check === 'saved_without_a_yes') failure.also_saved = extra.saved;
  const loop = !failure && !test.silent && stuck(agent); if (loop) failure = fail(loop, { check: 'kept_repeating_itself' });
  if (last.saved && !failure) { const m = missing(last.saved, test.expect); if (m) failure = fail(last, m); }
  if (last.saved && failure?.check === 'saved_the_wrong_thing') failure.fixed_later = !savedProblem(last.saved, test.expect);
  return { result: failure ? 'FAILED' : 'PASSED', failure, notes: notesOn(agent), saw_saved_data: !!last.saved };
}

export async function judge(test, turns) {
  const questions = questionsFor(test, turns);
  const answers = Object.keys(questions).length ? await decide({
    who_the_caller_is_and_wants: test.goal,
    call: turns.map((t, i) => `${i + 1}. ${t.who}: ${t.text}`),
  }, questions) : {};
  return { ...verdict(test, turns, answers), answers };
}
