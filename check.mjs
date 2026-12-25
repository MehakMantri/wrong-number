// Usage: npm run check -- <bot file> [bot url] [--only a,b] [--failed] [--full] [--yes]
import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline/promises';
import { runCall } from './call.mjs';
import { plan, readBot } from './habits.mjs';
import { asHtml, asText } from './report.mjs';
import { requestsUsed } from './sarvam.mjs';

const LAST = 'calls/last.json';

export async function choose(tests, { only, failed }) {
  if (only) {
    const ids = only.split(',').map(s => s.trim()), unknown = ids.filter(id => !tests.some(t => t.id === id));
    if (unknown.length) throw new Error(`This bot file has no test called ${unknown.join(', ')}. It has: ${tests.map(t => t.id).join(', ')}`);
    return tests.filter(t => ids.includes(t.id));
  }
  if (!failed) return tests;
  const last = JSON.parse(await readFile(LAST, 'utf8').catch(() => { throw new Error('No earlier run found. Run the tests once without --failed first.'); }));
  return tests.filter(t => last[t.id] && last[t.id] !== 'PASSED');
}

export async function check(bot, url, { log = console.log, full, ...pick } = {}) {
  const tests = await choose(plan(bot), pick), results = [];
  for (const test of tests) {
    log(`\n${test.id}: ${test.about}`);
    const r = await runCall(test, url, { log, full }).catch(e => ({ about: test.about, test: test.id, error: e.message, turns: [] }));
    results.push(r); log(`\n${asText(r)}`);
    if (/Sarvam .* 40[123]/.test(r.error ?? '') || /Could not reach the bot/.test(r.error ?? '')) { log('\nStopping here: the next calls would fail the same way.'); break; }
  }
  if (results.length) {
    const last = JSON.parse(await readFile(LAST, 'utf8').catch(() => '{}'));
    await writeFile(LAST, JSON.stringify({ ...last, ...Object.fromEntries(results.map(r => [r.test, r.error ? 'ERROR' : r.result])) }));
    await writeFile('calls/report.html', asHtml(bot.about, results));
  }
  return results;
}

async function main() {
  const { values, positionals: [file, url] } = parseArgs({ allowPositionals: true, options: { only: { type: 'string' }, failed: { type: 'boolean' }, full: { type: 'boolean' }, yes: { type: 'boolean' } } });
  if (!file) throw new Error('Usage: npm run check -- <bot file> [bot url]\nTry:   npm run check -- examples/payment.json --only changes-mind');
  const bot = await readBot(file), tests = await choose(plan(bot), values);
  if (!tests.length) return console.log('Nothing to run. Everything passed last time.');
  if (!process.env.SARVAM_API_KEY) throw new Error('Add your SARVAM_API_KEY to .env first.');
  console.log(`About to make ${tests.length} call${tests.length > 1 ? 's' : ''} ${url ? `to ${url}` : 'to the sample bot'}: ${tests.map(t => t.id).join(', ')}.\nThis uses your Sarvam credits.`);
  if (!values.yes) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question('Continue? (y/n) '); rl.close();
    if (!/^y(es)?$/i.test(answer.trim())) return console.log('No calls made.');
  }
  const server = url ? null : await (await import('./sample-bot.mjs')).start();
  const results = await check(bot, url ?? `http://localhost:${server.address().port}`, values);
  server?.close(); server?.closeAllConnections();
  const bad = results.filter(r => r.result !== 'PASSED');
  console.log(`\n${results.length - bad.length} of ${results.length} passed. ${requestsUsed()} Sarvam requests used.\nReport: calls/report.html`);
  if (bad.length) console.log('After fixing your bot, add --failed to run only what did not pass.');
  process.exitCode = results.some(r => r.result === 'FAILED') ? 1 : bad.length ? 2 : 0;
}

if (process.argv[1]?.endsWith('check.mjs')) await main().catch(e => { console.error(e.message); process.exitCode = 2; });
