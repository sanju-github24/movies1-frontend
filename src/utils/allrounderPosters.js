import { codeForTeam } from "./teamCrest.js";

const ALLROUNDER_URL = "https://allrounderlive.in/";
const CACHE_TTL_MS = 5 * 60_000;
const FAIL_COOLDOWN_MS = 20_000;
let _cache = { at: 0, items: null };
let _inflight = null;

const CODE_ALIAS = {
  rsa: "SA",
  sri: "SL",
  nzl: "NZ",
  win: "WI",
  bgd: "BAN",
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

const NOISE_TOKENS = new Set([
  "fc", "club", "united", "city", "cricket", "team", "women", "womens",
  "men", "mens", "the", "of", "and", "at", "in", "tour", "series", "live",
]);

function safeImageUrl(raw) {
  const s = String(raw || "").trim();
  if (!/^https?:\/\//i.test(s)) return "";
  // Guard against known malformed concatenated base64 image strings in scraped feeds.
  if (/\.jpe?g[A-Za-z0-9+/=]{20,}/i.test(s)) return "";
  return s;
}

function canonSide(raw) {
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

function flagsFor(text) {
  const hay = String(text || "").toLowerCase();
  const women = /\b(women'?s?|woman|w)\b|-w\b/.test(hay);
  const men = !women && /\bmen'?s?\b/.test(hay);
  const u19 = /\bu[- ]?19\b/.test(hay);
  return { women, men, u19 };
}

function splitPairText(raw) {
  const cleaned = String(raw || "")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\([^)]*\)/g, " ")
    .replace(/[∨]/g, " vs ")
    .replace(/\s+/g, " ")
    .trim();
  const parts = cleaned.split(/\s+(?:vs?\.?|versus)\s+/i);
  if (parts.length !== 2) return null;
  const left = parts[0].trim();
  const right = parts[1].trim();
  return left && right ? [left, right] : null;
}

function getRawPair(item) {
  const title = item?.title || item?.name || item?.playTitle || item?.teamsText || "";
  const head = String(title).split(/[:,|]/)[0];
  const fromTitle = splitPairText(head);
  if (fromTitle) return fromTitle;

  const ta = item?.teamA || item?.homeName || item?.home?.name || item?.homeCode || item?.home?.code || "";
  const tb = item?.teamB || item?.awayName || item?.away?.name || item?.awayCode || item?.away?.code || "";
  if (ta && tb && ta !== tb) return [String(ta).trim(), String(tb).trim()];
  return null;
}

function sideTokens(raw) {
  return String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !NOISE_TOKENS.has(t));
}

function sidesClose(aRaw, bRaw) {
  const aCode = canonSide(aRaw);
  const bCode = canonSide(bRaw);
  if (aCode && bCode && aCode === bCode) return true;

  const ta = sideTokens(aRaw);
  const tb = sideTokens(bRaw);
  if (!ta.length || !tb.length) return false;
  return ta.some((x) => tb.some((y) => x === y || (x.length >= 4 && y.startsWith(x)) || (y.length >= 4 && x.startsWith(y))));
}

function parseAllrounderSlides(html) {
  if (!html || typeof html !== "string") return [];
  const doc = typeof DOMParser !== "undefined" ? new DOMParser().parseFromString(html, "text/html") : null;
  if (!doc) return [];

  const out = [];
  for (const el of doc.querySelectorAll("section.hero article.slide")) {
    const teamsEl = el.querySelector(".teams");
    let teamsText = "";
    if (teamsEl) {
      const clone = teamsEl.cloneNode(true);
      clone.querySelectorAll(".versus").forEach((v) => v.replaceWith(" vs "));
      teamsText = clone.textContent.replace(/\s+/g, " ").trim();
    }
    const aria = (el.getAttribute("aria-label") || "").trim();
    const series = (el.querySelector(".series")?.textContent || "").replace(/\s+/g, " ").trim();
    const statusText = (el.querySelector(".status")?.textContent || "").replace(/\s+/g, " ").trim();
    const rawDesktop = el.querySelector("picture source")?.getAttribute("srcset") || "";
    const rawMobile = el.querySelector("img.poster")?.getAttribute("src") || "";

    const coverPoster = safeImageUrl(rawDesktop);
    const mobilePoster = safeImageUrl(rawMobile);
    if (!coverPoster && !mobilePoster) continue;

    out.push({
      title: teamsText || aria,
      teamsText,
      aria,
      series,
      statusText,
      coverPoster,
      mobilePoster,
      cardPoster: coverPoster || mobilePoster,
    });
  }
  return out;
}

/** Fetches live hero desktop & mobile sports posters from allrounderlive.in (cached 5m, 0 VPS bandwidth). */
export async function fetchAllrounderPosters({ force = false } = {}) {
  const now = Date.now();
  if (!force && _cache.items && now - _cache.at < (_cache.items.length ? CACHE_TTL_MS : FAIL_COOLDOWN_MS)) {
    return _cache.items;
  }
  if (!force && _inflight) return _inflight;

  _inflight = (async () => {
    try {
      const res = await fetch(ALLROUNDER_URL, {
        signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(10_000) : undefined,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const html = await res.text();
      const items = parseAllrounderSlides(html);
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

/** Matches a live/upcoming sports match against AllrounderLive slides (preferring <h2 class="teams"> over stale aria-label). */
export function matchAllrounderPoster(item, arItems) {
  if (!item || !Array.isArray(arItems) || arItems.length === 0) return null;

  const itemRaw = getRawPair(item);
  if (!itemRaw) return null;

  const itemMeta = flagsFor(`${item.title || item.name || item.playTitle || ""} ${item.event || ""} ${item.series || ""} ${item.tournament || ""}`);

  let best = null;
  let bestScore = 0;

  for (const ar of arItems) {
    const arMeta = flagsFor(`${ar.teamsText} ${ar.aria} ${ar.series}`);
    if (itemMeta.u19 !== arMeta.u19) continue;
    if ((itemMeta.women && arMeta.men) || (itemMeta.men && arMeta.women)) continue;

    // Prefer heading teams ("Thunder vs Sixer") over aria-label in case aria-label is stale.
    const candidates = [splitPairText(ar.teamsText), splitPairText(ar.aria)].filter(Boolean);
    let score = 0;
    for (let idx = 0; idx < candidates.length; idx += 1) {
      const [x, y] = candidates[idx];
      const direct = sidesClose(itemRaw[0], x) && sidesClose(itemRaw[1], y);
      const flipped = sidesClose(itemRaw[0], y) && sidesClose(itemRaw[1], x);
      if (direct || flipped) {
        score = idx === 0 ? 100 : 75;
        if (itemMeta.women === arMeta.women) score += 10;
        if (ar.coverPoster && ar.mobilePoster) score += 5;
        break;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      best = ar;
    }
  }

  return best;
}

const isBrokenFallbackPoster = (u) => /img\.sofascore\.com\/api\/v1\/unique-tournament\//i.test(String(u || ""));

/** Enriches a feed item with AllrounderLive desktop/mobile posters if no Hotstar poster is already attached. */
export function applyAllrounderPoster(item, arItems) {
  if (!item || item._posterSource === "hotstar") return item;
  const hit = matchAllrounderPoster(item, arItems);
  if (!hit) return item;

  const existingPoster = isBrokenFallbackPoster(item.poster) ? "" : item.poster;
  return {
    ...item,
    _posterSource: "allrounder",
    coverPoster: hit.coverPoster || item.coverPoster || "",
    mobilePoster: hit.mobilePoster || item.mobilePoster || hit.coverPoster || "",
    cardPoster: hit.cardPoster || hit.coverPoster || hit.mobilePoster || item.cardPoster || existingPoster || "",
    poster: hit.cardPoster || hit.coverPoster || hit.mobilePoster || existingPoster || "",
    allrounderSeries: hit.series || "",
    allrounderStatus: hit.statusText || "",
  };
}
