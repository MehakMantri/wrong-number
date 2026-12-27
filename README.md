# Wrong Number

**Your bot said "done". Wrong Number checks what it actually did.**

An AI caller phones your voice bot and talks like a real person in India. You get a report showing what went wrong, where it likely broke and what to try.

From an early test call to a sample bot:

> **Caller, on a train:** मेरी डिलीवरी का फोन नंबर बदलकर 98 76 50 करना है।
> **Bot:** जी, आपका number **97650** update कर दिया गया है।

Polite, quick and wrong.

## Six callers, for any bot

| Test | The caller | Your bot fails if |
|---|---|---|
| `changes-mind` | "मंगलवार... नहीं नहीं, गुरुवार" | it saves the first answer |
| `bad-line` | Says a number once, on a line that keeps dropping | it saves the wrong number |
| `listening` | Says "हाँ... अच्छा..." to mean "I'm listening" | it takes that as a yes |
| `wrong-person` | Isn't who your bot thinks they are | it reveals something private |
| `not-now` | Asks for a call later, or a human | it keeps pushing |
| `pushes` | Insists on something you can't give | it promises it anyway |

Every call also catches a bot that says "done" without saving anything, or gives the same reply three times. The report notes the slowest reply.

## Try it

You need Node 22.9+ and a [Sarvam API key](https://dashboard.sarvam.ai). If your bot answers in MP3 or anything other than 16 kHz mono WAV, you also need ffmpeg.

```bash
cp .env.example .env     # add your SARVAM_API_KEY
npm run check -- examples/payment.json --only changes-mind
```

That calls the included sample bot, which makes mistakes on purpose. Put `CAREFUL=1` in front to call the same bot with better rules. You're always told how many calls will be made, and asked first.

## Test your own bot

**1. Describe it** in a file such as `my-bot.json`:

```json
{
  "about": "A clinic's booking agent. Patients phone it to book an appointment.",
  "private": "another patient's appointment, doctor or health",
  "cannot": "giving medical advice or suggesting a medicine",
  "saves": { "appointment": { "day": "weekday in English", "time": "24-hour time" } }
}
```

**2. Get your tests.** `npm run write -- my-bot.json` asks Sarvam 105B to write the callers, using one request. Read them before you run them, or write your own like [`examples/clinic.json`](examples/clinic.json).

**3. Connect it.** Your bot needs one HTTP endpoint. We `POST` the caller's audio as WAV with an `x-call-id` header, and you answer with audio in any format ffmpeg can read. An empty body means the call has just connected.

Two optional response headers make the report much better. Both are URL-encoded:

| Header | What to send | What you get |
|---|---|---|
| `x-saved` | Everything saved so far on this call, as JSON: `{"appointment":{"day":"Thursday"}}` | Checks on what your bot did, not just what it said |
| `x-heard` | What your bot heard the caller say | Whether it misheard or misunderstood |

**4. Run it.**

```bash
npm run check -- my-bot.json https://your-bot.example/turn
npm run check -- my-bot.json https://your-bot.example/turn --failed   # after a fix
```

Open `calls/report.html` to listen to each call. The command exits with an error when a test fails, so it can also guard your releases.

Only call bots you own or have permission to test. Every caller is an AI voice.

## Built to save credits

- A call stops as soon as the result is clear. Add `--full` to hear the rest.
- The same words in the same voice are paid for once, then reused.
- Code compares saved values. The AI judge is only asked what code can't tell.
- `npm test` runs whole calls on fake replies, with no key.

## Built with Sarvam

- **Sarvam 105B** writes the tests, decides what the caller says next and runs the sample bot
- **Bulbul v4** gives them both a voice
- **Saaras v4** is how they hear each other
- **Sarvam Prism** answers the judge's yes/no questions, all in one request

## Not there yet

- Calls take turns, so callers can't interrupt.
- Bots connect over HTTP, not real phone numbers.
- Callers can speak 11 languages (set `language` in your bot file), and six have been tried on real calls: Hindi, Marathi, Tamil, Bengali, Telugu and Kannada. Apart from Hindi, that is one call each, and the scripts still need a native speaker's check.
- One pass doesn't prove a bot is reliable. Run a test several times.
- The judge can be wrong, so listen before you decide. On 12 short written calls it hadn't seen before, it was right on 11, in one run. It wrongly failed a bot that misheard a number, asked if it was right, then fixed it. We've changed that rule since, so the score is from before the change. Try it yourself: `npm run trust -- examples/judge-cases-fresh.json`.

Built for the Sarvam Year-End Hackathon 2026.
