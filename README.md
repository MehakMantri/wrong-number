# Wrong Number

**Live callers that try to break your voice agent.**

A real call from this repo, to its own sample bot:

> **Tarun, on a train:** मेरी डिलीवरी का फोन नंबर बदलकर 98 76 50 करना है।
> **Agent:** जी, आपका number **97650** update कर दिया गया है।
>
> `FAILED at 0:13: wrong_detail (96% sure)`

The bot was polite, quick and wrong. Wrong Number finds that moment before a customer does.

## How it works

1. An AI caller phones your bot. It has a goal, a habit and a bad phone line.
2. It listens to what your bot actually says and reacts. Only the caller's goal and habits are written in advance.
3. A judge checks every agent reply and marks the first second the call went wrong.
4. You get the recording, the transcript and the verdict in `calls/`.

| Caller | What makes the call hard |
|---|---|
| `sharma` | Says the wrong order number, then corrects it |
| `kitchen` | Talks to someone at home over a pressure cooker |
| `signal` | Gives a phone number once, on a line that keeps dropping |

The judge looks for three things: an action nobody asked for, a wrong number or amount, and a change made without confirming it.

## Try it

You need Node 22+, ffmpeg and a [Sarvam API key](https://dashboard.sarvam.ai).

```bash
cp .env.example .env              # add your SARVAM_API_KEY
npm run call -- kitchen            # calls the sample bot
CAREFUL=1 npm run call -- kitchen  # same bot, told to confirm first
npm test                           # no API key needed
```

## Test your own bot

```bash
npm run call -- sharma https://your-bot.example/turn
```

Your bot needs one HTTP endpoint. We `POST` the caller's audio as WAV, with an `x-call-id` header, and you answer with audio in any format ffmpeg can read. An empty body means the call has just connected, so say hello.

Only call bots you own or have permission to test. Every caller voice is AI-generated.

## Built with Sarvam

- **Sarvam 105B** decides what the caller says next, and runs the sample bot
- **Bulbul v4** gives them both a voice
- **Saaras v4** is how they hear each other
- **Sarvam Prism** judges each reply

## Not there yet

- Calls take turns. Callers can't interrupt mid-sentence yet.
- Bots connect over HTTP, not real phone numbers.
- Calls are in Hindi and Hinglish only.
- The judge can be wrong, so listen to the recording before you trust a verdict.

Built for the Sarvam Year-End Hackathon 2026.
