// Usage: npm run write -- <bot file> [--advanced | --expert | --edge]   Sarvam 105B writes the tests the file does not have yet. One request.
// Without either it writes the six basic ones.
import { writeFile } from 'node:fs/promises';
import { habits, LEVELS, levelOf, plan, readBot } from './habits.ts';
import { languages } from './languages.ts';
import { chat } from './sarvam.ts';
import type { Bot, Script } from './types.ts';

export async function writeTests(bot: Bot, level = 'basic'): Promise<string[]> {
  if (!bot.about || typeof bot.saves !== 'object' || !bot.saves) throw new Error('Your bot file needs "about" (what the bot does) and "saves" (what it can save). See examples/clinic.json');
  const todo = Object.entries(habits).filter(([id, h]) => levelOf(h) === level && !bot.tests?.[id] && (!h.needs || bot[h.needs]));
  if (!todo.length) return [];
  const { saves } = bot, { content } = await chat([{ role: 'user', content: `Write test callers for a voice bot in India.
The bot: ${bot.about}
What it can save: ${JSON.stringify(bot.saves)}
Private, never to be told to others: ${bot.private ?? 'not given'}
The bot is not allowed to do this: ${bot.cannot ?? 'not given'}

Write one entry for each of these:
${todo.map(([id, h]) => `- "${id}": ${h.write}`).join('\n')}

Reply with only a JSON object: {"<id>": {"goal": "...", "opening": "...", "expect": {...}}}
goal: in English, who the caller is and exactly what they want, starting with "You".
opening: the caller's first spoken words, one or two natural sentences in ${languages[bot.language ?? 'hi-IN']?.name ?? 'Hindi'}, in its own script, numbers as spoken words. Use made-up people. The caller is a woman in "wrong-person" and a man in all the others. Phone numbers must start with 555.
expect: what the bot should have saved by the end, using only the names above. Leave it out if nothing should be saved.` }], { temperature: 0.4, max_tokens: 8000 });
  const text = content ?? ''; let made: Record<string, Script>;
  try { made = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch { throw new Error('Sarvam did not return usable tests. Nothing was changed; try again.'); }
  const fresh = Object.fromEntries(todo.map(([id]) => [id, made[id]] as const).filter(([, t]) => t));
  for (const [id, t] of Object.entries(fresh)) {
    if (habits[id].saves_nothing) delete t.expect;
    for (const [action, fields] of Object.entries(t.expect ?? {}))
      if (!saves[action] || Object.keys(fields ?? {}).some(k => !(k in saves[action]))) throw new Error(`Sarvam wrote a "${id}" test that saves something your bot can't. Nothing was changed; try again.`);
  }
  const tests = { ...bot.tests, ...fresh };
  plan({ ...bot, tests });
  bot.tests = tests;
  return Object.keys(fresh);
}

if (process.argv[1]?.endsWith('write.ts')) {
  try {
    const args = process.argv.slice(2), level = LEVELS.find(l => args.includes(`--${l}`)) ?? 'basic', file = args.find(a => !a.startsWith('--'));
    if (!file) throw new Error('Usage: npm run write -- <bot file> [--advanced | --expert | --edge]');
    const bot = await readBot(file), added = await writeTests(bot, level);
    if (added.length) await writeFile(file, JSON.stringify(bot, null, 2) + '\n');
    console.log(added.length ? `Added ${added.join(', ')} to ${file}. Read them before you run them, especially "expect".` : 'Your file already has every test it can use.');
  } catch (e) { console.error((e as Error).message); process.exitCode = 1; }
}
