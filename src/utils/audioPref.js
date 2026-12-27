export const CANONICAL_LANG_TITLES = {
  hindi: "Hindi",
  telugu: "Telugu",
  tamil: "Tamil",
  kannada: "Kannada",
  malayalam: "Malayalam",
  english: "English",
  bengali: "Bengali",
  marathi: "Marathi",
  punjabi: "Punjabi",
  gujarati: "Gujarati",
  urdu: "Urdu",
  odia: "Odia",
  konkani: "Konkani",
  assamese: "Assamese",
  nepali: "Nepali",
  korean: "Korean",
  japanese: "Japanese",
  chinese: "Chinese",
  spanish: "Spanish",
  french: "French",
};

const LANG_ALIASES = {
  hi: "hindi", hin: "hindi", hindi: "hindi", "हिंदी": "hindi",
  te: "telugu", tel: "telugu", telugu: "telugu", "తెలుగు": "telugu",
  ta: "tamil", tam: "tamil", tamil: "tamil", "தமிழ்": "tamil",
  kn: "kannada", kan: "kannada", kannada: "kannada", "ಕನ್ನಡ": "kannada",
  ml: "malayalam", mal: "malayalam", malayalam: "malayalam", "മലയാളം": "malayalam",
  en: "english", eng: "english", english: "english",
  bn: "bengali", ben: "bengali", bengali: "bengali", bangla: "bengali", "বাংলা": "bengali",
  mr: "marathi", mar: "marathi", marathi: "marathi", "मराठी": "marathi",
  pa: "punjabi", pan: "punjabi", punjabi: "punjabi", "ਪੰਜਾਬੀ": "punjabi",
  gu: "gujarati", guj: "gujarati", gujarati: "gujarati", "ગુજરાતી": "gujarati",
  ur: "urdu", urd: "urdu", urdu: "urdu", "اردو": "urdu",
  or: "odia", ori: "odia", odia: "odia", oriya: "odia", "ଓଡ଼ିଆ": "odia",
  kok: "konkani", konkani: "konkani", "कोंकणी": "konkani",
  as: "assamese", asm: "assamese", assamese: "assamese", "অসমীয়া": "assamese",
  ne: "nepali", nep: "nepali", nepali: "nepali", "नेपाली": "nepali",
  ko: "korean", kor: "korean", korean: "korean",
  ja: "japanese", jpn: "japanese", japanese: "japanese",
  zh: "chinese", chi: "chinese", zho: "chinese", mandarin: "chinese", chinese: "chinese",
  es: "spanish", spa: "spanish", spanish: "spanish",
  fr: "french", fre: "french", fra: "french", french: "french",
};

/**
 * Normalize an ISO-639-1/2 code, English name, native script label, or track label
 * into a canonical lowercase language name (e.g. "te", "tel", "తెలుగు", "Telugu 5.1" -> "telugu").
 */
export const canonicalLang = (raw) => {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return "";
  if (LANG_ALIASES[s]) return LANG_ALIASES[s];
  for (const [alias, canon] of Object.entries(LANG_ALIASES)) {
    if (alias.length <= 3) continue;
    if (s.includes(alias)) return canon;
  }
  const tokens = s.split(/[\s,·•|()\-_/]+/).filter(Boolean);
  for (const tok of tokens) {
    if (LANG_ALIASES[tok]) return LANG_ALIASES[tok];
  }
  return "";
};

export const displayLangName = (canonOrRaw) => {
  const c = canonicalLang(canonOrRaw);
  return (c && CANONICAL_LANG_TITLES[c]) || String(canonOrRaw || "").trim();
};

/**
 * Read the ordered list of profile languages persisted by onboarding / ProfileSettings.
 */
export const readProfileLangs = (storage) => {
  try {
    const store = storage || (typeof localStorage !== "undefined" ? localStorage : null);
    if (!store) return [];
    const parsed = JSON.parse(store.getItem("profile_langs") || "[]");
    return Array.isArray(parsed)
      ? parsed.map((x) => String(x || "").trim()).filter(Boolean)
      : [];
  } catch {
    return [];
  }
};

