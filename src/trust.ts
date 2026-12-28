// Usage: npm run trust -- [cases file]   Tests the tester: short calls with known answers, one Sarvam request each.
// judge-cases.json is what the judge was fixed on. judge-cases-fresh.json is a fair score only until someone changes the judge to fit it.
// judge-cases-bundle.json has one bad reply and one good reply for each of the newer rules.
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { plan, readBot } from './habits.ts';
import { judge } from './judge.ts';
import { requestsUsed } from './sarvam.ts';
import type { Saved, Test, Turn } from './types.ts';

const CASES = new URL('../examples/judge-cases.json', import.meta.url);
interface Case { name: string; bot?: string; test: string; want: string; line?: number; turns: [Turn['who'], string, Saved?][] }
const read = async (file: string | URL): Promise<Case[]> => JSON.parse(await readFile(file, 'utf8'));

export async function trust(log: (s: string) => void = console.log, file: string | URL = CASES) {
  const tests: Record<string, Record<string, Test>> = {}, cases = await read(file);
  for (const b of ['payment', 'clinic']) tests[b] = Object.fromEntries(plan(await readBot(new URL(`../examples/${b}.json`, import.meta.url))).map(t => [t.id, t]));
  let right = 0;
  for (const c of cases) {
    const r = await judge(tests[c.bot ?? 'payment'][c.test], c.turns.map(([who, text, saved], start) => ({ who, text, saved, start })));
    const got = r.failure?.check ?? r.result, ok = got === c.want && (c.line === undefined || r.failure?.line === c.line);
    if (ok) right++;
    log(`${ok ? 'right' : 'WRONG'}  ${c.name}${ok ? '' : `: said ${got}, should be ${c.want}\n       ${JSON.stringify(r.answers)}`}`);
  }
  log(`\nThe judge was right on ${right} of ${cases.length}.`);
  return { right, total: cases.length };
}

if (process.argv[1]?.endsWith('trust.ts')) {
  const file = process.argv[2] ?? CASES, count = (await read(file)).length;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`This makes ${count} Sarvam requests. Continue? (y/n) `); rl.close();
  if (!/^y(es)?$/i.test(answer.trim())) console.log('No requests made.');
  else await trust(console.log, file).then(r => { console.log(`${requestsUsed()} Sarvam requests used.`); process.exitCode = r.right === r.total ? 0 : 1; }, e => { console.error(e.message); process.exitCode = 2; });
}
