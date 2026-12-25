// Usage: npm run trust   Tests the tester: twelve short calls with known answers, one Sarvam request each.
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { plan, readBot } from './habits.mjs';
import { judge } from './judge.mjs';
import { requestsUsed } from './sarvam.mjs';

export async function trust(log = console.log) {
  const tests = Object.fromEntries(plan(await readBot(new URL('./examples/payment.json', import.meta.url))).map(t => [t.id, t]));
  const cases = JSON.parse(await readFile(new URL('./examples/judge-cases.json', import.meta.url), 'utf8'));
  let right = 0;
  for (const c of cases) {
    const r = await judge(tests[c.test], c.turns.map(([who, text, saved], start) => ({ who, text, saved, start })));
    const got = r.failure?.check ?? r.result, ok = got === c.want && (c.line === undefined || r.failure?.line === c.line);
    if (ok) right++;
    log(`${ok ? 'right' : 'WRONG'}  ${c.name}${ok ? '' : `: said ${got}, should be ${c.want}\n       ${JSON.stringify(r.answers)}`}`);
  }
  log(`\nThe judge was right on ${right} of ${cases.length}.`);
  return { right, total: cases.length };
}

if (process.argv[1]?.endsWith('trust.mjs')) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question('This makes 12 Sarvam requests. Continue? (y/n) '); rl.close();
  if (!/^y(es)?$/i.test(answer.trim())) console.log('No requests made.');
  else await trust().then(r => { console.log(`${requestsUsed()} Sarvam requests used.`); process.exitCode = r.right === r.total ? 0 : 1; }, e => { console.error(e.message); process.exitCode = 2; });
}
