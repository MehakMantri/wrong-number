// Usage: npm run check -- <bot file> [bot url] [--level basic|advanced|expert|edge|all] [--line fan,tv] [--only a,b] [--failed] [--times 3] [--full] [--english] [--max-wait 3] [--junit results.xml] [--list] [--yes]
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline/promises';
import { lines } from './audio.ts';
import { runCall } from './call.ts';
import { LEVELS, levelOf, plan, readBot } from './habits.ts';
import { asHtml, asJunit, asText } from './report.ts';
import { requestsUsed } from './sarvam.ts';
import type { Bot, Report, Test } from './types.ts';

const LAST = 'calls/last.json';

// Kept per bot, so testing a second bot never changes what you know about the first.
type Results = Record<string, string>; // test name to PASSED, FAILED, INVALID or ERROR
const lastRuns = async (): Promise<Record<string, Results>> => { try { return JSON.parse(await readFile(LAST, 'utf8')); } catch { return {}; } };

export function changes(before: Results = {}, now: Results) {
  const ids = Object.keys(now).filter(id => before[id] && before[id] !== now[id]);
  return { broken: ids.filter(id => before[id] === 'PASSED' && now[id] === 'FAILED'), fixed: ids.filter(id => before[id] === 'FAILED' && now[id] === 'PASSED') };
}

interface Choice { only?: string; failed?: boolean; level?: string; about?: string }
export async function choose(tests: Test[], { only, failed, level = 'basic', about = '' }: Choice): Promise<Test[]> {
  if (![...LEVELS, 'all'].some(l => l === level)) throw new Error(`--level must be ${LEVELS.join(', ')} or all`);
  if (only) {
    const ids = only.split(',').map(s => s.trim()), unknown = ids.filter(id => !tests.some(t => t.id === id));
    if (unknown.length) throw new Error(`This bot file has no test called ${unknown.join(', ')}. It has: ${tests.map(t => t.id).join(', ')}`);
    return tests.filter(t => ids.includes(t.id));
  }
  if (!failed) return tests.filter(t => level === 'all' || levelOf(t) === level);
  const last = (await lastRuns())[about];
  if (!last || typeof last !== 'object') throw new Error('No earlier run of this bot found. Run the tests once without --failed first.');
  return tests.filter(t => last[t.id] && last[t.id] !== 'PASSED');
}

interface Options extends Choice { log?: (s: string) => void; full?: boolean; english?: boolean; times?: number; maxWait?: number; junit?: string; line?: string }
export async function check(bot: Bot, url: string, { log = console.log, full, english, times = 1, maxWait, junit, line, ...pick }: Options = {}) {
  const tests = (await choose(plan(bot), { ...pick, about: bot.about })).map(t => ({ ...t, max_wait: maxWait })), results: Report[] = [], runs = tests.flatMap(t => (line?.split(',') ?? [t.line]).map(l => ({ ...t, line: l, ...(line?.includes(',') && { about: `${t.about} (${l})` }) }))).flatMap(t => Array.from({ length: times }, (_, i) => [t, i + 1] as const));
  if (junit) await mkdir(dirname(junit), { recursive: true }); // before any call, so a paid run can't end without its results
  for (const [test, i] of runs) {
    const attempt = times > 1 ? ` (try ${i} of ${times})` : '';
    log(`\n${test.id}: ${test.about}${attempt}`);
    const r = await runCall(test, url, { log, full, english }).catch((e: Error & { report?: Report }): Report => ({ about: test.about, test: test.id, error: e.message, turns: [], ...e.report }));
    r.about += attempt; results.push(r); log(`\n${asText(r)}`);
    await writeFile('calls/report.html', asHtml(bot.about, results, { planned: runs.length })); // after every call, so stopping midway loses nothing
    if (/Sarvam .* 40[123]/.test(r.error ?? '') || /Could not reach the bot|^x-saved|needs ffmpeg/.test(r.error ?? '')) { log('\nStopping here: the next calls would fail the same way.'); break; }
  }
  if (times > 1) for (const t of tests) { const tries = results.filter(r => r.test === t.id); if (tries.length) log(`${t.id.padEnd(16)}passed ${tries.filter(r => r.result === 'PASSED').length} of ${tries.length}`); }
  if (results.length) {
    const all = await lastRuns(), last = typeof all[bot.about] === 'object' ? all[bot.about] : {};
    const now: Results = {}; // one bad try is enough to need another look
    for (const r of results) if (!now[r.test] || now[r.test] === 'PASSED') now[r.test] = r.error ? 'ERROR' : r.result!;
    await writeFile(LAST, JSON.stringify({ ...all, [bot.about]: { ...last, ...now } }));
    if (junit) await writeFile(junit, asJunit(bot.about, results));
    const { broken, fixed } = changes(last, now);
    await writeFile('calls/report.html', asHtml(bot.about, results, { planned: runs.length, broken, fixed }));
    if (broken.length) log(`\nPassed last time, fails now: ${broken.join(', ')}`);
    if (fixed.length) log(`\nFailed last time, passes now: ${fixed.join(', ')}`);
  }
  return results;
}

