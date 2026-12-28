// Usage: npm run check -- <bot file> [bot url] [--level basic|advanced|all] [--only a,b] [--failed] [--times 3] [--full] [--english] [--list] [--yes]
import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline/promises';
import { runCall } from './call.mjs';
import { plan, readBot } from './habits.mjs';
import { asHtml, asText } from './report.mjs';
import { requestsUsed } from './sarvam.mjs';

const LAST = 'calls/last.json';

const LEVELS = { basic: t => !t.advanced, advanced: t => t.advanced, all: () => true };

export async function choose(tests, { only, failed, level = 'basic' }) {
  if (!Object.hasOwn(LEVELS, level)) throw new Error('--level must be basic, advanced or all');
  if (only) {
    const ids = only.split(',').map(s => s.trim()), unknown = ids.filter(id => !tests.some(t => t.id === id));
    if (unknown.length) throw new Error(`This bot file has no test called ${unknown.join(', ')}. It has: ${tests.map(t => t.id).join(', ')}`);
    return tests.filter(t => ids.includes(t.id));
  }
  if (!failed) return tests.filter(LEVELS[level]);
  const last = JSON.parse(await readFile(LAST, 'utf8').catch(() => { throw new Error('No earlier run found. Run the tests once without --failed first.'); }));
  return tests.filter(t => last[t.id] && last[t.id] !== 'PASSED');
}

export async function check(bot, url, { log = console.log, full, english, times = 1, ...pick } = {}) {
  const tests = await choose(plan(bot), pick), results = [], runs = tests.flatMap(t => Array.from({ length: times }, (_, i) => [t, i + 1]));
  for (const [test, i] of runs) {
    const attempt = times > 1 ? ` (try ${i} of ${times})` : '';
    log(`\n${test.id}: ${test.about}${attempt}`);
    const r = await runCall(test, url, { log, full, english }).catch(e => ({ about: test.about, test: test.id, error: e.message, turns: [] }));
    r.about += attempt; results.push(r); log(`\n${asText(r)}`);
    if (/Sarvam .* 40[123]/.test(r.error ?? '') || /Could not reach the bot/.test(r.error ?? '')) { log('\nStopping here: the next calls would fail the same way.'); break; }
  }
  if (times > 1) for (const t of tests) { const tries = results.filter(r => r.test === t.id); if (tries.length) log(`${t.id.padEnd(16)}passed ${tries.filter(r => r.result === 'PASSED').length} of ${tries.length}`); }
  if (results.length) {
    const last = JSON.parse(await readFile(LAST, 'utf8').catch(() => '{}'));
    const now = {}; // one bad try is enough to need another look
    for (const r of results) if (!now[r.test] || now[r.test] === 'PASSED') now[r.test] = r.error ? 'ERROR' : r.result;
    await writeFile(LAST, JSON.stringify({ ...last, ...now }));
    await writeFile('calls/report.html', asHtml(bot.about, results));
  }
  return results;
}

async function main() {
  const { values, positionals: [file, url] } = parseArgs({ allowPositionals: true, options: { only: { type: 'string' }, failed: { type: 'boolean' }, full: { type: 'boolean' }, english: { type: 'boolean' }, list: { type: 'boolean' }, level: { type: 'string' }, times: { type: 'string' }, yes: { type: 'boolean' } } });
  if (!file) throw new Error('Usage: npm run check -- <bot file> [bot url]\nTry:   npm run check -- examples/payment.json --only changes-mind');
  const times = Number(values.times ?? 1);
  if (!Number.isInteger(times) || times < 1 || times > 10) throw new Error('--times must be a whole number from 1 to 10');
  const bot = await readBot(file), all = plan(bot), tests = await choose(all, values);
  if (values.list) return console.log(`${tests.map(t => `${t.id}${t.advanced ? ' (advanced)' : ''}: ${t.about}\n  Caller says    ${t.opening}\n  Should save    ${Object.keys(t.expect).length ? JSON.stringify(t.expect) : 'nothing'}`).join('\n\n')}\n\n${tests.length} tests. Nothing was run.`);
  if (!tests.length) return console.log('Nothing to run. Everything passed last time.');
  if (!process.env.SARVAM_API_KEY) throw new Error('Add your SARVAM_API_KEY to .env first.');
  const n = tests.length * times;
  console.log(`About to make ${n} call${n > 1 ? 's' : ''} ${url ? `to ${url}` : 'to the sample bot'}: ${tests.map(t => t.id).join(', ')}.\nThis uses your Sarvam credits: up to about ${n * 25} requests, often far fewer.`);
  if (!values.yes) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question('Continue? (y/n) '); rl.close();
    if (!/^y(es)?$/i.test(answer.trim())) return console.log('No calls made.');
  }
  const server = url ? null : await (await import('./sample-bot.mjs')).start();
  const results = await check(bot, url ?? `http://localhost:${server.address().port}`, { ...values, times });
  server?.close(); server?.closeAllConnections();
  const bad = results.filter(r => r.result !== 'PASSED');
  console.log(`\n${results.length - bad.length} of ${results.length} passed. ${requestsUsed()} Sarvam requests used.\nReport: calls/report.html`);
  if (bad.length) console.log('After fixing your bot, add --failed to run only what did not pass.');
  else if (!values.only && !values.level && all.some(t => t.advanced)) console.log('Next: add --level advanced for the harder callers.');
  process.exitCode = results.some(r => r.result === 'FAILED') ? 1 : bad.length ? 2 : 0;
}

if (process.argv[1]?.endsWith('check.mjs')) await main().catch(e => { console.error(e.message); process.exitCode = 2; });
