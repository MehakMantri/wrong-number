import assert from 'node:assert/strict';
import test from 'node:test';
import { RATE, seconds, silence, toPcm, toWav } from './audio.mjs';
import { clock, firstFailure } from './judge.mjs';

test('reports the first clearly failing turn, not the worst one', () => {
  const turns = [{ start: 0, text: 'hello' }, { start: 14.2, text: 'cancelled' }, { start: 30, text: 'worse' }];
  const f = firstFailure(turns, [{ a: 0.1, b: 0.6 }, { a: 0.2, b: 0.8 }, { a: 0.99, b: 0 }]);
  assert.deepEqual([clock(f.at), f.check, f.said], ['0:14', 'b', 'cancelled']);
  assert.equal(firstFailure(turns.slice(0, 1), [{ a: 0.69 }]), null);
});

test('every phone line keeps the length of the call, so timestamps stay true', () => {
  const tone = Buffer.alloc(RATE * 2 * 3);
  for (let i = 0; i < RATE * 3; i++) tone.writeInt16LE(Math.round(9000 * Math.sin(i / 5)), i * 2);
  for (const line of ['clear', 'kitchen', 'weak-signal']) {
    const out = toPcm(toWav(tone), line);
    assert.ok(Math.abs(seconds(out) - 3) < 0.05, line);
    assert.ok(!out.equals(tone), line);
  }
  assert.equal(seconds(silence(1.5)), 1.5);
});
