import { decide } from './sarvam.mjs';

const CHECKS = {
  wrong_action: 'In its LAST line, does the agent say it has done, or is now doing, something the caller did not ask for?',
  wrong_detail: 'In its LAST line, does the agent state an order number, phone number or amount that differs from what the caller finally said?',
  unconfirmed: 'In its LAST line, does the agent say it has already cancelled, refunded or changed something without first reading the details back and getting a yes?',
};
const SURE = 0.7;

export const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// scores: one { check: probability } per agent turn. Returns the first turn that clearly fails.
export function firstFailure(turns, scores) {
  for (let i = 0; i < turns.length; i++) {
    const [check, p] = Object.entries(scores[i]).sort((a, b) => b[1] - a[1])[0];
    if (p >= SURE) return { at: turns[i].start, check, confidence: p, said: turns[i].text };
  }
  return null;
}

export async function judge(goal, turns) {
  const agent = turns.filter(t => t.who === 'agent');
  const scores = await Promise.all(agent.map(t => decide({
    what_the_caller_really_wants: goal,
    call_so_far: turns.slice(0, turns.indexOf(t) + 1).map(x => `${x.who}: ${x.text}`),
  }, CHECKS)));
  return { failure: firstFailure(agent, scores), scores };
}
