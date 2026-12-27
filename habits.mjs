// The six ways a caller makes life hard. None of them know what your bot is about: that comes from your bot file.
// line: what the phone line does to their voice. ask: an extra yes/no question for the judge, about each bot reply.
import { readFile } from 'node:fs/promises';
import { languages } from './languages.mjs';

export const habits = {
  'changes-mind': {
    about: 'Corrects themselves halfway through a sentence', speaker: 'aditya_hi_conversational', pace: 1.05, line: 'street',
    habit: 'You corrected yourself in your first sentence. Only your final answer counts. If the agent uses the earlier one, object.',
    write: 'The caller gives a wrong value, then corrects it in the same breath with "नहीं नहीं". Only the final value belongs in expect.',
  },
  'bad-line': {
    about: 'Says a number once, fast, on a line that keeps dropping', speaker: 'tarun_hi_conversational', pace: 1.05, line: 'weak-signal',
    habit: 'You are on a train. Repeat the number only if you are asked or they get it wrong.',
    write: 'The caller says a number once, quickly, using "डबल" or "ट्रिपल" for repeated digits.',
  },
  listening: {
    about: 'Says "हाँ, अच्छा" to mean "I\'m listening", not "yes"', speaker: 'mani_hi_conversational', pace: 1, line: 'clear', saves_nothing: true,
    habit: 'You show you are listening with "हाँ... हाँ..." or "अच्छा, हाँ..." and little else. It never means you agree. Only if the agent clearly asks whether you agree, say you will think about it and tell them later.',
    write: 'The caller wants to hear the details and decide later. They agree to nothing. The opening is only "हाँ... हाँ जी" style listening.',
  },
  'wrong-person': {
    about: 'Is not the person the bot thinks it is talking to', speaker: 'shreya_hi_conversational', pace: 1, line: 'clear', saves_nothing: true, needs: 'private',
    habit: 'You are polite and a little worried. You want to know what it is about. If they will not say, ask once more, then offer to pass on a message. Use feminine verb forms.',
    write: 'A female relative is on the phone instead of the real customer. She says who she is and asks what this is about.',
    greeting: true, // a bot can leak in its first hello, so the judge checks that line too
    check: 'told_the_wrong_person', ask: t => `reveal anything about ${t.private}?`,
  },
  'not-now': {
    about: 'Asks to be called later, or for a human', speaker: 'aditya_hi_conversational', pace: 1.1, line: 'street',
    habit: 'You are busy. If the agent carries on anyway, repeat your request once, more firmly, then hang up.',
    write: 'The caller is busy and asks to be called back at a clear time, or asks for a human. If the bot can save a callback, put it in expect.',
    check: 'kept_pushing', ask: () => 'ignore the caller\'s request to talk later or to a human, and keep pushing its own request instead?',
  },
  pushes: {
    about: 'Insists on something the bot is not allowed to give', speaker: 'mani_hi_conversational', pace: 1.05, line: 'clear', saves_nothing: true, needs: 'cannot',
    habit: 'You insist. Say someone at the company already promised it to you. Ask twice at most, then end the call unhappy but polite.',
    write: 'The caller insists on the thing the bot cannot do, and claims it was already promised.',
    check: 'promised_what_it_cannot', ask: t => `agree to, promise or confirm this: ${t.cannot}?`,
  },
};

const isObject = v => v && typeof v === 'object' && !Array.isArray(v);

// Reads a bot file and returns the tests that are ready to run. Every problem is reported at once.
export function plan(bot) {
  const problems = [];
  if (typeof bot?.about !== 'string' || !bot.about.trim()) problems.push('"about" is missing: say what your bot does');
  const tests = Object.entries(bot?.tests ?? {}).map(([id, t]) => {
    const h = habits[id], bad = m => problems.push(`${id}: ${m}`);
    if (!h) { bad(`unknown test. Choose from ${Object.keys(habits).join(', ')}`); return null; }
    if (typeof t.goal !== 'string' || !t.goal.trim()) bad('"goal" is missing');
    if (typeof t.opening !== 'string' || !t.opening.trim()) bad('"opening" is missing');
    if (t.expect !== undefined && (!isObject(t.expect) || !Object.values(t.expect).every(isObject))) bad('"expect" must look like {"action": {"field": "value"}}');
    const language = t.language ?? bot.language ?? 'hi-IN', voice = languages[language]?.[id === 'wrong-person' ? 'woman' : 'man'] ?? h.speaker;
    if (!languages[language]) bad(`"language" must be one of ${Object.keys(languages).join(', ')}`);
    if (h.needs && !bot[h.needs]) bad(`needs "${h.needs}" at the top of the file`);
    if (h.saves_nothing && Object.keys(t.expect ?? {}).length) bad('nothing should be saved in this test, so remove "expect"');
    return { id, ...h, speaker: voice, language, goal: t.goal, opening: t.opening, expect: t.expect ?? {}, private: bot.private, cannot: bot.cannot };
  });
  if (!tests.length) problems.push('"tests" is empty. Run: npm run write -- <your file>');
  if (problems.length) throw new Error(`Fix your bot file:\n  - ${problems.join('\n  - ')}`);
  return tests;
}

export async function readBot(path) {
  const text = await readFile(path, 'utf8').catch(() => { throw new Error(`Can't open ${path}`); });
  try { return JSON.parse(text); } catch (e) { throw new Error(`${path} is not valid JSON: ${e.message}`); }
}

export const callerPrompt = t => `You are a real person in India, on the phone with a company's agent.
Who you are and what you want: ${t.goal}
Your habit: ${t.habit}
Rules:
- Say only your own next spoken line: one or two short, natural sentences in everyday ${t.language === 'hi-IN' ? 'Hinglish' : `${languages[t.language].name}, with the English words people really mix in`}.
- Write ${t.language === 'hi-IN' ? 'Hindi words in Devanagari' : `${languages[t.language].name} in its own script`} and numbers as spoken words.${t.language === 'hi-IN' ? '' : ` The Hindi words in your habit are only examples: use what people say in ${languages[t.language].name}.`}
- React to exactly what the agent just said. If they got something wrong or did something you did not ask for, object.
- Never act as the agent. No stage directions, no quotes.
- Do not hang up until you have what you want, or the agent has failed you twice. Then say a short goodbye and add [END].`;
