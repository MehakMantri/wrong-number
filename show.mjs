// Usage: npm run show -- <call id>   Puts one finished call from calls/ on the web page in docs/.
import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { RATE, toPcm } from './audio.mjs';

const BARS = 160;

export function peaks(pcm, bars = BARS) {
  const samples = pcm.length >> 1, size = Math.max(1, Math.floor(samples / bars)), out = [];
  for (let b = 0; b < bars; b++) {
    let sum = 0;
    for (let i = b * size; i < Math.min((b + 1) * size, samples); i++) sum += pcm.readInt16LE(i * 2) ** 2;
    out.push(Math.sqrt(sum / size));
  }
  const max = Math.max(...out) || 1;
  return out.map(v => +(v / max).toFixed(2));
}

export async function show(id) {
  if (!/^[\w-]+$/.test(id ?? '')) throw new Error('Usage: npm run show -- <call id>, for example shopkeeper-1798205889036');
  const report = JSON.parse(await readFile(`calls/${id}.json`, 'utf8'));
  if (report.error || !['PASSED', 'FAILED'].includes(report.result)) throw new Error(`Call ${id} has no clear result, so it can't be shown.`);
  await mkdir('docs/calls', { recursive: true });
  const pcm = toPcm(await readFile(`calls/${id}.wav`));
  const mp3 = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', `calls/${id}.wav`, '-b:a', '64k', `docs/calls/${id}.mp3`]);
  if (mp3.error || mp3.status) throw mp3.error ?? new Error(`ffmpeg: ${mp3.stderr}`);
  const { about, line, result, failure, saw_saved_data, turns } = report;
  const page = { id, room: report.test, digits: report.digits, title: report.title ?? about, line, result, failure, saw_saved_data, seconds: pcm.length / 2 / RATE, peaks: peaks(pcm), turns: turns.map(({ who, start, text, en }) => ({ who, start, text, en })) };
  await writeFile(`docs/calls/${id}.json`, JSON.stringify(page));
  const list = JSON.parse(await readFile('docs/calls/index.json', 'utf8').catch(() => '[]')).filter(c => c.id !== id);
  await writeFile('docs/calls/index.json', JSON.stringify([...list.filter(c => c.room !== report.test), { id, title: page.title, room: report.test }], null, 2) + '\n');
}

if (process.argv[1]?.endsWith('show.mjs')) await show(process.argv[2]).then(() => console.log('Added to docs/'), e => { console.error(e.message); process.exitCode = 1; });
