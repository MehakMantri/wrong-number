# Bolke Dikha

**Talk in your mother tongue for 30 seconds. Every English word gets beeped. Three beeps and you're out.**

> You: "Meri Hindi perfect hai."
> Beep Babu: "Meri Hindi **BEEEEP** hai."

Many of us can't finish a sentence in our own language without borrowing English. Beep Babu, a very dramatic censor officer, turns getting those words back into a game.

Built for the Sarvam Year-End Hackathon, December 2026.

## How the game will work

1. Draw a card, such as "Explain your job to your Nani".
2. Talk for up to 30 seconds.
3. Watch the replay in your own voice, with the English beeped out.
4. Score one point for every clean word before the third beep.
5. Revenge round: learn everyday words for the ones you missed, then use them.
6. Send a friend the same card and dare them to beat you.

Common words like "train" and "phone" are allowed. English isn't bad; this is about finding your own words again.

## Status: day 1

Working on the core: a command-line script that sends a clip to Saaras, finds the English words, scores the round and writes a beeped replay. The scoring and beeping have tests. Tuning on real voices and the web game come next.

## Sarvam products

- **Saaras v4** (in the code): `codemix` mode writes English words in Latin script, and word timestamps say where to beep.
- **Sarvam 105B** (planned): everyday alternatives and revenge cards.
- **Bulbul** (planned): Beep Babu's voice.

## Run it

You need Node 22+, [ffmpeg](https://ffmpeg.org) and a Sarvam API key.

```sh
cp .env.example .env   # then add your key
npm run beep -- clip.m4a hi-IN
npm test
```
