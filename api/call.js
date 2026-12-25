// The "call the bot now" button. Off unless LIVE_CALLS_PER_DAY is set and there is a store to count calls in.
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { runCall } from '../call.mjs';
import { toWav } from '../audio.mjs';
import { plan, readBot } from '../habits.mjs';
import { newCall, reply } from '../sample-bot.mjs';

const PER_VISITOR = 2; // one for the careless bot, one for the fixed bot
const tests = plan(await readBot(new URL('../examples/payment.json', import.meta.url)));
if (process.env.VERCEL) process.chdir(tmpdir()); // the only folder a Vercel function can write to

const limit = () => { const n = Math.floor(Number(process.env.LIVE_CALLS_PER_DAY)); return n > 0 && process.env.SARVAM_API_KEY && process.env.KV_REST_API_URL ? n : 0; };
const today = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10); // the day changes at midnight in India

async function redis(...commands) {
  const res = await fetch(`${process.env.KV_REST_API_URL}/pipeline`, {
    method: 'POST', headers: { Authorization: `Bearer ${process.env.KV_REST_API_TOKEN}` }, body: JSON.stringify(commands), signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`Counter answered ${res.status}`);
  return (await res.json()).map(r => { if (r.error) throw new Error(r.error); return r.result; });
}
const count = async key => Number((await redis(['INCR', key], ['EXPIRE', key, 90000]))[0]);
const no = (status, error) => Response.json({ error }, { status });

export async function GET() {
  const max = limit();
  const used = max ? await redis(['GET', `calls:${today()}`]).then(r => Number(r[0]), () => max) : 0;
  return Response.json({ left: Math.max(0, max - used) }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req) {
  const max = limit(), body = await req.json().catch(() => null), test = tests.find(t => t.id === body?.test);
  if (!max) return no(503, 'Live calls are switched off right now.');
  if (!test) return no(400, 'Pick one of the six callers.');
  // Counted before the call starts. If the counter can't be reached, nobody gets a call.
  try {
    const visitor = createHash('sha256').update(`${today()} ${req.headers.get('x-real-ip')}`).digest('hex').slice(0, 24);
    if (await count(`visitor:${visitor}`) > PER_VISITOR) return no(429, 'You have used your live calls for today. Come back tomorrow, or run it on your own key.');
    if (await count(`calls:${today()}`) > max) return no(429, 'Today\'s live calls are used up. Come back tomorrow, or run it on your own key.');
  } catch (e) { console.error(e.message); return no(503, 'Live calls are not available right now.'); }

  const call = newCall(body.careful === true), encoder = new TextEncoder();
  let gone = false;
  return new Response(new ReadableStream({
    async start(out) {
      const send = event => { if (!gone) out.enqueue(encoder.encode(JSON.stringify(event) + '\n')); };
      const onTurn = ({ who, start, text }, pcm) => {
        if (gone) throw new Error('The visitor left'); // stop paying for a call nobody hears
        send({ who, start, text, audio: toWav(pcm).toString('base64') });
      };
      try {
        const { result, failure } = await runCall(test, wav => reply(call, wav), { log: () => {}, onTurn });
        send({ result, failure });
      } catch (e) { console.error(e.message); send({ error: 'The line dropped. That was our side, not the bot.' }); }
      if (!gone) out.close();
    },
    cancel() { gone = true; },
  }), { headers: { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' } });
}
