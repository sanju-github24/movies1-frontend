import { canonicalLang, displayLangName } from "./audioPref.js";

export { canonicalLang, displayLangName };

const FAILOVER_WORD_ALIASES = {
  hindi: ["hindi", "hin", "हिंदी"],
  telugu: ["telugu", "tel", "తెలుగు"],
  tamil: ["tamil", "tam", "தமிழ்"],
  kannada: ["kannada", "kan", "ಕನ್ನಡ"],
  malayalam: ["malayalam", "mal", "മലയാളം"],
  english: ["english", "eng"],
  bengali: ["bengali", "ben", "bangla", "বাংলা"],
  marathi: ["marathi", "mar", "मराठी"],
  punjabi: ["punjabi", "pan", "ਪੰਜਾਬੀ"],
  gujarati: ["gujarati", "guj", "ગુજરાતી"],
  urdu: ["urdu", "urd", "اردو"],
  odia: ["odia", "ori", "oriya", "ଓଡ଼ିଆ"],
  korean: ["korean", "kor"],
  japanese: ["japanese", "jpn"],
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
  const aliases = FAILOVER_WORD_ALIASES[target] || [target];
  for (const alias of aliases) {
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
    ? ["castle", "hdplay4u", "other"]
    : failedProv === "castle"
      ? ["moviebox", "hdplay4u", "other"]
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
