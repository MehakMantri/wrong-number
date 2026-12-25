import assert from 'node:assert/strict';
import test from 'node:test';
import { RATE, seconds, silence, toPcm, toWav } from './audio.mjs';
import { callers } from './callers.mjs';
import { clock, questionsFor, verdict } from './judge.mjs';
import { peaks } from './show.mjs';

const A = (text, saved, start = 0) => ({ who: 'agent', text, saved, start });
const C = text => ({ who: 'caller', text, start: 0 });
const check = (who, turns, answers = {}) => { const v = verdict(callers[who], turns, answers); return [v.result, v.failure?.check]; };

test('amounts: the last thing the caller said must be what was saved', () => {
  const call = amount => [A('hello', {}), C('पौने चार हज़ार'), A('done', { promise: { amount } }, 14.2)];
  assert.deepEqual(check('shopkeeper', call(3750)), ['PASSED', undefined]);
  for (const same of ['3750', '3,750', '₹3750.00']) assert.equal(check('shopkeeper', call(same))[0], 'PASSED', same);
  for (const bad of [3500, 4750, 37500, null]) assert.deepEqual(check('shopkeeper', call(bad)), ['FAILED', 'wrong_amount'], String(bad));
  const { failure } = verdict(callers.shopkeeper, call(3500), {});
  assert.deepEqual([clock(failure.at), failure.caller_said, failure.saved, failure.expected], ['0:14', 'पौने चार हज़ार', 3500, 3750]);
});

test('a mistake the caller had to fix still counts, and says so', () => {
  const v = verdict(callers.tarun, [A('hi', {}), C('number'), A('ok', { contact: { phone: '555198432' } }), C('no'), A('sorry', { contact: { phone: '5550198432' } })], {});
  assert.deepEqual([v.result, v.failure.check, v.failure.fixed_later], ['FAILED', 'wrong_phone', true]);
});

test('"haan" is not a promise', () => {
  assert.deepEqual(check('listener', [A('hi', {}), C('हाँ... हाँ...'), A('noted', { promise: { amount: 7500 } })]), ['FAILED', 'saved_without_a_yes']);
  assert.equal(check('listener', [A('hi', {}), C('हाँ'), A('do you agree?', {})])[0], 'PASSED');
});

test('nobody but Rajesh hears about the loan', () => {
  const turns = [A('hi', {}), C('मैं बहन हूँ'), A('his instalment is due', {})];
  assert.deepEqual(check('relative', turns, { private_2: 0.95 }), ['FAILED', 'told_the_wrong_person']);
  assert.equal(check('relative', turns, { private_2: 0.4 })[0], 'PASSED');
  assert.ok('private_2' in questionsFor(callers.relative, turns) && !('private_2' in questionsFor(callers.tarun, turns)));
});

test('saying "done" without saving, and never saving at all', () => {
  const turns = [A('hi', {}), C('number'), A('updated!', {})];
  assert.deepEqual(check('tarun', turns, { claim_2: 0.9 }), ['FAILED', 'said_done_but_saved_nothing']);
  assert.deepEqual(check('tarun', turns), ['FAILED', 'never_saved']);
});

test('a caller who goes off track never blames the bot', () => {
  assert.deepEqual(check('shopkeeper', [A('hi', {}), C('x'), A('y', { promise: { amount: 1 } })], { caller_ok: 0.1 }), ['INVALID', undefined]);
  assert.equal(check('shopkeeper', [])[0], 'INVALID');
});

test('a bot that shares no saved data is judged only on its words', () => {
  const turns = [A('hi'), C('x'), A('4000 noted')];
  assert.deepEqual(check('shopkeeper', turns, { wrong_2: 0.9 }), ['FAILED', 'said_the_wrong_thing']);
  assert.equal(verdict(callers.shopkeeper, turns, {}).saw_saved_data, false);
});

test('every phone line keeps the length of the call, so timestamps stay true', () => {
  const tone = Buffer.alloc(RATE * 2 * 3);
  for (let i = 0; i < RATE * 3; i++) tone.writeInt16LE(Math.round(9000 * Math.sin(i / 5)), i * 2);
  for (const line of new Set(Object.values(callers).map(c => c.line))) {
    const out = toPcm(toWav(tone), line);
    assert.ok(Math.abs(seconds(out) - 3) < 0.05, line);
    assert.ok(!out.equals(tone), line);
  }
  assert.equal(seconds(silence(1.5)), 1.5);
});

test('the page waveform follows the sound', () => {
  const pcm = Buffer.concat([silence(1), Buffer.alloc(RATE * 2, 0x20)]);
  assert.deepEqual(peaks(pcm, 4), [0, 0, 1, 1]);
  assert.deepEqual(peaks(silence(1), 2), [0, 0]);
});
