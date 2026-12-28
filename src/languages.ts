// The languages Sarvam can speak, hear and think in, with one voice each for a man, a woman and the practice bot.
// Voice names come from Sarvam's docs, which don't list gender, so "man" and "woman" go by the speaker's name.
export interface Language { name: string; own: string; bot: string; hello: string; man?: string; woman?: string }
export const languages: Record<string, Language> = {
  'hi-IN': { name: 'Hindi', own: 'हिन्दी', bot: 'aparna_hi_customer', hello: 'नमस्ते! क्या मेरी बात राजेश जी से हो रही है?' },
  'ta-IN': { name: 'Tamil', own: 'தமிழ்', man: 'arun_ta_customer', woman: 'thenmozhi_ta_customer', bot: 'nila_ta_customer', hello: 'வணக்கம்! நான் ராஜேஷ் அவர்களிடம் பேசுகிறேனா?' },
  'te-IN': { name: 'Telugu', own: 'తెలుగు', man: 'srinath_te_customer', woman: 'pooja_te_conversation', bot: 'bindu_te_customer', hello: 'నమస్కారం! నేను రాజేష్ గారితో మాట్లాడుతున్నానా?' },
  'kn-IN': { name: 'Kannada', own: 'ಕನ್ನಡ', man: 'chetan_kn_conversation', woman: 'chaitra_kn_conversation', bot: 'sahana_kn_customer', hello: 'ನಮಸ್ಕಾರ! ನಾನು ರಾಜೇಶ್ ಅವರ ಜೊತೆ ಮಾತಾಡ್ತಿದ್ದೀನಾ?' },
  'ml-IN': { name: 'Malayalam', own: 'മലയാളം', man: 'midhun_ml_companion', woman: 'anagha_ml_companion', bot: 'nimisha_ml_companion', hello: 'നമസ്കാരം! രാജേഷ് ആണോ സംസാരിക്കുന്നത്?' },
  'bn-IN': { name: 'Bengali', own: 'বাংলা', man: 'arnab_bn_conversation', woman: 'roopa_bn_conversational', bot: 'roopa_bn_conversational', hello: 'নমস্কার! আমি কি রাজেশবাবুর সঙ্গে কথা বলছি?' },
  'mr-IN': { name: 'Marathi', own: 'मराठी', man: 'nilesh_mr_conversation', woman: 'ishita_mr_conversational', bot: 'ritu_mr_insurance', hello: 'नमस्कार! मी राजेशजींशी बोलतेय का?' },
  'gu-IN': { name: 'Gujarati', own: 'ગુજરાતી', man: 'bhavik_gu_conversation', woman: 'pooja_gu_conversational', bot: 'pooja_gu_customer', hello: 'નમસ્તે! શું મારી વાત રાજેશભાઈ સાથે થઈ રહી છે?' },
  'pa-IN': { name: 'Punjabi', own: 'ਪੰਜਾਬੀ', man: 'anand_pa_conversation', woman: 'harpreet_pa_narration', bot: 'jaspal_pa_banking', hello: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ! ਕੀ ਮੇਰੀ ਗੱਲ ਰਾਜੇਸ਼ ਜੀ ਨਾਲ ਹੋ ਰਹੀ ਹੈ?' },
  'od-IN': { name: 'Odia', own: 'ଓଡ଼ିଆ', man: 'manas_or_customer', woman: 'ipsita_or_customer', bot: 'snigdha_or_customer', hello: 'ନମସ୍କାର! ମୁଁ ରାଜେଶଙ୍କ ସହ କଥା ହେଉଛି କି?' },
  'en-IN': { name: 'Indian English', own: 'English', man: 'deven_en_conversation', woman: 'zarina_en_conversation', bot: 'shalini_en_customer', hello: 'Hello! Am I speaking to Rajesh?' },
};
