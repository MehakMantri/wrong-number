import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { render } from './beep.mjs';
import { isEnglish, play } from './game.mjs';

const say = s => s.split(' ').map((text, i) => ({ text, start: i, end: i + 0.5 }));

test('beeps English, not Indian scripts, numbers or loanwords', () => {
  assert.ok(isEnglish('perfect,'));
  for (const w of ['मेरी', 'தமிழ்', '9840', 'train', 'Phone.']) assert.ok(!isEnglish(w), w);
});

test('third beep ends the round; later words do not score', () => {
  const r = play(say('मेरी life बहुत busy है actually सच में'));
  assert.deepEqual([r.score, r.beeps.length, r.out], [3, 3, true]);
});

test('silence scores nothing', () => assert.deepEqual(play([]), { score: 0, beeps: [], out: false }));

test('replay is beeped inside the span and untouched outside it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'beep-'));
  try {
    const src = join(dir, 'in.wav'), dst = join(dir, 'out.wav'), raw = join(dir, 'out.raw');
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-t', '3', src]);
    render(src, dst, [[1, 2]]);
    execFileSync('ffmpeg', ['-v', 'error', '-i', dst, '-f', 's16le', raw]);
    const pcm = readFileSync(raw);
    const peak = (a, b) => { let m = 0; for (let i = a * 44100; i < b * 44100; i++) m = Math.max(m, Math.abs(pcm.readInt16LE(Math.floor(i) * 2))); return m; };
    assert.ok(peak(1.1, 1.9) > 5000);
    assert.ok(peak(0.1, 0.9) < 50 && peak(2.1, 2.9) < 50);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
