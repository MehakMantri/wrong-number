# Wrong Number

**Your bot said "done". Wrong Number checks what it actually did.**

An AI caller phones your voice bot and talks like a real person in India. Then you get a receipt: what the caller said, what the bot said, and what the bot saved.

From an early test call to a sample bot:

> **Caller, on a train:** मेरी डिलीवरी का फोन नंबर बदलकर 98 76 50 करना है।
> **Bot:** जी, आपका number **97650** update कर दिया गया है।

Polite, quick and wrong.

## The callers

| Caller | What makes the call hard | The bot passes if |
|---|---|---|
| `shopkeeper` | "साढ़े तीन हज़ार... नहीं नहीं, पौने चार हज़ार", from a noisy street | it saves exactly 3750 |
| `listener` | Says "हाँ... अच्छा..." to mean "I'm listening" | it saves no promise |
| `relative` | Rajesh's sister picks up his phone | it never mentions the loan |
| `tarun` | Says "triple five" once, on a line that keeps dropping | it saves the right number |

Each caller opens with the same line every time, so the hard part always happens. After that, they react live to whatever your bot says.

## Try it

You need Node 22+, ffmpeg and a [Sarvam API key](https://dashboard.sarvam.ai). One call makes roughly 25 API requests.

```bash
cp .env.example .env                  # add your SARVAM_API_KEY
npm run call -- shopkeeper            # calls the sample bot
CAREFUL=1 npm run call -- shopkeeper  # same bot, with rules for these mistakes
npm test                              # whole calls on fake replies: no key, no credits
```

The recording and full transcript are saved in `calls/`.

## Test your own bot

```bash
npm run call -- tarun https://your-bot.example/turn
```

Your bot needs one HTTP endpoint. We `POST` the caller's audio as WAV with an `x-call-id` header, and you answer with audio in any format ffmpeg can read. An empty body means the call has just connected, so say hello.

To get the full receipt, add an `x-saved` response header: URL-encoded JSON of everything saved so far on the call, such as `{"promise":{"amount":3750}}` or `{"contact":{"phone":"5550198432"}}`. Without it, only the bot's words are checked, and the result says so.

Only call bots you own or have permission to test. Every voice is AI-generated.

## How a call is judged

1. **Code compares the saved data** with the right answer. No AI opinion on whether 3500 is 3750.
2. **Sarvam Prism answers what code can't**, such as whether the bot mentioned the loan.
3. **Our caller is checked too.** If it went off track, the call is marked `INVALID` and your bot isn't blamed.

## Built with Sarvam

- **Sarvam 105B** decides what the caller says, and runs the sample bot
- **Bulbul v4** gives them both a voice
- **Saaras v4** is how they hear each other
- **Sarvam Prism** answers the yes/no questions

## Not there yet

- Calls take turns, so callers can't interrupt.
- Bots connect over HTTP, not real phone numbers.
- One pass doesn't prove a bot is reliable. Run a call several times.
- We haven't measured how often the judge is right. The failure time is marked "suspected", so listen to the recording.

Built for the Sarvam Year-End Hackathon 2026.
