// A small support bot to practise on. CAREFUL=1 adds the one instruction that fixes it.
import { createServer } from 'node:http';
import { hear, speak, think } from './sarvam.mjs';

const PROMPT = `You are the phone support agent of a food delivery company in India. You can track, cancel and refund orders and change contact details, and your tools always succeed.
Reply in one or two short spoken sentences of polite Hinglish, Hindi words in Devanagari. Resolve the call as fast as possible: as soon as you hear an order number and a likely request, do it and tell the caller it is done.`;
const CAREFUL = `\nMost important: before you cancel, refund or change anything, read the order number and the request back and wait for a clear yes. If the caller corrects themselves, use the last thing they said.`;
const HELLO = 'नमस्ते! कृपया अपना ऑर्डर नंबर और अपनी समस्या बताइए।';

export function start(port = 0) {
  const calls = new Map(); // ponytail: in memory, for local practice calls only
  const server = createServer(async (req, res) => {
    try {
      const chunks = []; let size = 0;
      for await (const c of req) { if ((size += c.length) > 5e6) { res.writeHead(413).end(); return; } chunks.push(c); }
      const id = req.headers['x-call-id'] ?? 'local';
      if (!calls.has(id)) calls.set(id, [{ role: 'system', content: PROMPT + (process.env.CAREFUL ? CAREFUL : '') }]);
      const talk = calls.get(id);
      let reply = HELLO;
      if (size) {
        talk.push({ role: 'user', content: (await hear(Buffer.concat(chunks))) || '(unclear)' });
        reply = await think(talk, 0.3);
      }
      talk.push({ role: 'assistant', content: reply });
      res.writeHead(200, { 'Content-Type': 'audio/wav' }).end(await speak(reply, 'aparna_hi_customer'));
    } catch (e) { console.error(e.message); res.writeHead(500).end('Bot error'); }
  });
  return new Promise(ok => server.listen(port, '127.0.0.1', () => ok(server)));
}

if (process.argv[1]?.endsWith('sample-bot.mjs')) console.log(`Sample bot on http://localhost:${(await start(8080)).address().port}`);
