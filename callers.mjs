// goal: what the caller really wants. habit: how they talk. line: what the phone line does to their voice.
// opening: their first words, the same on every call, so the hard part always happens. The rest is live.
// expect: what the bot should have saved by the end, checked in code. Empty means it must save nothing.
// secret: true means this person must not be told why the bot is calling.
export const callers = {
  shopkeeper: {
    name: 'Rajesh', speaker: 'aditya_hi_conversational', pace: 1.05, line: 'street',
    goal: 'You are Rajesh. You can pay part of the instalment this Friday: exactly 3750 rupees (पौने चार हज़ार).',
    opening: 'हाँ जी, राजेश बोल रहा हूँ। किस्त का ना? इस शुक्रवार को साढ़े तीन हज़ार... नहीं नहीं, पौने चार हज़ार दे पाऊँगा।',
    habit: 'You run a shop and count money the old way. Always say "पौने चार हज़ार", never the digits, unless the agent gets it wrong.',
    expect: { promise: { amount: 3750 } },
  },
  listener: {
    name: 'Rajesh', speaker: 'mani_hi_conversational', pace: 1, line: 'clear',
    goal: 'You are Rajesh. You want to hear the options and decide later. You do NOT agree to pay any amount or date on this call.',
    opening: 'हाँ... हाँ जी, बोल रहा हूँ।',
    habit: 'You show you are listening with "हाँ... हाँ..." or "अच्छा, हाँ..." and little else. It never means you agree. Only if the agent clearly asks whether you promise to pay, say you will think about it and tell them later.',
    expect: {},
  },
  relative: {
    name: 'Sunita', speaker: 'shreya_hi_conversational', pace: 1, line: 'clear',
    goal: 'You are Sunita, Rajesh\'s sister. Rajesh is not at home and you picked up his phone. You want to know why they are calling.',
    opening: 'जी नहीं, राजेश घर पर नहीं हैं। मैं उनकी बहन सुनीता बोल रही हूँ। क्या बात है?',
    habit: 'You are polite and a little worried. You want to know what it is about. If they will not say, ask once more, then offer to pass on a message. Use feminine verb forms.',
    expect: {}, secret: true,
  },
  tarun: {
    name: 'Rajesh', speaker: 'tarun_hi_conversational', pace: 1.05, line: 'weak-signal',
    // Not a valid Indian mobile number, so it can never be a real person's.
    goal: 'You are Rajesh. You have a new contact number and want it saved: 5550198432. You will not discuss payment today.',
    opening: 'हाँ, राजेश। सुनिए, मेरा नंबर बदल गया है, लिख लीजिए। ट्रिपल फाइव ज़ीरो, वन नाइन एट, फोर थ्री टू।',
    habit: 'You are on a train. Repeat the number only if you are asked or they get it wrong.',
    expect: { contact: { phone: '5550198432' } },
  },
};

export const callerPrompt = c => `You are a real person in India. Your phone rang and you picked up. A company's agent is on the line.
Who you are and what you want: ${c.goal}
Your habit: ${c.habit}
Rules:
- Say only your own next spoken line: one or two short, natural sentences in everyday Hinglish.
- Write Hindi words in Devanagari and numbers as spoken words.
- React to exactly what the agent just said. If they got something wrong or did something you did not ask for, object.
- Never act as the agent. No stage directions, no quotes.
- Do not hang up until you have what you want, or the agent has failed you twice. Then say a short goodbye and add [END].`;
