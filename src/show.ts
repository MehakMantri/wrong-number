// Usage: npm run show -- <call id>   Puts one finished call from calls/ on the web page in docs/. Read its English captions first: they are machine translations.
//        npm run show -- tests       Rewrites the list of tests on the page from habits.js and examples/.
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { RATE, toPcm } from './audio.ts';
import { habits, readBot } from './habits.ts';
import { caption } from './sarvam.ts';
import type { Report } from './types.ts';

const BARS = 160;

export function peaks(pcm: Buffer, bars = BARS) {
  const samples = pcm.length >> 1, size = Math.max(1, Math.floor(samples / bars)), out: number[] = [];
  for (let b = 0; b < bars; b++) {
    let sum = 0;
    for (let i = b * size; i < Math.min((b + 1) * size, samples); i++) sum += pcm.readInt16LE(i * 2) ** 2;
    out.push(Math.sqrt(sum / size));
  }
  const max = Math.max(...out) || 1;
  return out.map(v => +(v / max).toFixed(2));
}

export async function show(id: string) {
  if (!/^[\w-]+$/.test(id ?? '')) throw new Error('Usage: npm run show -- <call id>, for example shopkeeper-1798205889036');
  const report: Report & { digits?: unknown; title?: string } = JSON.parse(await readFile(`calls/${id}.json`, 'utf8'));
  if (report.error || !['PASSED', 'FAILED'].includes(report.result ?? '')) throw new Error(`Call ${id} has no clear result, so it can't be shown.`);
  await caption(report.turns, report.language);
  await mkdir('docs/calls', { recursive: true });
  const pcm = toPcm(await readFile(`calls/${id}.wav`));
  const mp3 = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', `calls/${id}.wav`, '-b:a', '64k', `docs/calls/${id}.mp3`]);
  if (mp3.error || mp3.status) throw mp3.error ?? new Error(`ffmpeg: ${mp3.stderr}`);
  const { about, line, result, failure, saw_saved_data, turns } = report;
  const page = { id, room: report.test, digits: report.digits, title: report.title ?? about, line, language: report.language, result, failure, saw_saved_data, seconds: pcm.length / 2 / RATE, peaks: peaks(pcm), turns: turns.map(({ who, start, text, en }) => ({ who, start, text, en })) };
  await writeFile(`docs/calls/${id}.json`, JSON.stringify(page));
  const list: { id: string; title: string; room: string }[] = JSON.parse(await readFile('docs/calls/index.json', 'utf8').catch(() => '[]')).filter((c: { id: string }) => c.id !== id);
  await writeFile('docs/calls/index.json', JSON.stringify([...list.filter(c => c.room !== report.test), { id, title: page.title, room: report.test }], null, 2) + '\n');
}

const at = (f: string) => new URL(`../${f}`, import.meta.url);
export async function tests() {
  const list = async (f: string) => Object.entries((await readBot(at(`examples/${f}.json`))).tests ?? {}).map(([id, { opening, en, language, expect }]) => [id, { opening: opening.replaceAll(' |', ''), en: en?.replaceAll(' |', ''), language, expect }]);
  const bots: Record<string, object> = {}; for (const f of ['payment', 'delivery', 'clinic', 'insurance', 'shop', 'neighbours']) bots[f] = Object.fromEntries(await list(f));
  return { callers: Object.fromEntries(Object.entries(habits).map(([id, { about, fails, advanced }]) => [id, { about, fails, advanced }])), bots };
}

if (process.argv[1]?.endsWith('show.ts')) await (process.argv[2] === 'tests' ? tests().then(t => writeFile(at('docs/tests.json'), JSON.stringify(t, null, 1) + '\n')) : show(process.argv[2])).then(() => console.log('Added to docs/'), e => { console.error(e.message); process.exitCode = 1; });
