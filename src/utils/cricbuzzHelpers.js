import { encodeMatchHash } from "./matchHash.js";

function splitTeamPair(title) {
  const s = String(title || "").replace(/\s*(?:\[[^\]]*\]|\([^)]*\))\s*$/g, "").trim();
  const m = s.match(/^(?:.*?:\s*)?(.+?)\s+(?:vs\.?|v)\s+(.+)$/i);
  if (!m) return null;
  const home = m[1].trim();
  const away = m[2].replace(/\s*[-–|:(].*$/, "").trim();
  return home && away ? { home, away } : null;
}

export function cricbuzzMatchCenterLink(m) {
  if (!m?.matchId) return "";
  const homeCode = m.team1?.shortName || m.team1?.name || "TBA";
  const awayCode = m.team2?.shortName || m.team2?.name || "TBA";
  return `/match-center/${encodeMatchHash({
    sport: "cricket",
    type: "cricbuzz",
    matchId: String(m.matchId),
    homeCode,
    awayCode,
    leagueLabel: m.seriesName || "Cricket",
    title: `${m.team1?.name || homeCode} vs ${m.team2?.name || awayCode}`,
  })}`;
}

export function cricbuzzTeamLogo(imageId) {
  return imageId ? `https://static.cricbuzz.com/a/img/v1/i1/c${imageId}/i.jpg?p=thumb` : null;
}

const CB_SIDE_ALIASES = {
  ind: "india", aus: "australia", eng: "england", nz: "new zealand",
  sa: "south africa", rsa: "south africa", pak: "pakistan", sl: "sri lanka",
  ban: "bangladesh", afg: "afghanistan", zim: "zimbabwe", ire: "ireland",
  sco: "scotland", ned: "netherlands", nep: "nepal", uae: "united arab emirates",
  usa: "united states", oma: "oman", can: "canada", nam: "namibia",
  wi: "west indies", windies: "west indies", png: "papua new guinea",
  falk: "falkland islands", sth: "st helena", "saint helena": "st helena",
  indw: "india women", "india w": "india women",
  rsaw: "south africa women", saw: "south africa women", "south africa w": "south africa women",
  ausw: "australia women", "australia w": "australia women",
  engw: "england women", "england w": "england women",
  nzw: "new zealand women", "new zealand w": "new zealand women",
  slw: "sri lanka women", "sri lanka w": "sri lanka women",
  banw: "bangladesh women", "bangladesh w": "bangladesh women",
  pakw: "pakistan women", "pakistan w": "pakistan women",
  wiw: "west indies women", "west indies w": "west indies women",
  falkw: "falkland islands women", sthw: "st helena women",
  // Big Bash League (BBL)
  hbh: "hobart hurricanes", brh: "brisbane heat",
  sys: "sydney sixers", mlr: "melbourne renegades",
  ads: "adelaide strikers", mls: "melbourne stars",
  syt: "sydney thunder", prs: "perth scorchers",
  // Super Smash (NZ)
  cen: "central stags", cenh: "central hinds",
  cntbry: "canterbury", cntw: "canterbury magicians",
  nd: "northern districts", "northern brave": "northern districts",
  akl: "auckland", "auckland aces": "auckland", aklw: "auckland hearts",
  wel: "wellington", "wellington firebirds": "wellington", welw: "wellington blaze",
  otg: "otago", "otago volts": "otago", otgw: "otago sparks",
  // IPL & WPL
  csk: "chennai super kings", mi: "mumbai indians", mum: "mumbai indians",
  rcb: "royal challengers bengaluru", kkr: "kolkata knight riders",
  srh: "sunrisers hyderabad", rr: "rajasthan royals",
  dc: "delhi capitals", pbks: "punjab kings",
  gt: "gujarat titans", lsg: "lucknow super giants",
  miw: "mumbai indians women", mumw: "mumbai indians women",
  dcw: "delhi capitals women", rcbw: "royal challengers bengaluru women",
  ggw: "gujarat giants", upw: "up warriorz",
  // SA20, ILT20, PSL
  mict: "mi cape town", pr: "paarl royals", jsk: "joburg super kings",
  dsg: "durban super giants", sec: "sunrisers eastern cape", pc: "pretoria capitals",
  adkr: "abu dhabi knight riders", dcv: "desert vipers", dub: "dubai capitals",
  gug: "gulf giants", mie: "mi emirates", sw: "sharjah warriorz",
  lhq: "lahore qalandars", krk: "karachi kings", isd: "islamabad united",
  psz: "peshawar zalmi", qtg: "quetta gladiators", msz: "multan sultans",
};

