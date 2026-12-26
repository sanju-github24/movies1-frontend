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
  or: "odia", ori: "odia", odia: "odia", "ଓଡ଼ିଆ": "odia",
  ko: "korean", kor: "korean", korean: "korean",
  ja: "japanese", jpn: "japanese", japanese: "japanese",
};

const CANON_TITLE = {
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
  korean: "Korean",
  japanese: "Japanese",
};

/**
 * Normalize an ISO code, English name, or native-script language label into a canonical lowercase name.
 */
export const canonicalLang = (raw) => {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return "";
  if (LANG_ALIASES[s]) return LANG_ALIASES[s];
  for (const [alias, canon] of Object.entries(LANG_ALIASES)) {
    if (alias.length <= 3) continue;
    if (s.includes(alias)) return canon;
  }
  const firstTok = s.split(/[\s,·•|()/]+/)[0];
  return LANG_ALIASES[firstTok] || "";
};

export const displayLangName = (canonOrRaw) => {
  const c = canonicalLang(canonOrRaw);
  return (c && CANON_TITLE[c]) || String(canonOrRaw || "").trim();
};

/**
 * Identify provider tier from a stream item's name or URL.
 */
export const classifyProvider = (item) => {
  if (!item) return "other";
  const name = String(item.name || "");
  const url = String(item.url || "");
  if (/^HDPlay4u\b/i.test(name) || /\/api\/hdplay4u\//i.test(url)) return "hdplay4u";
  if (item.isMoviebox || /^MoviBox\b/i.test(name) || /\/api\/mbhls\/|hakunaymatata|aoneroom|movibox/i.test(url)) {
    return "moviebox";
  }
  if (/^Castle\b/i.test(name)) return "castle";
  return "other";
};

/**
 * Return true if `item` announces support for `targetLang` in its name, lang field, or language list.
 */
export const itemHasLang = (item, targetLang) => {
  const target = canonicalLang(targetLang);
  if (!item || !target) return false;

  if (canonicalLang(item.lang) === target) return true;
  if (Array.isArray(item.languages)) {
    for (const l of item.languages) {
      if (canonicalLang(l?.name || l?.code || l) === target) return true;
    }
  }
  const name = String(item.name || "").toLowerCase();
  for (const [alias, canon] of Object.entries(LANG_ALIASES)) {
    if (canon !== target || alias.length <= 2) continue;
    if (new RegExp(`(?:^|[^a-z])${alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|[^a-z])`, "i").test(name) || name.includes(alias)) {
      return true;
    }
  }
  return false;
};

/**
 * Pick the next healthy stream on buffer failover:
 *  - HDPlay4u buffering -> MoviBox first, then Castle, then remaining sources.
 *  - MoviBox buffering  -> Castle first, then remaining sources.
 *  - Castle buffering   -> MoviBox (if healthy), then remaining sources.
 * Within the selected provider tier, match the viewer's current audio language first
 * (then profile preferred language), else fall back to whatever language is available.
 */
export const pickFailoverCandidate = (items, { failedItem = null, preferredLang = "", extraPrefLang = "" } = {}) => {
  const failedUrl = failedItem?.url || "";
  const pool = (Array.isArray(items) ? items : []).filter((x) => x?.url && !x.bad && x.url !== failedUrl);
  if (!pool.length) return null;

  const failedProv = classifyProvider(failedItem);
  const tierOrder = failedProv === "moviebox"
    ? ["castle", "other"]
    : failedProv === "castle"
      ? ["moviebox", "other"]
      : ["moviebox", "castle", "other"];

  const wantPrimary = canonicalLang(preferredLang);
  const wantFallback = canonicalLang(extraPrefLang);

  for (const tier of tierOrder) {
    const tierItems = pool.filter((x) => classifyProvider(x) === tier);
    if (!tierItems.length) continue;

    if (wantPrimary) {
      const exact = tierItems.find((x) => itemHasLang(x, wantPrimary));
      if (exact) return exact;
    }
    if (wantFallback && wantFallback !== wantPrimary) {
      const prof = tierItems.find((x) => itemHasLang(x, wantFallback));
      if (prof) return prof;
    }
    return tierItems[0];
  }

  return pool[0];
};

/**
 * Evaluate whether continuous buffering/stutter elapsed exceeds threshold (default 40s).
 */
export const shouldTriggerBufferFailover = ({
  stalledSinceMs = 0,
  nowMs = 0,
  thresholdMs = 40_000,
  userPaused = false,
  hidden = false,
  ended = false,
} = {}) => {
  if (!stalledSinceMs || userPaused || hidden || ended) return false;
  return nowMs - stalledSinceMs >= thresholdMs;
};