/**
 * Compare a candidate audio track or stream entry against a target preference string.
 */
export const audioTrackMatchesLang = (track, pref) => {
  if (!track || !pref) return false;
  const pRaw = String(pref).toLowerCase().trim();
  const pCanon = canonicalLang(pRaw);
  const tLangRaw = String(track.lang || "").toLowerCase().trim();
  const tNameRaw = String(track.name || "").toLowerCase().trim();

  if (pCanon) {
    if (canonicalLang(tLangRaw) === pCanon) return true;
    if (canonicalLang(tNameRaw) === pCanon) return true;
  }
  if (tLangRaw && (tLangRaw === pRaw || tLangRaw === pRaw.slice(0, 3))) return true;
  if (tNameRaw && tNameRaw === pRaw) return true;
  return false;
};

/**
 * Smart audio track / stream selector ("brain"):
 *  1. Per-title resume / active session choice (`resumeAudioLang`)
 *  2. User's ranked Profile Languages (`profileLangs`, then `preferredAudioLang`),
 *     falling back to `savedAudioLang` ONLY when profile defaults are not configured
 *     (so switching audio on one movie never overrides Profile default on the next movie)
 *  3. Title's `originalLanguage` (plays foreign/regional titles in their real language instead of a random Hindi dub)
 *  4. English fallback when original language isn't present and original isn't Hindi
 *  5. Returns index -1 to keep manifest default if nothing matched
 */
export const resolveSmartAudioIndex = (
  candidates,
  {
    resumeAudioLang = "",
    profileLangs = [],
    preferredAudioLang = "",
    savedAudioLang = "",
    originalLanguage = "",
  } = {},
) => {
  const list = Array.isArray(candidates) ? candidates : [];
  if (!list.length) return { index: -1, reason: "empty" };

  const findMatch = (pref) => {
    const clean = String(pref || "").trim();
    if (!clean) return -1;
    return list.findIndex((c) => audioTrackMatchesLang(c, clean));
  };

  // Tier 1: Per-title resume or active session selection
  if (resumeAudioLang) {
    const idx = findMatch(resumeAudioLang);
    if (idx >= 0) return { index: idx, reason: "resume" };
  }

  // Tier 2: Ranked user defaults (profile_langs takes precedence over sticky localStorage)
  const cleanProfile = (Array.isArray(profileLangs) ? profileLangs : [])
    .map((x) => String(x || "").trim())
    .filter(Boolean);
  const profileChain = [...cleanProfile];
  if (preferredAudioLang && !profileChain.some((x) => canonicalLang(x) && canonicalLang(x) === canonicalLang(preferredAudioLang))) {
    profileChain.push(preferredAudioLang);
  }
  const hasExplicitProfile = profileChain.length > 0;
  const userChain = hasExplicitProfile
    ? profileChain
    : (savedAudioLang ? [savedAudioLang] : []);

  for (const pref of userChain) {
    const idx = findMatch(pref);
    if (idx >= 0) return { index: idx, reason: hasExplicitProfile ? "profile" : "saved" };
  }

  // Tier 3: Title's own original language (avoid arbitrary DEFAULT=YES Hindi dubs on non-Hindi movies)
  if (originalLanguage) {
    const idx = findMatch(originalLanguage);
    if (idx >= 0) return { index: idx, reason: "original" };
  }

  // Tier 4: If original language is known to be non-Hindi and absent, prefer English over random dub at track 0
  const origCanon = canonicalLang(originalLanguage);
  if (origCanon && origCanon !== "hindi") {
    const enIdx = findMatch("english");
    if (enIdx >= 0) return { index: enIdx, reason: "english_fallback" };
  }

  return { index: -1, reason: "default" };
};

/**
 * Only write `preferred_audio_lang` globally when the user has not configured `profile_langs`;
 * otherwise per-title switches stay scoped to Continue Watching for that movie.
 */
export const shouldUpdateGlobalAudioPref = (profileLangs) => {
  return !Array.isArray(profileLangs) || profileLangs.length === 0;
};