const GENERIC_TEAM_STOPWORDS = new Set([
  "cricket", "club", "province", "team", "united", "city", "super", "kings",
  "royals", "giants", "capitals", "riders", "warriors", "warriorz", "knights",
  "strikers", "thunder", "stars", "heat", "sixers", "hurricanes", "scorchers",
  "renegades", "smash", "districts", "central", "northern", "southern", "eastern",
  "western", "stags", "firebirds", "volts", "aces", "brave", "hearts", "blaze",
  "sparks", "hinds", "magicians", "indians", "chargers", "tigers", "lions",
  "eagles", "falcons", "wolves", "panthers", "titans", "challengers", "royal",
  "knight", "sunrisers", "state", "xi", "women", "woman", "ladies", "female",
  "wom", "men", "tour", "of", "league", "trophy", "cup", "series", "match",
]);

function normTeamStr(s) {
  const clean = String(s || "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return CB_SIDE_ALIASES[clean] || clean;
}

function stripTeamQualifiers(normStr) {
  return String(normStr || "")
    .replace(/\b(?:women|woman|female|ladies|wom|u19|under 19|u 19|w)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractMatchQualifiers(str = "") {
  const s = String(str || "").toLowerCase();
  const isWomen = /\b(?:women'?s?|woman|female|ladies|wom)\b/i.test(s)
    || /\b(?:ind|rsa|sa|aus|eng|nz|sl|ban|pak|wi|zim|ire|sco|ned|falk|sth|cen|akl|wel|otg|mi|mum|dc|rcb|gg|up)w\b/i.test(s)
    || /\b(?:india|south africa|australia|england|new zealand|sri lanka|bangladesh|pakistan|west indies|hinds|magicians|hearts|blaze|sparks|warriorz)\s+(?:w|women)\b/i.test(s)
    || /\b(?:central hinds|canterbury magicians|auckland hearts|wellington blaze|otago sparks|up warriorz|gujarat giants)\b/i.test(s);
  const isU19 = /\b(?:u-?19s?|under[- ]?19s?)\b/i.test(s);
  const isATeam = /\b(?:india|australia|england|pakistan|south africa|new zealand|sri lanka|bangladesh|afghanistan|zimbabwe|west indies|ireland|shaheens|lions)\s+a\b/i.test(s);
  return { isWomen, isU19, isATeam };
}

function hasWholePhrase(haystack, needle) {
  if (!haystack || !needle) return false;
  return ` ${haystack} `.includes(` ${needle} `);
}

function extractFormatKeyword(str = "") {
  const s = String(str || "").toLowerCase();
  if (/\b(?:test|tests)\b/.test(s)) return "TEST";
  if (/\b(?:odi|odis|one day|list a)\b/.test(s)) return "ODI";
  if (/\b(?:t20i?|t-?20|twenty20)\b/.test(s)) return "T20";
  return "";
}

function extractMatchOrdinal(str = "") {
  const s = String(str || "").toLowerCase();
  const num = s.match(/\b(\d+)(?:st|nd|rd|th)\s*(?:match|t20i?|odi|test|game)?\b/);
  if (num) return num[1];
  if (/\bfinal\b/.test(s) && !/\bsemi\b/.test(s)) return "final";
  if (/\bsemi[- ]?final\b/.test(s)) return "semifinal";
  if (/\beliminator\b/.test(s)) return "eliminator";
  if (/\bqualifier\b/.test(s)) return "qualifier";
  return "";
}

function sideMatchesTeam(sideText, team) {
  if (!sideText || !team) return false;
  const sideNorm = normTeamStr(sideText);
  const fullNorm = normTeamStr(team.name);
  const shortNorm = normTeamStr(team.shortName);
  if (!sideNorm || !fullNorm) return false;

  if (sideNorm === fullNorm || (shortNorm && sideNorm === shortNorm)) return true;

  const sideCore = stripTeamQualifiers(sideNorm);
  const fullCore = stripTeamQualifiers(fullNorm);
  const shortCore = stripTeamQualifiers(shortNorm);
  if (!sideCore || !fullCore) return false;

  if (sideCore === fullCore || (shortCore && sideCore === shortCore)) return true;
  if (fullCore.length >= 4 && !GENERIC_TEAM_STOPWORDS.has(fullCore) && hasWholePhrase(sideCore, fullCore)) return true;
  if (sideCore.length >= 4 && !GENERIC_TEAM_STOPWORDS.has(sideCore) && hasWholePhrase(fullCore, sideCore)) return true;

  const sideTokens = sideCore.split(" ").filter((w) => w.length >= 3 && !GENERIC_TEAM_STOPWORDS.has(w));
  const fullTokens = fullCore.split(" ").filter((w) => w.length >= 3 && !GENERIC_TEAM_STOPWORDS.has(w));
  if (!sideTokens.length || !fullTokens.length) return false;
  const shared = sideTokens.filter((t) => fullTokens.includes(t));
  if (!shared.length) return false;
  const shorter = sideTokens.length <= fullTokens.length ? sideTokens : fullTokens;
  return shared.length === shorter.length;
}

function scoreFixtureMatch(itemOrTitle, cbMatch, { requireWindowOverlap = false } = {}) {
  if (!cbMatch?.matchId) return -Infinity;
  const item = typeof itemOrTitle === "string" ? { name: itemOrTitle } : (itemOrTitle || {});
  const title = String(item.name || item.title || "").trim();
  const teamA = String(item.teamA || "").trim();
  const teamB = String(item.teamB || "").trim();
  const eventStr = String(item.event || item.seriesName || item.category || "").trim();
  const itemStartMs = Number(item.startMs || 0) || 0;
  if (!title && (!teamA || !teamB)) return -Infinity;

  const fullContext = `${title} ${eventStr} ${teamA} ${teamB}`.trim();
  const itemQual = extractMatchQualifiers(fullContext);
  const cbQual = extractMatchQualifiers(
    `${cbMatch.seriesName || ""} ${cbMatch.team1?.name || ""} ${cbMatch.team1?.shortName || ""} ${cbMatch.team2?.name || ""} ${cbMatch.team2?.shortName || ""}`,
  );
  if (itemQual.isWomen !== cbQual.isWomen) return -Infinity;
  if (itemQual.isU19 !== cbQual.isU19) return -Infinity;
  if (itemQual.isATeam !== cbQual.isATeam) return -Infinity;

  const sides = (teamA && teamB) ? { home: teamA, away: teamB } : splitTeamPair(title);
  let matched = false;
  if (sides) {
    matched = (sideMatchesTeam(sides.home, cbMatch.team1) && sideMatchesTeam(sides.away, cbMatch.team2))
      || (sideMatchesTeam(sides.home, cbMatch.team2) && sideMatchesTeam(sides.away, cbMatch.team1));
  }
  if (!matched && title) {
    const cleanCore = stripTeamQualifiers(normTeamStr(title));
    const n1 = stripTeamQualifiers(normTeamStr(cbMatch.team1?.name));
    const n2 = stripTeamQualifiers(normTeamStr(cbMatch.team2?.name));
    if (n1.length >= 4 && n2.length >= 4 && !GENERIC_TEAM_STOPWORDS.has(n1) && !GENERIC_TEAM_STOPWORDS.has(n2)) {
      matched = hasWholePhrase(cleanCore, n1) && hasWholePhrase(cleanCore, n2);
    }
  }
  if (!matched) return -Infinity;

  const itemFmt = extractFormatKeyword(fullContext);
  const cbFmt = extractFormatKeyword(`${cbMatch.matchFormat || ""} ${cbMatch.matchDesc || ""}`);
  if (itemFmt && cbFmt && itemFmt !== cbFmt) return -Infinity;

  const cbTs = Number(cbMatch.startDate || cbMatch.endDate || 0);
  if (requireWindowOverlap && cbTs > 0) {
    if (itemStartMs > 0 && Math.abs(itemStartMs - cbTs) > 36 * 3600_000) return -Infinity;
    if (!itemStartMs && !cbMatch.isLive && Math.abs(Date.now() - cbTs) > 20 * 3600_000) return -Infinity;
  }

  let score = 100;
  const itemOrd = extractMatchOrdinal(fullContext);
  const cbOrd = extractMatchOrdinal(`${cbMatch.matchDesc || ""} ${cbMatch.status || ""}`);
  if (itemOrd && cbOrd) {
    if (itemOrd === cbOrd) score += 60;
    else if (requireWindowOverlap) return -Infinity;
    else score -= 80;
  }

  const eventTokens = normTeamStr(eventStr)
    .split(" ")
    .filter((w) => w.length >= 4 && !GENERIC_TEAM_STOPWORDS.has(w) && !/^\d+$/.test(w));
  if (eventTokens.length && cbMatch.seriesName) {
    const sNorm = normTeamStr(cbMatch.seriesName);
    const hits = eventTokens.filter((t) => hasWholePhrase(sNorm, t)).length;
    if (hits > 0) score += hits * 35;
    else score -= 15;
  }

  if (cbMatch.isLive) score += 25;
  else if (cbMatch.isFinished) score += 5;

  const refTime = itemStartMs || Date.now();
  const diffHours = cbTs > 0 ? Math.abs(cbTs - refTime) / 3600_000 : 168;
  score -= Math.min(diffHours, 240) * 0.2;
  return score;
}

/**
 * Match a stream/card title (or { name, event, category, startMs, teamA, teamB })
 * against Cricbuzz live, recently completed ("overed"), and upcoming matches.
 */
export function matchCricbuzzToFixture(itemOrTitle, payload) {
  if (!payload) return null;
  const seen = new Map();
  const addPool = (arr) => {
    if (!Array.isArray(arr)) return;
    for (const m of arr) {
      if (m?.matchId && !seen.has(m.matchId)) seen.set(m.matchId, m);
    }
  };
  addPool(payload.live);
  addPool(payload.recent);
  addPool(payload.upcoming);
  if (Array.isArray(payload.series)) {
    for (const s of payload.series) addPool(s?.matches);
  }
  const all = [...seen.values()];
  if (!all.length) return null;

  let best = null;
  let bestScore = 20;
  for (const m of all) {
    const sc = scoreFixtureMatch(itemOrTitle, m);
    if (sc > bestScore) {
      bestScore = sc;
      best = m;
    }
  }
  return best;
}

/**
 * Build series groups from backend `series` field or fall back cleanly
 * to grouping `live` / `upcoming` / `recent` arrays by `seriesId`/`seriesName`
 * if an older backend instance has not yet restarted.
 */
export function deriveSeriesFromMatches(payload) {
  if (!payload || typeof payload !== "object") return [];
  if (Array.isArray(payload.series) && payload.series.length > 0) {
    return payload.series;
  }
  const map = new Map();
  const seenIds = new Set();
  for (const m of [
    ...(Array.isArray(payload.live) ? payload.live : []),
    ...(Array.isArray(payload.upcoming) ? payload.upcoming : []),
    ...(Array.isArray(payload.recent) ? payload.recent : []),
  ]) {
    if (!m?.matchId || !m?.seriesName || seenIds.has(m.matchId)) continue;
    seenIds.add(m.matchId);
    const key = m.seriesId ? `id:${m.seriesId}` : `name:${String(m.seriesName).toLowerCase()}`;
    if (!map.has(key)) {
      map.set(key, {
        seriesId: m.seriesId || "",
        seriesName: m.seriesName,
        category: m.category || "Cricket",
        liveCount: 0,
        upcomingCount: 0,
        recentCount: 0,
        matches: [],
      });
    }
    const grp = map.get(key);
    if (m.isLive) grp.liveCount += 1;
    else if (m.isFinished) grp.recentCount += 1;
    else grp.upcomingCount += 1;
    grp.matches.push(m);
  }
  return [...map.values()].slice(0, 12);
}

/**
 * Strictly join Cricbuzz series schedules with available JSON stream entries
 * (preserving series matches that have NO JSON stream alongside playable ones).
 */
export function joinSeriesWithStreams(seriesList = [], streamEntries = []) {
  if (!Array.isArray(seriesList) || !seriesList.length) return [];
  const streams = Array.isArray(streamEntries) ? streamEntries : [];

  return seriesList.map((ser) => {
    const enrichedMatches = (Array.isArray(ser.matches) ? ser.matches : []).map((cbMatch) => {
      let bestStream = null;
      let bestScore = 20;
      for (const st of streams) {
        const sc = scoreFixtureMatch(st, cbMatch, { requireWindowOverlap: true });
        if (sc > bestScore) {
          bestScore = sc;
          bestStream = st;
        }
      }
      return {
        ...cbMatch,
        streamItem: bestStream,
        hasStream: Boolean(bestStream),
      };
    });

    const playableCount = enrichedMatches.filter((m) => m.hasStream).length;
    return {
      ...ser,
      playableCount,
      matches: enrichedMatches,
    };
  });
}

/**
 * Parse Cricbuzz recentOvsStats ("... 6 2  | 1 W 1 6 1 6  | 1 0 1 4") into
 * crisp over divider and ball pill descriptors.
 */
export function parseRecentOverBalls(recentOvsStats = "", currentOverNum = null) {
  const raw = String(recentOvsStats || "").replace(/^\.\.\.\s*/, "").trim();
  if (!raw) return [];
  const overs = raw.split("|").map((seg) => seg.trim().split(/\s+/).filter(Boolean)).filter((g) => g.length > 0);
  if (!overs.length) return [];

  const tokens = [];
  const baseOv = Number.isFinite(Number(currentOverNum)) ? Math.ceil(Number(currentOverNum)) : null;
  overs.forEach((balls, gIdx) => {
    if (gIdx > 0) {
      const label = baseOv != null ? `${Math.max(1, baseOv - (overs.length - 1 - gIdx))}` : "•";
      tokens.push({ kind: "sep", label });
    }
    balls.forEach((b) => {
      const clean = b.toUpperCase();
      tokens.push({
        kind: "ball",
        label: clean === "0" ? "0" : b,
        raw: clean,
      });
    });
  });
  return tokens;
}
