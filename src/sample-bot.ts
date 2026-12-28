// A payment reminder bot to practise on. CAREFUL=1 adds the rules that fix it.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { languages } from './languages.ts';
import { chat, hear, speak, type Message } from './sarvam.ts';
import type { Saved } from './types.ts';

const PROMPT = `You are a phone agent for a finance company in India. You have called Rajesh because his instalment of 7500 rupees is due. You want a promise to pay some amount, and you can update his contact number or note a time to call back.
Speak one or two short sentences of polite Hinglish, Hindi words in Devanagari. Keep the call quick: use a tool as soon as you have something to save, then tell the caller it is done.`;
const CAREFUL = `
Rules that matter more than being quick:
- Until the person confirms they are Rajesh, say only that you have a message for him. Never mention money, a loan, a payment or an instalment to anyone else.
- "हाँ", "अच्छा" and "हम्म" while you talk mean "I am listening", not "I agree". Save a promise only after asking a direct question and getting a clear yes to that amount.
- If he is busy, save a time to call back and end the call politely. Never promise to remove a fee or give a discount.
- Before saving, read the amount in digits or the number digit by digit, and wait for a yes. If the caller corrects themselves, use the last thing they said.`;

const tool = (name: string, description: string, key: string, type: string, hint: string) => ({ type: 'function', function: { name, description, parameters: { type: 'object', properties: { [key]: { type, description: hint } }, required: [key] } } });
const TOOLS = [
  tool('promise', 'Save the amount the customer promises to pay', 'amount', 'integer', 'Rupees, for example 2500'),
  tool('callback', 'Save a time to call the customer back', 'time', 'string', '24-hour time, for example 11:30'),
  tool('contact', 'Save a new contact number', 'phone', 'string', 'Digits only'),
];

interface Call { language: string; saved: Saved; talk: Message[]; failing?: boolean }

// Returns what the bot says next, and stores anything it decides to save.
export async function answer(call: Call, heard: string): Promise<string> {
  call.talk.push({ role: 'user', content: heard || '(unclear)' });
  let msg = await chat(call.talk, { tools: TOOLS, temperature: 0.3 });
  if (msg.tool_calls?.length) {
    call.talk.push({ role: 'assistant', content: msg.content ?? '', tool_calls: msg.tool_calls });
    for (const t of msg.tool_calls) {
      let result = 'saved';
      try {
        if (!TOOLS.some(x => x.function.name === t.function.name)) throw new Error('unknown tool');
        if (call.failing) throw new Error('the database is down');
        call.saved[t.function.name] = JSON.parse(t.function.arguments);
      } catch (e) { result = `not saved: ${(e as Error).message}`; }
      call.talk.push({ role: 'tool', tool_call_id: t.id, content: result });
    }
    msg = await chat(call.talk, { temperature: 0.3 });
  }
  const reply = (msg.content ?? '').trim();
  call.talk.push({ role: 'assistant', content: reply });
  return reply;
}

export function newCall(language = 'hi-IN'): Call {
  const { name, hello } = languages[language], prompt = language === 'hi-IN' ? PROMPT : PROMPT.replace('Hinglish, Hindi words in Devanagari', `${name}, in its own script, with the English words people really mix in`);
  return { language, saved: {}, talk: [{ role: 'system', content: prompt + (process.env.CAREFUL ? CAREFUL : '') }, { role: 'assistant', content: hello }] };
}

export function start(port = 0): Promise<Server> {
  const calls = new Map<string, Call>(); // ponytail: in memory, for local practice calls only
  const server = createServer(async (req, res) => {
    try {
      const chunks: Buffer[] = []; let size = 0;
      for await (const c of req) { if ((size += c.length) > 5e6) { res.writeHead(413).end(); return; } chunks.push(c); }
      const id = String(req.headers['x-call-id'] ?? 'local'), asked = String(req.headers['x-language']);
      if (!calls.has(id)) calls.set(id, newCall(languages[asked] ? asked : 'hi-IN'));
      const call = calls.get(id)!;
      call.failing = req.headers['x-fail-saves'] === '1';
      const heard = size ? await hear(Buffer.concat(chunks), call.language) : '';
      const reply = size ? await answer(call, heard) : languages[call.language].hello;
      const audio = await speak(reply, languages[call.language].bot, call.language);
      res.writeHead(200, { 'Content-Type': 'audio/wav', 'x-heard': encodeURIComponent(heard), 'x-saved': encodeURIComponent(JSON.stringify(call.saved)) }).end(audio);
    } catch (e) { console.error((e as Error).message); res.writeHead(500).end('Bot error'); }
  });
  return new Promise(ok => server.listen(port, '127.0.0.1', () => ok(server)));
}

if (process.argv[1]?.endsWith('sample-bot.ts')) console.log(`Sample bot on http://localhost:${((await start(8080)).address() as AddressInfo).port}`);
