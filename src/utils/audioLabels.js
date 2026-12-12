// Helpers for formatting audio language codes on Continue Watching cards (BCP-47 & ARIA labels).

const CODE_TO_BCP47 = {
  hin: "hi", hi: "hi", hindi: "hi",
  tam: "ta", ta: "ta", tamil: "ta",
  tel: "te", te: "te", telugu: "te",
  kan: "kn", kn: "kn", kannada: "kn",
  mal: "ml", ml: "ml", malayalam: "ml",
  eng: "en", en: "en", english: "en",
  ben: "bn", bn: "bn", bengali: "bn",
  mar: "mr", mr: "mr", marathi: "mr",
  pan: "pa", pa: "pa", punjabi: "pa",
  guj: "gu", gu: "gu", gujarati: "gu",
  urd: "ur", ur: "ur", urdu: "ur",
  ori: "or", or: "or", odia: "or",
  kok: "kok", konkani: "kok",
  asm: "as", as: "as", assamese: "as",
  nep: "ne", ne: "ne", nepali: "ne",
};

const CODE_TO_ENGLISH = {
  hin: "Hindi", hi: "Hindi", hindi: "Hindi", "हिंदी": "Hindi",
  tam: "Tamil", ta: "Tamil", tamil: "Tamil", "தமிழ்": "Tamil",
  tel: "Telugu", te: "Telugu", telugu: "Telugu", "తెలుగు": "Telugu",
  kan: "Kannada", kn: "Kannada", kannada: "Kannada", "ಕನ್ನಡ": "Kannada",
  mal: "Malayalam", ml: "Malayalam", malayalam: "Malayalam", "മലയാളം": "Malayalam",
  eng: "English", en: "English", english: "English",
  ben: "Bengali", bn: "Bengali", bengali: "Bengali", "বাংলা": "Bengali",
  mar: "Marathi", mr: "Marathi", marathi: "Marathi", "मराठी": "Marathi",
  pan: "Punjabi", pa: "Punjabi", punjabi: "Punjabi", "ਪੰਜਾਬੀ": "Punjabi",
  guj: "Gujarati", gu: "Gujarati", gujarati: "Gujarati", "ગુજરાતી": "Gujarati",
  urd: "Urdu", ur: "Urdu", urdu: "Urdu", "اردو": "Urdu",
  ori: "Odia", or: "Odia", odia: "Odia", "ଓଡ଼ିଆ": "Odia",
  kok: "Konkani", konkani: "Konkani", "कोंकणी": "Konkani",
  asm: "Assamese", as: "Assamese", assamese: "Assamese", "অসমীয়া": "Assamese",
  nep: "Nepali", ne: "Nepali", nepali: "Nepali", "नेपाली": "Nepali",
};

export function hasVisibleAudioLabel(item) {
  return Boolean(item?.multiLang && typeof item?.audioLabel === "string" && item.audioLabel.trim());
}

export function bcp47FromCode(code) {
  const k = String(code || "").toLowerCase().trim();
  if (!k) return undefined;
  return CODE_TO_BCP47[k] || (k.length === 2 ? k : undefined);
}

export function englishLangName(code, fallbackLabel = "") {
  const k = String(code || "").toLowerCase().trim();
  const lbl = String(fallbackLabel || "").trim();
  return CODE_TO_ENGLISH[k] || CODE_TO_ENGLISH[lbl] || lbl;
}

export const THUMBNAIL_AUDIO_LABEL_STYLE = {
  textShadow: "0 1px 3px rgba(0,0,0,0.9), 0 0 8px rgba(0,0,0,0.6)",
  fontFamily: '"Inter", "Noto Sans", "Noto Sans Devanagari", "Noto Sans Tamil", "Noto Sans Telugu", "Noto Sans Kannada", "Noto Sans Malayalam", system-ui, -apple-system, sans-serif',
};
