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
  sa: "south africa", rsa: "south africa",
  wi: "west indies", windies: "west indies",
  ind: "india", aus: "australia", pak: "pakistan",
  nz: "new zealand", eng: "england", sl: "sri lanka",
  ban: "bangladesh", afg: "afghanistan", ire: "ireland",
  zim: "zimbabwe", sco: "scotland", ned: "netherlands",
  indw: "india women", "india w": "india women",
  rsaw: "south africa women", "south africa w": "south africa women",
  ausw: "australia women", "australia w": "australia women",
  engw: "england women", "england w": "england women",
  hbh: "hobart hurricanes", brh: "brisbane heat",
  sys: "sydney sixers", mlr: "melbourne renegades",
  ads: "adelaide strikers", mls: "melbourne stars",
  syt: "sydney thunder", prs: "perth scorchers",
  csk: "chennai super kings", mi: "mumbai indians",
  rcb: "royal challengers bengaluru", kkr: "kolkata knight riders",
  srh: "sunrisers hyderabad", rr: "rajasthan royals",
  dc: "delhi capitals", pbks: "punjab kings",
  gt: "gujarat titans", lsg: "lucknow super giants",
};

function normTeamStr(s) {
  const clean = String(s || "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b(?:live|hd|match|t20i?|odi|test|bbl|ipl|sa20|wpl|psl)\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return CB_SIDE_ALIASES[clean] || clean;
}

function sideMatchesTeam(sideText, team) {
  if (!sideText || !team) return false;
  const sideNorm = normTeamStr(sideText);
  const fullNorm = normTeamStr(team.name);
  const shortNorm = normTeamStr(team.shortName);
  if (!sideNorm) return false;
  if (sideNorm === fullNorm || sideNorm === shortNorm) return true;
  if (fullNorm.length >= 4 && (sideNorm.includes(fullNorm) || fullNorm.includes(sideNorm))) return true;
  const fullTokens = fullNorm.split(" ").filter((w) => w.length >= 4);
  const sideTokens = sideNorm.split(" ");
  if (fullTokens.some((t) => sideTokens.includes(t))) return true;
  return false;
}

/**
 * Match a stream/card title (or { name, teamA, teamB }) against Cricbuzz live,
 * recently completed ("overed"), and upcoming matches.
 */
export function matchCricbuzzToFixture(itemOrTitle, payload) {
  if (!payload) return null;
  const all = [
    ...(Array.isArray(payload.live) ? payload.live : []),
    ...(Array.isArray(payload.recent) ? payload.recent : []),
    ...(Array.isArray(payload.upcoming) ? payload.upcoming : []),
  ];
  if (!all.length) return null;

  const title = typeof itemOrTitle === "string" ? itemOrTitle : (itemOrTitle?.name || itemOrTitle?.title || "");
  const teamA = typeof itemOrTitle === "object" ? (itemOrTitle?.teamA || "") : "";
  const teamB = typeof itemOrTitle === "object" ? (itemOrTitle?.teamB || "") : "";
  const sides = (teamA && teamB) ? { home: teamA, away: teamB } : splitTeamPair(title);

  const now = Date.now();
  const proximity = (m) => {
    if (m.isLive) return -1;
    const ts = Number(m.endDate || m.startDate || 0);
    if (ts > 0) return Math.abs(ts - now);
    return m.isFinished ? 1e12 : 2e12;
  };

  if (sides) {
    const candidates = all.filter((m) => (
      (sideMatchesTeam(sides.home, m.team1) && sideMatchesTeam(sides.away, m.team2))
      || (sideMatchesTeam(sides.home, m.team2) && sideMatchesTeam(sides.away, m.team1))
    ));
    if (candidates.length) {
      candidates.sort((a, b) => proximity(a) - proximity(b));
      return candidates[0];
    }
  }

  const cleanTitle = normTeamStr(title);
  if (cleanTitle.length >= 6) {
    return all.find((m) => {
      const n1 = normTeamStr(m.team1?.name);
      const n2 = normTeamStr(m.team2?.name);
      return n1.length >= 4 && n2.length >= 4 && cleanTitle.includes(n1) && cleanTitle.includes(n2);
    }) || null;
  }
  return null;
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
