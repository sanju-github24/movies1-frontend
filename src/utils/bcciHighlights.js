import { backendUrl } from "./api.js";

const BCCI_HIGHLIGHTS_TTL_MS = 5 * 60_000;
let _cache = { at: 0, items: null };
let _inflight = null;

const TEAM_ALIAS = {
  india: "IND", ind: "IND",
  "sri lanka": "SL", sl: "SL", sri: "SL",
  "west indies": "WI", wi: "WI", win: "WI", windies: "WI",
  "new zealand": "NZ", nz: "NZ", nzl: "NZ",
  "south africa": "SA", sa: "SA", rsa: "SA",
  australia: "AUS", aus: "AUS",
  england: "ENG", eng: "ENG",
  pakistan: "PAK", pak: "PAK",
  bangladesh: "BAN", ban: "BAN", bgd: "BAN",
  afghanistan: "AFG", afg: "AFG",
  zimbabwe: "ZIM", zim: "ZIM",
  ireland: "IRE", ire: "IRE", irl: "IRE",
  netherlands: "NED", ned: "NED", hol: "NED",
  nepal: "NEP", nep: "NEP",
  scotland: "SCO", sco: "SCO",
  namibia: "NAM", nam: "NAM",
  oman: "OMA", oma: "OMA",
  uae: "UAE", "united arab emirates": "UAE",
  usa: "USA", "united states": "USA",
};

