export const MAX_BEEPS = 3;

// Settled loanwords nobody should be punished for.
// ponytail: a short hand-picked list; add a 105B check for names once real clips show what slips through.
const ALLOWED = new Set(['train', 'bus', 'phone', 'mobile', 'tv', 'doctor', 'school', 'police', 'google', 'whatsapp']);

const bare = text => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');

// Saaras "codemix" writes English words in Latin script and Indian-language words in their own script.
export const isEnglish = text => /[a-z]/i.test(text) && !ALLOWED.has(bare(text));

// words: [{ text, start, end }] from Saaras. Score = clean words spoken before the third beep.
export function play(words) {
  const beeps = [];
  let score = 0;
  for (const word of words) {
    if (!bare(word.text)) continue;
    if (!isEnglish(word.text)) { score++; continue; }
    beeps.push(word);
    if (beeps.length === MAX_BEEPS) break;
  }
  return { score, beeps, out: beeps.length === MAX_BEEPS };
}
