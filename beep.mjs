// Usage: npm run beep -- clip.m4a hi-IN
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { basename, parse, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isEnglish, play } from './game.mjs';

export async function transcribe(path, language) {
  const form = new FormData();
  form.set('model', 'saaras:v4');
  form.set('mode', 'codemix');
  form.set('language_code', language);
  form.set('timestamp_granularity', 'word');
  form.set('file', new Blob([await readFile(path)]), basename(path));
  const res = await fetch('https://api.sarvam.ai/speech-to-text', {
    method: 'POST',
    headers: { 'api-subscription-key': process.env.SARVAM_API_KEY },
    body: form,
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`Saaras ${res.status}: ${await res.text()}`);
  return (await res.json()).words ?? [];
}

// Mutes each [start, end] and lays a 1 kHz tone over it.
export function render(input, output, spans) {
  const during = spans.map(([a, b]) => `between(t,${a},${b})`).join('+') || '0';
  const filter = `[0:a]aresample=44100,volume=0:enable='${during}'[voice];`
    + `aevalsrc='0.2*sin(2*PI*1000*t)*(${during})':s=44100[tone];`
    + '[voice][tone]amix=inputs=2:duration=first:normalize=0';
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', input, '-filter_complex', filter, '-ac', '1', output]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [clip, language = 'hi-IN'] = process.argv.slice(2);
  if (!clip || !process.env.SARVAM_API_KEY) {
    console.error('Usage: npm run beep -- <clip under 30s> [hi-IN]   (needs SARVAM_API_KEY in .env)');
    process.exit(1);
  }
  const words = await transcribe(clip, language);
  const { score, beeps, out } = play(words);
  const { dir, name } = parse(clip);
  const output = join(dir, `${name}.beeped.wav`);
  render(clip, output, beeps.filter(w => w.start != null && w.end != null).map(w => [w.start, w.end]));
  console.log(words.map(w => (isEnglish(w.text) ? `[BEEP:${w.text}]` : w.text)).join(' '));
  console.log(`${out ? 'OUT!' : 'Survived!'} Score ${score}, beeps ${beeps.length}. Replay: ${output}`);
}
