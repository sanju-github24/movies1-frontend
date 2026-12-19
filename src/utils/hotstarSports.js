import { backendUrl } from "./api.js";
import { codeForTeam } from "./teamCrest.js";

const CACHE_TTL_MS = 3 * 60_000;
const FAIL_COOLDOWN_MS = 10_000;
let _cache = { at: 0, items: null };
let _inflight = null;

/** Fetches live Hotstar sports posters (cover + mobile + card + titleLogo) cached in memory. */
export async function fetchHotstarSportsPosters() {
  const now = Date.now();
  if (_cache.items && now - _cache.at < (_cache.items.length ? CACHE_TTL_MS : FAIL_COOLDOWN_MS)) {
    return _cache.items;
  }
  if (_inflight) return _inflight;

  _inflight = (async () => {
    try {
      const res = await fetch(`${backendUrl}/api/hotstar-sports`, {
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      const items = Array.isArray(body?.items) ? body.items : [];
      _cache = { at: Date.now(), items };
      return items;
    } catch {
      _cache = { at: Date.now(), items: _cache.items || [] };
      return _cache.items;
    } finally {
      _inflight = null;
    }
  })();

  return _inflight;
}

const NOISE_WORDS = new Set([
  "tata", "muthoot", "fincorp", "powered", "by", "live", "the", "of",
  "and", "for", "stream", "player", "match", "sports", "cricket",
]);

const CODE_ALIAS = {
  rsa: "SA",
  indw: "IND",
  saw: "SA",
  ausw: "AUS",
  engw: "ENG",
  nzw: "NZ",
  pakw: "PAK",
  slw: "SL",
  banw: "BAN",
  wiw: "WI",
};

function cleanMatchName(raw) {
  let s = String(raw || "")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const vsIdx = s.search(/\s+vs\.?\s+/i);
  const colonIdx = s.indexOf(":");
  if (vsIdx !== -1 && colonIdx !== -1) {
    // Strip trailing round label ("India vs Sri Lanka: 2nd ODI") or leading prefix ("2nd ODI: India vs Sri Lanka").
    s = colonIdx > vsIdx ? s.slice(0, colonIdx).trim() : s.slice(colonIdx + 1).trim();
  }
  return s;
}

function canonTeam(raw) {
  const cleaned = String(raw || "")
    .toLowerCase()
    .replace(/\b(women'?s?|men'?s?)\b/g, " ")
    .replace(/\b(u[- ]?19|a|xi|w)\b/g, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  const code = codeForTeam(cleaned) || CODE_ALIAS[cleaned] || "";
  if (code) return CODE_ALIAS[code.toLowerCase()] || code;
  return cleaned;
}

function flagsFor(text, extraTags = []) {
  const hay = `${text || ""} ${(extraTags || []).join(" ")}`.toLowerCase();
  const women = /\b(women'?s?|woman|w)\b/.test(hay);
  const men = !women && /\bmen'?s?\b/.test(hay);
  const u19 = /\bu[- ]?19\b/.test(hay);
  const fmt = /\bodi\b/.test(hay) ? "odi"
    : /\bt20i?\b/.test(hay) ? "t20"
    : /\btest\b/.test(hay) ? "test"
    : "";
  return { women, men, u19, fmt };
}

function extractSides(item) {
  const title = item?.title || item?.name || item?.playTitle || "";
  const cleaned = cleanMatchName(title);
  const parts = cleaned.split(/\s+vs\.?\s+/i);
  if (parts.length === 2) {
    const a = canonTeam(parts[0]);
    const b = canonTeam(parts[1]);
    if (a && b) return [a, b].sort().join("|");
  }
  const ta = item?.teamA || item?.homeName || item?.home?.name || item?.homeCode || item?.home?.code || "";
  const tb = item?.teamB || item?.awayName || item?.away?.name || item?.awayCode || item?.away?.code || "";
  if (ta && tb && ta !== tb) {
    const a = canonTeam(ta);
    const b = canonTeam(tb);
    if (a && b) return [a, b].sort().join("|");
  }
  return "";
}

function eventTokens(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !NOISE_WORDS.has(t));
}

/** Finds the best matching live Hotstar sports poster entry for a fixture/event item. */
export function matchHotstarPoster(item, hsItems) {
  if (!item || !Array.isArray(hsItems) || hsItems.length === 0) return null;

  const itemTitle = String(item.title || item.name || item.playTitle || "").trim();
  const itemPair = extractSides(item);
  const itemMeta = flagsFor(
    `${itemTitle} ${item.event || ""} ${item.series || ""} ${item.tournament || ""} ${item.matchFmt || ""}`,
    []
  );
  const itemTokens = eventTokens(`${itemTitle} ${item.event || ""}`);

  let best = null;
  let bestScore = 0;

  for (const hs of hsItems) {
    if (!hs?.title) continue;
    const hsMeta = flagsFor(hs.title, hs.tags);
    if (itemMeta.u19 !== hsMeta.u19) continue;
    if ((itemMeta.women && hsMeta.men) || (itemMeta.men && hsMeta.women)) continue;

    let score = 0;
    const hsPair = extractSides({ title: hs.title });

    if (itemPair && hsPair) {
      if (itemPair !== hsPair) continue;
      if (itemMeta.women === hsMeta.women) score = 100;
      else score = 60;
      if (itemMeta.fmt && hsMeta.fmt && itemMeta.fmt === hsMeta.fmt) score += 15;
    } else if (!itemPair && !hsPair) {
      const hsTokens = new Set(eventTokens(hs.title));
      if (!itemTokens.length || !hsTokens.size) continue;
      const shared = itemTokens.filter((t) => hsTokens.has(t)).length;
      const denom = Math.min(itemTokens.length, hsTokens.size);
      if (shared >= 2 && shared / denom >= 0.6) {
        score = 50 + shared * 10;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      best = hs;
    }
  }

  return best;
}

/** Returns item enriched with matched Hotstar coverPoster, mobilePoster, cardPoster and titleLogo. */
export function applyHotstarPoster(item, hsItems) {
  const hit = matchHotstarPoster(item, hsItems);
  if (!hit) return item;
  return {
    ...item,
    _posterSource: "hotstar",
    coverPoster: hit.coverPoster || hit.cardPoster || item.coverPoster || item.poster || "",
    mobilePoster: hit.mobilePoster || hit.cardPoster || hit.coverPoster || item.mobilePoster || item.poster || "",
    cardPoster: hit.cardPoster || hit.coverPoster || item.cardPoster || item.poster || "",
    titleLogo: hit.titleLogo || item.titleLogo || "",
    poster: hit.cardPoster || hit.coverPoster || item.poster || "",
  };
}
