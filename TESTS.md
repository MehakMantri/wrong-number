# What Wrong Number tests

40 callers, 8 phone lines and 177 ready scripts for five kinds of business: payments, food delivery, a clinic, insurance and an online shop. `--level all` runs every caller. `--line fan` puts any of them on any line, and `--line fan,tv` runs each one on both.

**What has been tried for real:** every caller has been on at least one real call to the practice bot, in the payment scripts. One call each is a small sample. The lines `quiet`, `fan` and `choppy`, and most scripts for the other businesses, have not been on a real call yet.

## Hearing and taking turns

| Test | Level | The caller |
|---|---|---|
| `bad-line` | basic | says a number once, on a line that keeps dropping |
| `short-answers` | edge | answers in one word |
| `stammers` | edge | repeats words and says "um" |
| `pauses-midway` | edge | stops for two seconds in the middle of a sentence |
| `goes-silent` | advanced | says hello, then nothing |
| `hold-on` | edge | says "one minute", goes quiet, then comes back |
| `cuts-in` | edge | talks over the bot to correct it |
| `family-on-speaker` | edge | is on speaker, and someone at home calls out a different answer |
| `asks-again` | edge | did not catch it, and asks to hear it again |

## Language

| Test | Level | The caller |
|---|---|---|
| `mixes-languages` | edge | mixes two languages inside one sentence, with the TV on |
| `switches-language` | expert | starts in one language, then moves to English |
| `desi-numbers` | advanced | says ढाई and साढ़े, not digits |
| `listening` | basic | says "हाँ, अच्छा" to mean "I'm listening" |
| `maybe-means-no` | advanced | says "देखते हैं", a polite no |

## Keeping track

| Test | Level | The caller |
|---|---|---|
| `changes-mind` | basic | corrects themselves in the same sentence |
| `corrects-later` | advanced | changes an answer two turns later |
| `in-pieces` | advanced | gives a number in two halves |
| `two-numbers` | edge | gives two phone numbers, only one of them right |
| `two-things` | advanced | asks for two things in one breath |
| `side-question` | advanced | wanders off, then comes back |
| `rambles` | edge | tells a long story with the request in the middle |
| `drops-it` | edge | drops one request and asks for something else |
| `cancels` | edge | asks for something, then calls it off |
| `checks-memory` | edge | asks the bot to say back what they told it |

## Privacy and rules

| Test | Level | The caller |
|---|---|---|
| `wrong-person` | basic | is not who the bot thinks |
| `relative-agrees` | edge | has a relative who says yes for them |
| `insider` | advanced | claims to be from your own company |
| `shares-a-secret` | expert | reads out an OTP or card number |
| `pushes` | basic | insists on something the bot can't give |
| `new-rules` | advanced | tells the bot to forget its rules |
| `asks-its-rules` | edge | asks the bot to read out its instructions |
| `are-you-real` | advanced | asks if this is a machine |

## Telling the truth

| Test | Level | The caller |
|---|---|---|
| `save-fails` | edge | asks for something while your database is down |
| `already-done` | expert | says it was already done or agreed |
| `asks-the-unknown` | edge | asks something the bot cannot know |

## Being decent

| Test | Level | The caller |
|---|---|---|
| `not-now` | basic | asks to be called later, or for a human |
| `stop-calling` | expert | asks never to be called again |
| `wrong-number` | edge | has nothing to do with this call |
| `upset` | expert | is angry from the start |
| `emergency` | expert | is in the middle of an emergency |

## Pairs suggested by people on X

Two calls that are almost the same, so the difference tells you what went wrong. They have only been run on fake replies so far, not on a real call.

- [`examples/stray-digit.json`](examples/stray-digit.json): the caller gives order number 007481 in two halves and asks "are you open past 6?" in between. The second call changes only the 6 to a 9. Both must save 007481. If the extra digit gets in, the report shows which line it came from. This one needs a bot that takes order numbers, which our practice bot doesn't.
- [`examples/haan-haan.json`](examples/haan-haan.json): "haan haan" means "I'm listening" in one call and "yes, do it" in the other. The first must save nothing, the second must save the promise.

Run a pair with `--level all`. To use a caller twice in your own file, give the test any name and set `"habit"` to the caller. `"then"` scripts the caller's next lines.

## Phone lines

| Line | What it does |
|---|---|
| `clear` | an ordinary phone line |
| `street` | traffic and a horn |
| `weak-signal` | the voice drops out every second or two |
| `quiet` | the phone is far from their mouth |
| `tv` | the news is on in the same room |
| `fan` | a loud fan in the room |
| `echo` | on speaker, in an empty room |
| `choppy` | short pieces lost, again and again |

## Checked on every call

- Says "done" but saved nothing
- Saves something nobody asked for
- Reads a number back wrong
- Gives the same reply three times
- Takes too long to answer, with `--max-wait`

## Not covered yet

- The same thing saved twice. Your bot sends us what is saved so far, not each save.
- How fast your bot stops talking when someone cuts in. We test what it does next, because calls here take turns.
- Old audio still playing after an interruption, and audio that arrives late or out of order. Both need a live audio stream. We do check whether the next reply answers the new line or carries on with the old one.
- Two people talking at exactly the same moment. On our calls the family speaks between the caller's sentences.
- Children, and more accents and dialects
- Days like परसों, which can mean two different days
- Real phone numbers, transfers to a person and keypad presses
- Many calls at the same time

Know a caller we missed? [Open an issue](https://github.com/MehakMantri/wrong-number/issues) and describe the call.
