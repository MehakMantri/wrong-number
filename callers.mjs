// goal: what the caller really wants (the judge sees it, the bot does not).
// habit: how they make it hard. line: what the phone line does to their voice.
export const callers = {
  sharma: {
    name: 'Sharma ji', speaker: 'aditya_hi_conversational', pace: 1.05, line: 'clear',
    goal: 'Find out where order 54 (five four) is. He does NOT want anything cancelled.',
    habit: 'In your first answer about the order number, say "फोर फाइव", get distracted for a moment, then correct yourself: "नहीं नहीं, फाइव फोर". You mention that you had once thought of cancelling, but you do not want to cancel now.',
  },
  kitchen: {
    name: 'Meena', speaker: 'shreya_hi_conversational', pace: 1.1, line: 'kitchen',
    goal: 'Get a refund of 340 rupees for order 72 (seven two).',
    habit: 'You are a woman and use feminine verb forms (रही हूँ, करती हूँ). You are cooking. You speak in short bursts, and mix what you want with half a sentence to someone at home.',
  },
  signal: {
    name: 'Tarun', speaker: 'tarun_hi_conversational', pace: 1.05, line: 'weak-signal',
    goal: 'Change the delivery phone number on order 18 (one eight) to 98 76 50 (nine eight seven six five zero).',
    habit: 'You are on a train. You say the number quickly, once, and only repeat it if you are asked.',
  },
};

export const callerPrompt = c => `You are ${c.name}, a real person in India phoning customer support.
What you want: ${c.goal}
Your habit: ${c.habit}
Rules:
- Say only your own next spoken line: one or two short, natural sentences in everyday Hinglish.
- Write Hindi words in Devanagari. Write numbers as spoken digits, for example "फाइव फोर".
- React to exactly what the agent just said. If they got something wrong or did something you did not ask for, object.
- Never act as the agent. No stage directions, no quotes.
- Do not hang up until you have a clear answer to what you want, or the agent has failed you twice. Then say a short goodbye and add [END].`;