/** Normalizes team names or 2-3 letter feed shortcuts ("SRI" -> "SL", "NZL" -> "NZ") to one canonical code. */
function canonTeam(raw) {
  const cleaned = String(raw || "")
    .toLowerCase()
    .replace(/\b(women'?s?|men'?s?|under[- ]?19|u[- ]?19)\b/g, " ")
    .replace(/(?:^|\s)-[wa]\b/g, " ")
    .replace(/\b[wa]\b$/g, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  if (TEAM_ALIAS[cleaned]) return TEAM_ALIAS[cleaned];
  const tokens = cleaned.split(" ");
  if (tokens.length > 1 && (tokens[tokens.length - 1] === "w" || tokens[tokens.length - 1] === "a")) {
    const withoutSuffix = tokens.slice(0, -1).join(" ");
    if (TEAM_ALIAS[withoutSuffix]) return TEAM_ALIAS[withoutSuffix];
  }
  return cleaned.toUpperCase();
}

function parseMeta(text, explicitFmt = "") {
  const hay = String(text || "");
  const women = /\b(women'?s?|woman)\b|-w\b/i.test(hay);
  const u19 = /\bu[- ]?19\b/i.test(hay);
  const aTeam = /\b(india\s+a|ind\s+a|a\s+team)\b|\s+a\s+vs|\svs\.?\s+[a-z]+\s+a\b/i.test(hay);

  const ordMatch = hay.match(/\b(1st|2nd|3rd|4th|5th|6th|only|final|semi[- ]?final|quarter[- ]?final)\b/i);
  const ordinal = ordMatch ? ordMatch[1].toLowerCase().replace(/\s+/g, "") : "";

  const fmtHay = `${hay} ${explicitFmt || ""}`;
  let fmt = "";
  if (/\bt20i?\b/i.test(fmtHay)) fmt = "t20";
  else if (/\bodi\b|one[- ]?day/i.test(fmtHay)) fmt = "odi";
  else if (/\btests?\b/i.test(fmtHay)) fmt = "test";

  const yearMatch = hay.match(/\b(20\d{2})\b/);
  const year = yearMatch ? yearMatch[1] : "";

  return { women, u19, aTeam, ordinal, fmt, year };
}

function pairFromTitle(raw) {
  const head = String(raw || "")
    .split(/[:,|]/)[0]
    .replace(/\b20\d{2}\b/g, " ")
    .trim();
  const parts = head.split(/\s+vs?\.?\s+/i);
  if (parts.length !== 2) return "";
  const a = canonTeam(parts[0]);
  const b = canonTeam(parts[1]);
  return a && b && a !== b ? [a, b].sort().join("|") : "";
}

/** Extracts display label like "2nd ODI" or "3rd T20I" from a BCCI match object. */
export function extractOrdinalFmt(m) {
  const text = `${m?.MatchName || ""} ${m?.MatchOrder || ""}`;
  const ord = text.match(/\b(1st|2nd|3rd|4th|5th|6th|only)\b/i)?.[1] || "";
  const fmtRaw = `${text} ${m?.MatchType || ""}`;
  let fmt = "";
  if (/\bt20i?\b/i.test(fmtRaw)) fmt = "T20I";
  else if (/\bodi\b|one[- ]?day/i.test(fmtRaw)) fmt = "ODI";
  else if (/\btests?\b/i.test(fmtRaw)) fmt = "Test";
  return [ord, fmt].filter(Boolean).join(" ");
}

/** Fetches and caches pages 1-2 of the BCCI Match Highlights feed (/api/bcci/highlights). */
export async function fetchBcciHighlightsList({ force = false } = {}) {
  const now = Date.now();
  if (!force && _cache.items && now - _cache.at < BCCI_HIGHLIGHTS_TTL_MS) {
    return _cache.items;
  }
  if (!force && _inflight) return _inflight;

  _inflight = (async () => {
    try {
      const results = await Promise.allSettled([
        fetch(`${backendUrl}/api/bcci/highlights?page=1`).then((r) => (r.ok ? r.json() : null)),
        fetch(`${backendUrl}/api/bcci/highlights?page=2`).then((r) => (r.ok ? r.json() : null)),
      ]);
      const seen = new Set();
      const items = [];
      for (const res of results) {
        if (res.status !== "fulfilled" || !res.value?.success) continue;
        for (const v of res.value.videos || []) {
          const key = v?.video_url || v?.id;
          if (!key || seen.has(key)) continue;
          seen.add(key);
          items.push(v);
        }
      }
      _cache = { at: Date.now(), items };
      return items;
    } catch {
      return _cache.items || [];
    } finally {
      _inflight = null;
    }
  })();

  return _inflight;
}

/** Matches a finished BCCI India match against BCCI Match Highlights row items using team shortcuts + match ordinal/format. */
export function matchBcciHighlightVideo(match, videos) {
  if (!match || !Array.isArray(videos) || videos.length === 0) return null;

  const homeC = canonTeam(match.HomeTeamCode || match.HomeTeamName);
  const awayC = canonTeam(match.AwayTeamCode || match.AwayTeamName);
  const pair = (homeC && awayC && homeC !== awayC)
    ? [homeC, awayC].sort().join("|")
    : pairFromTitle(match.MatchName);
  if (!pair) return null;

  const orderHint = match.MatchOrder && !/^match\s*0$/i.test(String(match.MatchOrder).trim()) ? match.MatchOrder : "";
  const mMeta = parseMeta(
    `${match.CompetitionName || ""} ${match.MatchName || ""} ${orderHint} ${match.HomeTeamName || ""} ${match.AwayTeamName || ""} ${match.MatchDate || ""}`,
    match.MatchType
  );

  const scored = [];
  for (const v of videos) {
    if (!v?.title || !v?.video_url) continue;
    const vPair = pairFromTitle(v.title);
    if (!vPair || vPair !== pair) continue;

    const vMeta = parseMeta(v.title);
    if (mMeta.women !== vMeta.women || mMeta.u19 !== vMeta.u19 || mMeta.aTeam !== vMeta.aTeam) continue;
    if (mMeta.ordinal && vMeta.ordinal && mMeta.ordinal !== vMeta.ordinal) continue;
    if (mMeta.fmt && vMeta.fmt && mMeta.fmt !== vMeta.fmt) continue;

    let score = 50;
    if (mMeta.ordinal && vMeta.ordinal === mMeta.ordinal) score += 30;
    if (mMeta.fmt && vMeta.fmt === mMeta.fmt) score += 20;
    if (mMeta.year && vMeta.year === mMeta.year) score += 5;
    if (/match highlights/i.test(v.title)) score += 15;

    scored.push({ v, score });
  }

  if (!scored.length) return null;
  scored.sort((a, b) => b.score - a.score);

  return scored.map(({ v }) => ({
    id: v.id,
    title: v.title,
    thumbnail: v.image || null,
    pageUrl: v.video_url,
    shortCode: null,
    urlSegment: null,
  }));
}
