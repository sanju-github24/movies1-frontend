import { codeForTeam, teamCrest } from "./teamCrest.js";
import {
  matchCricbuzzToFixture,
  cricbuzzMatchCenterLink,
  cricbuzzTeamLogo,
  matchHighlightsForCricbuzzMatch,
} from "./cricbuzzHelpers.js";
import { matchFootballToFixture, espnFootballCenterLink } from "./footballHelpers.js";
import { matchNbaToFixture, espnNbaCenterLink } from "./nbaHelpers.js";
import {
  parseSportsTimeMs,
  parseBcciStartMs,
  formatMatchTimeParts,
} from "./sportsTime.js";

function splitMatchTeams(name) {
  const parts = String(name || "").split(/\s+vs\.?\s+/i);
  return parts.length === 2 ? { home: parts[0].trim(), away: parts[1].trim() } : null;
}

function safeFixtureKey(item) {
  if (!item) return "";
  const sides = splitMatchTeams(item.name);
  if (sides) {
    return `${sides.home.toLowerCase().replace(/[^a-z0-9]/g, "")}|${sides.away.toLowerCase().replace(/[^a-z0-9]/g, "")}`;
  }
  return String(item.id || item.name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

const TEAM_CODE_MAP = {
  india: "IND",
  zimbabwe: "ZIM",
  australia: "AUS",
  england: "ENG",
  pakistan: "PAK",
  "sri lanka": "SL",
  "south africa": "SA",
  "new zealand": "NZ",
  "west indies": "WI",
  bangladesh: "BAN",
  afghanistan: "AFG",
  ireland: "IRE",
  netherlands: "NED",
  nepal: "NEP",
  scotland: "SCO",
  namibia: "NAM",
  oman: "OMA",
  "united states": "USA",
  "united states of america": "USA",
  uae: "UAE",
  canada: "CAN",
};

export function resolveTeamCode(code, name) {
  if (code) return String(code).toUpperCase();
  const n = String(name || "").trim();
  if (!n) return "TBA";
  return TEAM_CODE_MAP[n.toLowerCase()] || codeForTeam(n) || n.slice(0, 3).toUpperCase();
}

export function detectSportKey(raw) {
  const s = String(raw || "").toLowerCase();
  if (!s) return "other";
  if (
    s.includes("cricket") ||
    s.includes("t20") ||
    s.includes("odi") ||
    s.includes("test") ||
    s.includes("ipl") ||
    s.includes("bbl") ||
    s.includes("psl") ||
    s.includes("sa20") ||
    s.includes("wpl") ||
    s.includes("ilt20") ||
    s.includes("icc") ||
    s.includes("bcci") ||
    s.includes("willow") ||
    s.includes("fancode") ||
    s.includes("super smash") ||
    s.includes("ranji") ||
    s.includes("ash")
  ) {
    return "cricket";
  }
  if (
    s.includes("football") ||
    s.includes("soccer") ||
    s.includes("premier league") ||
    s.includes("champions league") ||
    s.includes("europa") ||
    s.includes("la liga") ||
    s.includes("bundesliga") ||
    s.includes("serie a") ||
    s.includes("ligue 1") ||
    s.includes("mls") ||
    s.includes("a-league") ||
    s.includes("efl") ||
    s.includes("championship") ||
    s.includes("fifa") ||
    s.includes("fa cup") ||
    s.includes("carabao")
  ) {
    return "football";
  }
  if (
    s.includes("basketball") ||
    s.includes("nba") ||
    s.includes("wnba") ||
    s.includes("euroleague") ||
    s.includes("ncaa")
  ) {
    return "basketball";
  }
  if (
    s.includes("tennis") ||
    s.includes("atp") ||
    s.includes("wta") ||
    s.includes("wimbledon") ||
    s.includes("grand slam") ||
    s.includes("australian open") ||
    s.includes("us open") ||
    s.includes("french open") ||
    s.includes("roland garros")
  ) {
    return "tennis";
  }
  return "other";
}

function normToken(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/\b(fc|sc|afc|cf|women|women's|men|u19|xi)\b/g, "")
    .replace(/[^a-z0-9]/g, "");
}

export function buildMatchPairKey(homeName, awayName, homeCode, awayCode) {
  const a = normToken(homeCode || homeName);
  const b = normToken(awayCode || awayName);
  if (a && b) return [a, b].sort().join("|");
  return a || b || "";
}

export function buildMatchIdentityKey(m) {
  if (!m) return "";
  if (m.providerId) return `${m.sport}:${String(m.providerId)}`;
  const pair = buildMatchPairKey(m.home?.name, m.away?.name, m.home?.code, m.away?.code);
  if (pair) return `${m.sport}:pair:${pair}`;
  return `${m.sport}:id:${String(m.id || "").toLowerCase()}`;
}

export function normalizeCricbuzzToMatch(m, status = "live", streamPool = [], mbHighlights = [], nowMs = Date.now()) {
  if (!m) return null;
  const t1Code = resolveTeamCode(m.team1?.shortName, m.team1?.name);
  const t2Code = resolveTeamCode(m.team2?.shortName, m.team2?.name);
  const inn1 = m.team1?.innings?.[m.team1.innings.length - 1];
  const inn2 = m.team2?.innings?.[m.team2.innings.length - 1];
  const matchedStream = status === "live" && streamPool?.length
    ? matchStreamEntryForCricbuzzSafe(m, streamPool)
    : null;
  const sources = matchedStream?._entry?.sources || matchedStream?.sources || null;
  const highlights = mbHighlights?.length ? matchHighlightsForCricbuzzMatch(m, mbHighlights) : [];
  const mappedStatus = status === "live" ? "live" : status === "upcoming" ? "upcoming" : "over";
  const parsedStart = parseSportsTimeMs(m.startDate, nowMs);
  const { startLabel, countdownText } = mappedStatus === "upcoming" && parsedStart
    ? formatMatchTimeParts(parsedStart, { nowMs })
    : { startLabel: "", countdownText: "" };

  return {
    id: `cb-${m.matchId || `${t1Code}-${t2Code}`}`,
    providerId: m.matchId ? `cb-${m.matchId}` : "",
    sport: "cricket",
    status: mappedStatus,
    liveClock: mappedStatus === "live" ? (m.matchDesc || "") : "",
    competition: m.seriesName || "Cricket",
    startLabel,
    countdownText,
    startMs: parsedStart,
    home: {
      code: t1Code,
      name: m.team1?.name || t1Code,
      shortName: t1Code,
      logo: teamCrest(t1Code, cricbuzzTeamLogo(m.team1?.imageId)),
      score: inn1 ? `${inn1.runs}/${inn1.wickets}` : null,
      overs: inn1?.overs != null ? `${inn1.overs} ov` : null,
      winner: false,
    },
    away: {
      code: t2Code,
      name: m.team2?.name || t2Code,
      shortName: t2Code,
      logo: teamCrest(t2Code, cricbuzzTeamLogo(m.team2?.imageId)),
      score: inn2 ? `${inn2.runs}/${inn2.wickets}` : null,
      overs: inn2?.overs != null ? `${inn2.overs} ov` : null,
      winner: false,
    },
    statusLine: m.status || (mappedStatus === "live" ? m.matchDesc || "In progress" : ""),
    venue: m.venue?.ground
      ? `${m.venue.ground}${m.venue.city ? `, ${m.venue.city}` : ""}`
      : (m.venue?.city || ""),
    canWatch: Array.isArray(sources) && sources.length > 0,
    sources: Array.isArray(sources) ? sources : [],
    scorecardTo: cricbuzzMatchCenterLink(m),
    scorecardLabel: "Scorecard",
    highlights,
    poster: matchedStream?._entry?.poster || null,
    raw: m,
  };
}

function matchStreamEntryForCricbuzzSafe(cbMatch, streamPool) {
  if (!cbMatch || !Array.isArray(streamPool) || !streamPool.length) return null;
  const hit = matchCricbuzzToFixture
    ? null
    : null;
  void hit;
  // Re-use reverse matching: find stream item that resolves to this cbMatch
  const mockData = { live: [cbMatch], recent: [], upcoming: [] };
  for (const s of streamPool) {
    if (!s?.sources?.length) continue;
    const m = matchCricbuzzToFixture({ ...s, category: s.category || "Cricket" }, mockData);
    if (m && String(m.matchId) === String(cbMatch.matchId)) return s;
  }
  return null;
}

export function normalizeFootballToMatch(m, status = "live", streamPool = [], nowMs = Date.now()) {
  if (!m) return null;
  const hCode = resolveTeamCode(m.home?.abbreviation || m.home?.shortName, m.home?.name);
  const aCode = resolveTeamCode(m.away?.abbreviation || m.away?.shortName, m.away?.name);
  const hScore = m.home?.score != null && m.home?.score !== "" ? Number(m.home.score) : null;
  const aScore = m.away?.score != null && m.away?.score !== "" ? Number(m.away.score) : null;
  const goalLine = (m.goals || []).slice(0, 2).map((g) => g.label).join(" · ");
  const mappedStatus = status === "live" ? "live" : status === "upcoming" ? "upcoming" : "ft";
  const timeInput = m.date || m.status?.shortDetail || "";
  const timeParts = mappedStatus === "upcoming"
    ? formatMatchTimeParts(timeInput, { nowMs })
    : { startMs: parseSportsTimeMs(m.date, nowMs), startLabel: "", countdownText: "" };

  let matchedStream = null;
  if (mappedStatus === "live" && Array.isArray(streamPool) && streamPool.length) {
    const mockFb = { live: [m], recent: [], upcoming: [] };
    for (const s of streamPool) {
      if (!s?.sources?.length) continue;
      const hit = matchFootballToFixture({ ...s, category: s.category || "Football" }, mockFb);
      if (hit && String(hit.gameId) === String(m.gameId)) { matchedStream = s; break; }
    }
  }
  const sources = matchedStream?._entry?.sources || matchedStream?.sources || [];

  return {
    id: `fb-${m.gameId || `${hCode}-${aCode}`}`,
    providerId: m.gameId ? `fb-${m.gameId}` : "",
    sport: "football",
    status: mappedStatus,
    liveClock: mappedStatus === "live" ? (m.status?.displayClock || m.status?.shortDetail || "") : "",
    competition: m.league?.name || "Football",
    startLabel: timeParts.startLabel || m.status?.shortDetail || "",
    countdownText: timeParts.countdownText,
    startMs: timeParts.startMs,
    home: {
      code: hCode,
      name: m.home?.name || hCode,
      shortName: m.home?.shortName || hCode,
      logo: m.home?.logo || null,
      score: Number.isFinite(hScore) ? hScore : null,
      overs: null,
      winner: mappedStatus === "ft" && Number.isFinite(hScore) && Number.isFinite(aScore) && hScore > aScore,
    },
    away: {
      code: aCode,
      name: m.away?.name || aCode,
      shortName: m.away?.shortName || aCode,
      logo: m.away?.logo || null,
      score: Number.isFinite(aScore) ? aScore : null,
      overs: null,
      winner: mappedStatus === "ft" && Number.isFinite(hScore) && Number.isFinite(aScore) && aScore > hScore,
    },
    statusLine: goalLine || (mappedStatus === "ft" ? (m.status?.description || m.status?.shortDetail || "Full Time") : (m.status?.detail || m.status?.shortDetail || "")),
    venue: m.venue?.fullName || m.venue?.city || "",
    canWatch: sources.length > 0,
    sources,
    scorecardTo: espnFootballCenterLink(m),
    scorecardLabel: "Match info",
    highlights: [],
    poster: matchedStream?._entry?.poster || null,
    raw: m,
  };
}

export function normalizeNbaToMatch(m, status = "live", streamPool = [], nowMs = Date.now()) {
  if (!m) return null;
  const aCode = resolveTeamCode(m.away?.abbreviation || m.away?.shortName, m.away?.name);
  const hCode = resolveTeamCode(m.home?.abbreviation || m.home?.shortName, m.home?.name);
  const aScore = m.away?.score != null && m.away?.score !== "" ? Number(m.away.score) : null;
  const hScore = m.home?.score != null && m.home?.score !== "" ? Number(m.home.score) : null;
  const mappedStatus = status === "live" ? "live" : status === "upcoming" ? "upcoming" : "ft";
  const timeInput = m.date || m.status?.shortDetail || "";
  const timeParts = mappedStatus === "upcoming"
    ? formatMatchTimeParts(timeInput, { nowMs })
    : { startMs: parseSportsTimeMs(m.date, nowMs), startLabel: "", countdownText: "" };

  let matchedStream = null;
  if (mappedStatus === "live" && Array.isArray(streamPool) && streamPool.length) {
    const mockNba = { live: [m], recent: [], upcoming: [] };
    for (const s of streamPool) {
      if (!s?.sources?.length) continue;
      const hit = matchNbaToFixture({ ...s, category: s.category || "Basketball" }, mockNba);
      if (hit && String(hit.gameId) === String(m.gameId)) { matchedStream = s; break; }
    }
  }
  const sources = matchedStream?._entry?.sources || matchedStream?.sources || [];

  return {
    id: `nba-${m.gameId || `${aCode}-${hCode}`}`,
    providerId: m.gameId ? `nba-${m.gameId}` : "",
    sport: "basketball",
    status: mappedStatus,
    liveClock: mappedStatus === "live" ? `${m.status?.periodLabel || ""} ${m.status?.displayClock || ""}`.trim() : "",
    competition: "NBA",
    startLabel: timeParts.startLabel,
    countdownText: timeParts.countdownText,
    startMs: timeParts.startMs,
    home: {
      code: aCode,
      name: m.away?.name || aCode,
      shortName: m.away?.shortName || aCode,
      logo: m.away?.logo || null,
      score: Number.isFinite(aScore) ? aScore : null,
      overs: null,
      winner: mappedStatus === "ft" && Number.isFinite(aScore) && Number.isFinite(hScore) && aScore > hScore,
    },
    away: {
      code: hCode,
      name: m.home?.name || hCode,
      shortName: m.home?.shortName || hCode,
      logo: m.home?.logo || null,
      score: Number.isFinite(hScore) ? hScore : null,
      overs: null,
      winner: mappedStatus === "ft" && Number.isFinite(aScore) && Number.isFinite(hScore) && hScore > aScore,
    },
    statusLine: mappedStatus === "ft"
      ? (m.status?.shortDetail || "Final")
      : (mappedStatus === "upcoming"
        ? (timeParts.countdownText || m.status?.detail?.replace(/\bEST\b|\bEDT\b/gi, "").trim() || "")
        : (m.status?.detail || m.status?.shortDetail || "")),
    venue: m.venue?.fullName || m.venue?.city || "",
    canWatch: sources.length > 0,
    sources,
    scorecardTo: espnNbaCenterLink(m),
    scorecardLabel: "Match info",
    highlights: [],
    poster: matchedStream?._entry?.poster || null,
    raw: m,
  };
}

export function normalizeStreamEntryToMatch(entry, { isLive = true, cricbuzzData, footballData, nbaData, mbHighlights = [], nowMs = Date.now() } = {}) {
  if (!entry?.item) return null;
  const item = entry.item;
  const rawCat = item.category || item.event || entry.label || "";
  const ctx = { ...item, category: rawCat };
  const cbMatch = matchCricbuzzToFixture(ctx, cricbuzzData);
  const fbMatch = !cbMatch ? matchFootballToFixture(ctx, footballData) : null;
  const nbaMatch = !cbMatch && !fbMatch ? matchNbaToFixture(ctx, nbaData) : null;

  const sport = cbMatch
    ? "cricket"
    : fbMatch
      ? "football"
      : nbaMatch
        ? "basketball"
        : detectSportKey(rawCat || item.name);

  if (cbMatch) {
    const base = normalizeCricbuzzToMatch(
      cbMatch,
      isLive || cbMatch.isLive ? "live" : "upcoming",
      [{ ...item, category: rawCat, sources: entry.sources, _entry: entry }],
      mbHighlights
    );
    if (base) {
      return {
        ...base,
        canWatch: Array.isArray(entry.sources) && entry.sources.length > 0,
        sources: entry.sources || [],
        poster: entry.poster || base.poster,
      };
    }
  }
  if (fbMatch) {
    const base = normalizeFootballToMatch(
      fbMatch,
      isLive || fbMatch.isLive ? "live" : "upcoming",
      [{ ...item, category: rawCat, sources: entry.sources, _entry: entry }]
    );
    if (base) {
      return {
        ...base,
        canWatch: Array.isArray(entry.sources) && entry.sources.length > 0,
        sources: entry.sources || [],
        poster: entry.poster || base.poster,
      };
    }
  }
  if (nbaMatch) {
    const base = normalizeNbaToMatch(
      nbaMatch,
      isLive || nbaMatch.isLive ? "live" : "upcoming",
      [{ ...item, category: rawCat, sources: entry.sources, _entry: entry }]
    );
    if (base) {
      return {
        ...base,
        canWatch: Array.isArray(entry.sources) && entry.sources.length > 0,
        sources: entry.sources || [],
        poster: entry.poster || base.poster,
      };
    }
  }

  const sides = splitMatchTeams(item.name);
  const homeName = sides?.home || item.teamA || item.name || "Sports Event";
  const awayName = sides?.away || (item.teamB && item.teamB !== item.teamA ? item.teamB : "");
  const homeCode = resolveTeamCode("", homeName);
  const awayCode = awayName ? resolveTeamCode("", awayName) : "";
  const homeLogo = (sport === "cricket" && homeCode ? teamCrest(homeCode) : null) || item.logoA || item.teamAFlag || entry.poster || null;
  const awayLogo = (sport === "cricket" && awayCode ? teamCrest(awayCode) : null) || item.logoB || item.teamBFlag || null;
  const sources = Array.isArray(entry.sources) ? entry.sources : [];
  const rawStart = item.startMs || item.startTime || item.timeLabel || item.start || "";
  const timeParts = !isLive
    ? formatMatchTimeParts(rawStart, { nowMs })
    : { startMs: parseSportsTimeMs(rawStart, nowMs), startLabel: "", countdownText: "" };

  return {
    id: `stream-${safeFixtureKey(item) || item.id || homeCode}`,
    providerId: "",
    sport,
    status: isLive ? "live" : "upcoming",
    liveClock: "",
    competition: item.event || item.category || entry.label || "Live Sports",
    startLabel: timeParts.startLabel,
    countdownText: timeParts.countdownText,
    startMs: timeParts.startMs,
    home: {
      code: homeCode,
      name: homeName,
      shortName: homeCode,
      logo: homeLogo,
      score: null,
      overs: null,
      winner: false,
    },
    away: awayName
      ? {
          code: awayCode,
          name: awayName,
          shortName: awayCode,
          logo: awayLogo,
          score: null,
          overs: null,
          winner: false,
        }
      : null,
    statusLine: sources.length > 1
      ? `${sources.length} streams available`
      : (sources[0]?.label ? `Stream: ${sources[0].label}` : ""),
    venue: item.venue || "",
    canWatch: sources.length > 0,
    sources,
    scorecardTo: null,
    scorecardLabel: "Match info",
    highlights: [],
    poster: entry.poster || null,
    raw: item,
  };
}

function mergeMatchRecords(a, b) {
  const preferA = (a.sources?.length || 0) >= (b.sources?.length || 0);
  const base = preferA ? a : b;
  const other = preferA ? b : a;
  const mergedSources = [...(base.sources || [])];
  for (const s of other.sources || []) {
    if (s?.src && !mergedSources.some((x) => x.src === s.src)) {
      mergedSources.push(s);
    }
  }
  const hasHomeScore = a.home?.score != null && a.home?.score !== "";
  const home = hasHomeScore ? a.home : (b.home || base.home);
  const away = (a.away?.score != null && a.away?.score !== "") ? a.away : (b.away || base.away);
  return {
    ...other,
    ...base,
    providerId: base.providerId || other.providerId,
    home: {
      ...base.home,
      ...home,
      logo: home?.logo || base.home?.logo || other.home?.logo || null,
    },
    away: base.away || other.away
      ? {
          ...(other.away || {}),
          ...(base.away || {}),
          ...(away || {}),
          logo: away?.logo || base.away?.logo || other.away?.logo || null,
        }
      : null,
    statusLine: base.statusLine || other.statusLine || "",
    venue: base.venue || other.venue || "",
    scorecardTo: base.scorecardTo || other.scorecardTo || null,
    scorecardLabel: base.scorecardTo ? base.scorecardLabel : (other.scorecardLabel || base.scorecardLabel),
    highlights: base.highlights?.length ? base.highlights : (other.highlights || []),
    sources: mergedSources,
    canWatch: mergedSources.length > 0,
    poster: base.poster || other.poster || null,
    startMs: base.startMs || other.startMs || null,
  };
}

export function normalizeBcciToMatch(m, status = "live", encodeHashFn, bcciHighlights = {}, nowMs = Date.now()) {
  if (!m) return null;
  const hCode = resolveTeamCode(m.HomeTeamCode || m.FirstBattingTeamCode, m.HomeTeamName);
  const aCode = resolveTeamCode(m.AwayTeamCode || m.SecondBattingTeamCode, m.AwayTeamName);
  const homeIsFirst = String(m.FirstBattingTeamID) === String(m.HomeTeamID);
  const inn1 = m["1FallScore"] ? `${m["1FallScore"]}/${m["1FallWickets"]}` : null;
  const inn2 = m["2FallScore"] ? `${m["2FallScore"]}/${m["2FallWickets"]}` : null;
  const ov1 = m["1FallOvers"] ? `${m["1FallOvers"]} ov` : null;
  const ov2 = m["2FallOvers"] ? `${m["2FallOvers"]} ov` : null;
  const mappedStatus = status === "live" ? "live" : status === "upcoming" ? "upcoming" : "over";
  const parsedStart = parseBcciStartMs(m.MatchDate, m.CustomMatchTime || m.MatchTime);
  const timeParts = mappedStatus === "upcoming" && parsedStart
    ? formatMatchTimeParts(parsedStart, { nowMs })
    : { startLabel: "", countdownText: "" };
  const rawHi = bcciHighlights?.[m.MatchID];
  const highlights = Array.isArray(rawHi) ? rawHi : rawHi ? [rawHi] : [];

  const scorecardTo = typeof encodeHashFn === "function"
    ? `/match-center/${encodeHashFn({
        sport: "cricket",
        type: "bcci",
        homeCode: hCode,
        awayCode: aCode,
        leagueLabel: m.CompetitionName || "India Cricket",
        matchData: {
          MatchID: m.MatchID,
          CompetitionID: m.CompetitionID,
          MatchOrder: m.MatchOrder,
          CompetitionName: m.CompetitionName,
          HomeTeamName: m.HomeTeamName,
          AwayTeamName: m.AwayTeamName,
          MatchHomeTeamLogo: m.MatchHomeTeamLogo,
          MatchAwayTeamLogo: m.MatchAwayTeamLogo,
          HomeTeamCode: m.HomeTeamCode,
          AwayTeamCode: m.AwayTeamCode,
          MatchDate: m.MatchDate,
          MatchTime: m.MatchTime,
          GroundName: m.GroundName,
          MatchType: m.MatchType,
        },
      })}`
    : null;

  return {
    id: `ind-${mappedStatus}-${m.MatchID}`,
    providerId: m.MatchID ? `bcci-${m.MatchID}` : "",
    sport: "cricket",
    status: mappedStatus,
    liveClock: mappedStatus === "live" ? (m.MatchOrder || m.MatchType || "") : "",
    competition: m.CompetitionName || "India Cricket",
    startLabel: timeParts.startLabel,
    countdownText: timeParts.countdownText,
    startMs: parsedStart,
    home: {
      code: hCode,
      name: m.HomeTeamName || hCode,
      shortName: hCode,
      logo: m.MatchHomeTeamLogo || teamCrest(hCode) || null,
      score: homeIsFirst ? inn1 : inn2,
      overs: homeIsFirst ? ov1 : ov2,
      winner: false,
    },
    away: {
      code: aCode,
      name: m.AwayTeamName || aCode,
      shortName: aCode,
      logo: m.MatchAwayTeamLogo || teamCrest(aCode) || null,
      score: homeIsFirst ? inn2 : inn1,
      overs: homeIsFirst ? ov2 : ov1,
      winner: false,
    },
    statusLine: m.Comments || m.Commentss || (mappedStatus === "live" ? "In progress" : ""),
    venue: m.GroundName ? `${m.GroundName}${m.city ? `, ${m.city}` : ""}` : (m.city || ""),
    canWatch: false,
    sources: [],
    scorecardTo,
    scorecardLabel: "Scorecard",
    highlights,
    poster: null,
    raw: m,
  };
}

export function normalizeWt20ToMatch(m, status = "live", encodeHashFn, nowMs = Date.now()) {
  if (!m) return null;
  const score = m.scores?.[0];
  const hCode = resolveTeamCode(m.teama_short, m.teama_display_name);
  const aCode = resolveTeamCode(m.teamb_short, m.teamb_display_name);
  const mappedStatus = status === "live" ? "live" : status === "upcoming" ? "upcoming" : "over";
  const rawTime = m.start_date || (m.match_time_ist ? `${m.match_time_ist} IST` : "");
  const timeParts = mappedStatus === "upcoming"
    ? formatMatchTimeParts(rawTime, { nowMs })
    : { startMs: parseSportsTimeMs(rawTime, nowMs), startLabel: "", countdownText: "" };
  const scorecardTo = typeof encodeHashFn === "function"
    ? `/match-center/${encodeHashFn({
        sport: "cricket",
        type: "wt20",
        matchId: m.match_id,
        homeCode: hCode,
        awayCode: aCode,
        leagueLabel: "ICC WT20 WC 2026",
      })}`
    : null;

  return {
    id: `wt20-${mappedStatus}-${m.match_id}`,
    providerId: m.match_id ? `wt20-${m.match_id}` : "",
    sport: "cricket",
    status: mappedStatus,
    liveClock: "",
    competition: "ICC WT20 WC 2026",
    startLabel: timeParts.startLabel,
    countdownText: timeParts.countdownText,
    startMs: timeParts.startMs,
    home: {
      code: hCode,
      name: m.teama_display_name || hCode,
      shortName: hCode,
      logo: teamCrest(hCode) || null,
      score: score ? `${score.team_runs}/${score.team_wickets}` : null,
      overs: score?.team_overs ? `${score.team_overs} ov` : null,
      winner: false,
    },
    away: {
      code: aCode,
      name: m.teamb_display_name || aCode,
      shortName: aCode,
      logo: teamCrest(aCode) || null,
      score: null,
      overs: null,
      winner: false,
    },
    statusLine: m.match_result || (mappedStatus === "live" ? "In progress" : ""),
    venue: m.venue || "",
    canWatch: false,
    sources: [],
    scorecardTo,
    scorecardLabel: "Scorecard",
    highlights: [],
    poster: null,
    raw: m,
  };
}

export function buildMatchKeySet(matches = []) {
  const keys = new Set();
  for (const m of matches) {
    if (!m) continue;
    const idKey = buildMatchIdentityKey(m);
    if (idKey) keys.add(idKey);
    if (m.providerId) keys.add(String(m.providerId));
    const pairKey = buildMatchPairKey(m.home?.name, m.away?.name, m.home?.code, m.away?.code);
    if (pairKey) keys.add(`${m.sport}:pair:${pairKey}`);
  }
  return keys;
}

export function excludeMatchesByKeys(matches = [], keySet) {
  if (!keySet || keySet.size === 0) return matches;
  return matches.filter((m) => {
    if (!m) return false;
    const idKey = buildMatchIdentityKey(m);
    if (idKey && keySet.has(idKey)) return false;
    if (m.providerId && keySet.has(String(m.providerId))) return false;
    const pairKey = buildMatchPairKey(m.home?.name, m.away?.name, m.home?.code, m.away?.code);
    if (pairKey && keySet.has(`${m.sport}:pair:${pairKey}`)) return false;
    return true;
  });
}

export function isSameLocalDay(msA, msB = Date.now()) {
  if (!Number.isFinite(msA) || !Number.isFinite(msB)) return false;
  const a = new Date(msA);
  const b = new Date(msB);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function filterMatchList(matches = [], { sport = "all", status = "all", nowMs = Date.now() } = {}) {
  return (matches || []).filter((m) => {
    if (!m) return false;
    if (sport && sport !== "all" && m.sport !== sport) return false;
    if (!status || status === "all") return true;
    if (status === "live") return m.status === "live";
    if (status === "upcoming") return m.status === "upcoming";
    if (status === "finished") return m.status === "ft" || m.status === "over" || m.status === "finished";
    if (status === "today") {
      if (m.status === "live") return true;
      if (Number.isFinite(m.startMs)) return isSameLocalDay(m.startMs, nowMs);
      return /^today/i.test(String(m.startLabel || ""));
    }
    return true;
  });
}

export function buildAvailableSportTabs(allMatches = []) {
  const ORDER = [
    { id: "cricket", label: "Cricket" },
    { id: "football", label: "Football" },
    { id: "basketball", label: "Basketball (NBA)" },
    { id: "tennis", label: "Tennis" },
    { id: "other", label: "Other" },
  ];
  const counts = {};
  const liveCounts = {};
  let totalLive = 0;

  for (const m of allMatches) {
    if (!m) continue;
    const k = m.sport || "other";
    counts[k] = (counts[k] || 0) + 1;
    if (m.status === "live") {
      liveCounts[k] = (liveCounts[k] || 0) + 1;
      totalLive += 1;
    }
  }

  const tabs = [{ id: "all", label: "All", total: allMatches.length, live: totalLive }];
  for (const def of ORDER) {
    if ((counts[def.id] || 0) > 0) {
      tabs.push({
        id: def.id,
        label: def.label,
        total: counts[def.id] || 0,
        live: liveCounts[def.id] || 0,
      });
    }
  }
  return tabs;
}

export function dedupeMatches(matches = []) {
  const out = [];
  const keyToIdx = new Map();
  const pairToIdx = new Map();

  for (const m of matches) {
    if (!m) continue;
    const idKey = buildMatchIdentityKey(m);
    const pairKey = buildMatchPairKey(m.home?.name, m.away?.name, m.home?.code, m.away?.code);
    const fullPairKey = pairKey ? `${m.sport}:${pairKey}` : "";

    let existingIdx = keyToIdx.has(idKey) ? keyToIdx.get(idKey) : undefined;
    if (existingIdx === undefined && fullPairKey && pairToIdx.has(fullPairKey)) {
      existingIdx = pairToIdx.get(fullPairKey);
    }

    if (existingIdx !== undefined) {
      out[existingIdx] = mergeMatchRecords(out[existingIdx], m);
    } else {
      const idx = out.length;
      out.push(m);
      if (idKey) keyToIdx.set(idKey, idx);
      if (fullPairKey) pairToIdx.set(fullPairKey, idx);
    }
  }
  return out;
}
