// The four Sarvam calls this project makes.
async function post(path, body, json = true, tries = 5) {
  const res = await fetch(`https://api.sarvam.ai${path}`, {
    method: 'POST',
    headers: { 'api-subscription-key': process.env.SARVAM_API_KEY, ...(json && { 'Content-Type': 'application/json' }) },
    body: json ? JSON.stringify(body) : body,
    signal: AbortSignal.timeout(45_000),
  });
  if (res.status === 429 && tries > 1) {
    await new Promise(ok => setTimeout(ok, (6 - tries) * 2000 + Math.random() * 1000));
    return post(path, body, json, tries - 1);
  }
  if (!res.ok) throw new Error(`Sarvam ${path} ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

export async function hear(wav, language = 'hi-IN') {
  const form = new FormData();
  form.set('model', 'saaras:v4');
  form.set('mode', 'codemix');
  form.set('language_code', language);
  form.set('file', new Blob([wav], { type: 'audio/wav' }), 'turn.wav');
  return (await post('/speech-to-text', form, false)).transcript?.trim() ?? '';
}

export async function speak(text, speaker, language = 'hi-IN', pace = 1) {
  const { audios } = await post('/text-to-speech', {
    text, speaker, pace, language_code: language, model: 'bulbul:v4-flash', speech_sample_rate: 16000,
  });
  return Buffer.from(audios[0], 'base64');
}

// Plain chat uses the conversational model. Tool calls use the full model with its slow reasoning switched off.
export async function chat(messages, { temperature = 0.6, tools } = {}) {
  const { choices } = await post('/v2/chat/completions', {
    messages, temperature, max_tokens: 200,
    ...(tools ? { model: 'sarvam-105b', reasoning_effort: null, tools, tool_choice: 'auto' } : { model: 'sarvam-105b-conversations' }),
  });
  return choices[0].message;
}

// questions: { id: "yes/no question" } -> { id: probability of yes }
export async function decide(state, questions) {
  const { answers } = await post('/v2/systemone', {
    model: 'sarvam-prism',
    state,
    questions: Object.fromEntries(Object.entries(questions).map(([id, instructions]) => [id, { type: 'noul', instructions }])),
  });
  return Object.fromEntries(Object.entries(answers).map(([id, a]) => [id, a.noul]));
}
