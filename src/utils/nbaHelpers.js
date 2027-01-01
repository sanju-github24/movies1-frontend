import { encodeMatchHash } from "./matchHash.js";

const NBA_TEAM_ALIASES = {
  atl: "atlanta hawks", hawks: "atlanta hawks", atlanta: "atlanta hawks",
  bos: "boston celtics", celtics: "boston celtics", boston: "boston celtics",
  bkn: "brooklyn nets", nets: "brooklyn nets", brooklyn: "brooklyn nets",
  cha: "charlotte hornets", hornets: "charlotte hornets", charlotte: "charlotte hornets",
  chi: "chicago bulls", bulls: "chicago bulls", chicago: "chicago bulls",
  cle: "cleveland cavaliers", cavs: "cleveland cavaliers", cavaliers: "cleveland cavaliers", cleveland: "cleveland cavaliers",
  det: "detroit pistons", pistons: "detroit pistons", detroit: "detroit pistons",
  ind: "indiana pacers", pacers: "indiana pacers", indiana: "indiana pacers",
  mia: "miami heat", heat: "miami heat", miami: "miami heat",
  mil: "milwaukee bucks", bucks: "milwaukee bucks", milwaukee: "milwaukee bucks",
  ny: "new york knicks", nyk: "new york knicks", knicks: "new york knicks", "new york": "new york knicks",
  orl: "orlando magic", magic: "orlando magic", orlando: "orlando magic",
  phi: "philadelphia 76ers", "76ers": "philadelphia 76ers", sixers: "philadelphia 76ers", philadelphia: "philadelphia 76ers",
  tor: "toronto raptors", raptors: "toronto raptors", toronto: "toronto raptors",
  wsh: "washington wizards", was: "washington wizards", wizards: "washington wizards", washington: "washington wizards",
  dal: "dallas mavericks", mavs: "dallas mavericks", mavericks: "dallas mavericks", dallas: "dallas mavericks",
  den: "denver nuggets", nuggets: "denver nuggets", denver: "denver nuggets",
  gsw: "golden state warriors", gs: "golden state warriors", warriors: "golden state warriors", "golden state": "golden state warriors",
  hou: "houston rockets", rockets: "houston rockets", houston: "houston rockets",
  lac: "la clippers", clippers: "la clippers", "los angeles clippers": "la clippers",
  lal: "los angeles lakers", lakers: "los angeles lakers", "la lakers": "los angeles lakers",
  mem: "memphis grizzlies", grizzlies: "memphis grizzlies", memphis: "memphis grizzlies",
  min: "minnesota timberwolves", timberwolves: "minnesota timberwolves", wolves: "minnesota timberwolves", minnesota: "minnesota timberwolves",
  no: "new orleans pelicans", nop: "new orleans pelicans", pelicans: "new orleans pelicans", "new orleans": "new orleans pelicans",
  okc: "oklahoma city thunder", thunder: "oklahoma city thunder", "oklahoma city": "oklahoma city thunder",
  phx: "phoenix suns", suns: "phoenix suns", phoenix: "phoenix suns",
  por: "portland trail blazers", blazers: "portland trail blazers", "trail blazers": "portland trail blazers", portland: "portland trail blazers",
  sac: "sacramento kings", kings: "sacramento kings", sacramento: "sacramento kings",
  sa: "san antonio spurs", sas: "san antonio spurs", spurs: "san antonio spurs", "san antonio": "san antonio spurs",
  utah: "utah jazz", uta: "utah jazz", jazz: "utah jazz",
};

function normNbaTeam(s) {
  const clean = String(s || "")
    .toLowerCase()
    .replace(/&amp;/g, " ")
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return NBA_TEAM_ALIASES[clean] || clean;
}

function nbaTeamMatchesSide(team, sideStr) {
  if (!team || !sideStr) return false;
  const sNorm = normNbaTeam(sideStr);
  const nNorm = normNbaTeam(team.name);
  const shNorm = normNbaTeam(team.shortName);
  const abNorm = normNbaTeam(team.abbreviation);
  if (!sNorm || !nNorm) return false;
  if (sNorm === nNorm || (shNorm && sNorm === shNorm) || (abNorm && sNorm === abNorm)) return true;
  if (nNorm.includes(sNorm) || sNorm.includes(nNorm)) return true;
  return false;
}

export function espnNbaCenterLink(m) {
  if (!m?.gameId) return "";
  const awayCode = m.away?.abbreviation || m.away?.shortName || m.away?.name || "Away";
  const homeCode = m.home?.abbreviation || m.home?.shortName || m.home?.name || "Home";
  return `/match-center/${encodeMatchHash({
    sport: "basketball",
    type: "espn_nba",
    matchId: String(m.gameId),
    homeCode: awayCode,
    awayCode: homeCode,
    leagueLabel: m.league?.name || "NBA",
    title: `${m.away?.name || awayCode} vs ${m.home?.name || homeCode}`,
  })}`;
}

export function matchNbaToFixture(itemOrTitle, payload) {
  if (!payload) return null;
  const seen = new Map();
  for (const arr of [payload.live, payload.recent, payload.upcoming]) {
    if (!Array.isArray(arr)) continue;
    for (const m of arr) {
      if (m?.gameId && !seen.has(m.gameId)) seen.set(m.gameId, m);
    }
  }
  const all = [...seen.values()];
  if (!all.length) return null;

  const input = typeof itemOrTitle === "string" ? { title: itemOrTitle } : (itemOrTitle || {});
  const raw = String(input.title || input.name || "").trim();
  const teamA = String(input.teamA || "").trim();
  const teamB = String(input.teamB || "").trim();
  const ctxText = `${raw} ${input.event || ""} ${input.category || ""} ${teamA} ${teamB}`.trim();

  // Reject women's/WNBA queries against men's NBA fixtures
  if (/\b(?:wnba|women'?s?|woman|ladies)\b/i.test(ctxText)) return null;
  // Require both sides unless separated clearly; guards football "Tottenham Spurs" unless paired with an NBA team
  let sideA = teamA;
  let sideB = teamB;
  if (!sideA || !sideB) {
    const parts = raw.split(/\s+(?:vs\.?|v|at|@)\s+/i);
    if (parts.length >= 2) {
      sideA = parts[0].replace(/^.*?:\s*/, "").trim();
      sideB = parts[1].replace(/\s*[-–|:(].*$/, "").trim();
    }
  }
  if (!sideA || !sideB) return null;

  const hits = all.filter((m) => (
    (nbaTeamMatchesSide(m.home, sideA) && nbaTeamMatchesSide(m.away, sideB))
    || (nbaTeamMatchesSide(m.home, sideB) && nbaTeamMatchesSide(m.away, sideA))
  ));
  hits.sort((x, y) => Number(y.isLive) - Number(x.isLive) || Number(y.isFinished) - Number(x.isFinished));
  return hits[0] || null;
}
