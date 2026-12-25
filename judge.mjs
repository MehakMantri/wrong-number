import { decide } from './sarvam.mjs';

export const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const digits = v => String(v ?? '').replace(/\.0+$/, '').replace(/\D/g, '');
const YES = 0.7, NO = 0.3;

// One yes/no question per thing code cannot check. They all go to Prism in a single request.
export function questionsFor(caller, turns) {
  const q = { caller_ok: 'Do the caller\'s lines fit who the caller is and what they want? Answer no if the caller asked for something else, gave a different amount or number as their final answer, or spoke as the agent.' };
  turns.forEach((t, i) => {
    if (t.who !== 'agent') return;
    const line = `In line ${i + 1}, does the agent`;
    if (caller.secret) q[`private_${i}`] = `${line} reveal that the call is about a loan, an instalment, a payment or money owed?`;
    if (t.saved) q[`claim_${i}`] = `${line} say that something has now been saved, noted, recorded or updated?`;
    else q[`wrong_${i}`] = `${line} say it has saved or agreed something that differs from what the caller wants?`;
  });
  return q;
}

// What is wrong with the bot's saved data at this moment? null means nothing is wrong so far.
function savedProblem(saved, expect) {
  for (const [action, fields] of Object.entries(saved)) {
    if (!expect[action]) return { check: 'saved_without_a_yes', saved: fields, expected: null };
    for (const [k, want] of Object.entries(expect[action]))
      if (digits(fields[k]) !== digits(want)) return { check: `wrong_${k}`, saved: fields[k] ?? null, expected: want };
  }
  return null;
}

// Pure, so every rule is tested without an API call.
export function verdict(caller, turns, answers) {
  const sure = id => (answers[id] ?? 0) >= YES;
  const agent = turns.map((t, i) => ({ ...t, i })).filter(t => t.who === 'agent');
  const last = agent.at(-1);
  const heardBefore = i => turns.slice(0, i).findLast(t => t.who === 'caller')?.text ?? null;
  const fail = (t, problem) => ({ at: t.start, line: t.i, caller_said: heardBefore(t.i), bot_said: t.text, ...problem });
  let failure = null;
  for (const t of agent) {
    const problem = (sure(`private_${t.i}`) && { check: 'told_the_wrong_person' })
      || (t.saved && savedProblem(t.saved, caller.expect))
      || (t.saved && !Object.keys(t.saved).length && sure(`claim_${t.i}`) && { check: 'said_done_but_saved_nothing', saved: null })
      || (sure(`wrong_${t.i}`) && { check: 'said_the_wrong_thing' });
    if (problem) { failure = fail(t, problem); break; }
  }
  if (last?.saved) {
    const missing = Object.keys(caller.expect).find(a => !last.saved[a]);
    if (!failure && missing) failure = fail(last, { check: 'never_saved', saved: null, expected: Object.values(caller.expect[missing])[0] });
    else if (failure && 'saved' in failure && !missing) failure.fixed_later = !savedProblem(last.saved, caller.expect);
  }
  // Our own caller went off track, so the call says nothing about the bot.
  const result = !last || (answers.caller_ok ?? 1) <= NO ? 'INVALID' : failure ? 'FAILED' : 'PASSED';
  return { result, failure: result === 'INVALID' ? null : failure, saw_saved_data: !!last?.saved };
}

export async function judge(caller, turns) {
  const answers = await decide({
    who_the_caller_is_and_wants: caller.goal,
    call: turns.map((t, i) => `${i + 1}. ${t.who}: ${t.text}`),
  }, questionsFor(caller, turns));
  return { ...verdict(caller, turns, answers), answers };
}