async function main() {
  const { values, positionals: [file, url] } = parseArgs({ allowPositionals: true, options: { only: { type: 'string' }, failed: { type: 'boolean' }, full: { type: 'boolean' }, english: { type: 'boolean' }, list: { type: 'boolean' }, level: { type: 'string' }, times: { type: 'string' }, 'max-wait': { type: 'string' }, junit: { type: 'string' }, line: { type: 'string' }, yes: { type: 'boolean' } } });
  if (!file) throw new Error('Usage: npm run check -- <bot file> [bot url]\nTry:   npm run check -- examples/payment.json --only changes-mind');
  const times = Number(values.times ?? 1);
  if (!Number.isInteger(times) || times < 1 || times > 10) throw new Error('--times must be a whole number from 1 to 10');
  if (values.line !== undefined && !values.line.split(',').every(l => lines.includes(l))) throw new Error(`--line must be one or more of ${lines.join(', ')}, with commas and no spaces`);
  const maxWait = values['max-wait'] === undefined ? undefined : Number(values['max-wait']);
  if (maxWait !== undefined && !(maxWait > 0)) throw new Error('--max-wait must be a number of seconds, such as 3');
  if (url && !/^https?:\/\/[^/]/i.test(url)) throw new Error(`The bot address must start with http:// or https://. You gave: ${url}`);
  const bot = await readBot(file), all = plan(bot), tests = await choose(all, { ...values, about: bot.about });
  if (values.list) return console.log(`${tests.map(t => `${t.id}${levelOf(t) === 'basic' ? '' : ` (${levelOf(t)})`}: ${t.about}\n  Caller says    ${t.opening}\n  Should save    ${Object.keys(t.expect).length ? JSON.stringify(t.expect) : 'nothing'}`).join('\n\n')}\n\n${tests.length} tests. Nothing was run.`);
  if (!tests.length) return console.log('Nothing to run. Everything passed last time.');
  if (!process.env.SARVAM_API_KEY) throw new Error('Add your SARVAM_API_KEY to .env first.');
  const n = tests.length * times * (values.line?.split(',').length ?? 1);
  console.log(`About to make ${n} call${n > 1 ? 's' : ''} ${url ? `to ${url}` : 'to the sample bot'}: ${tests.map(t => t.id).join(', ')}.\nThis uses your Sarvam credits: up to about ${n * 25} requests, often far fewer.`);
  if (!values.yes) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question('Continue? (y/n) '); rl.close();
    if (!/^y(es)?$/i.test(answer.trim())) return console.log('No calls made.');
  }
  const server = url ? null : await (await import('./sample-bot.ts')).start();
  const results = await check(bot, url ?? `http://127.0.0.1:${(server!.address() as AddressInfo).port}`, { ...values, times, maxWait })
    .finally(() => { server?.close(); server?.closeAllConnections(); }); // or a crash would leave the sample bot running
  const bad = results.filter(r => r.result !== 'PASSED');
  console.log(`\n${results.length - bad.length} of ${results.length} passed. ${requestsUsed()} Sarvam requests used.\nReport: calls/report.html`);
  if (bad.length) console.log('After fixing your bot, add --failed to run only what did not pass.');
  else if (!values.only && !values.level && all.some(t => t.advanced)) console.log('Next: add --level advanced for the harder callers.');
  process.exitCode = results.some(r => r.result === 'FAILED') ? 1 : bad.length ? 2 : 0;
}

if (process.argv[1]?.endsWith('check.ts')) await main().catch(e => { console.error(e.message); process.exitCode = 2; });
