import { encodeMatchHash } from "./matchHash.js";

const CLUB_ALIASES = {
  manutd: "manchester united", "man united": "manchester united", "man u": "manchester united", mun: "manchester united",
  mancity: "manchester city", "man city": "manchester city", mci: "manchester city",
  spurs: "tottenham hotspur", tottenham: "tottenham hotspur", tot: "tottenham hotspur",
  wolves: "wolverhampton wanderers", wolverhampton: "wolverhampton wanderers", wol: "wolverhampton wanderers",
  newcastle: "newcastle united", nufc: "newcastle united", new: "newcastle united",
  brighton: "brighton hove albion", bha: "brighton hove albion",
  "west ham": "west ham united", whu: "west ham united",
  "aston villa": "aston villa", avl: "aston villa",
  "crystal palace": "crystal palace", cry: "crystal palace",
  nottm: "nottingham forest", forest: "nottingham forest", nfo: "nottingham forest",
  barca: "barcelona", fcb: "barcelona", bar: "barcelona",
  "real madrid": "real madrid", rma: "real madrid",
  atletico: "atletico madrid", atm: "atletico madrid",
  psg: "paris saint germain", "paris sg": "paris saint germain",
  inter: "inter milan", internazionale: "inter milan",
  milan: "ac milan", "ac milan": "ac milan",
  juve: "juventus", bayern: "bayern munich", bvb: "borussia dortmund", dortmund: "borussia dortmund",
  ars: "arsenal", che: "chelsea", liv: "liverpool", eve: "everton", ful: "fulham", mil: "millwall",
  mbsg: "mohun bagan", "mohun bagan": "mohun bagan super giant",
  ebfc: "east bengal", bfc: "bengaluru", kbfc: "kerala blasters",
};

const STOPWORDS = new Set([
  "fc", "cf", "sc", "afc", "united", "city", "town", "rovers", "wanderers",
  "albion", "athletic", "sporting", "real", "inter", "club", "hotspur",
  "palace", "villa", "forest", "saint", "women", "ladies", "u21", "u19",
]);

function normClub(s) {
  const clean = String(s || "")
    .toLowerCase()
    .replace(/&amp;/g, " ")
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return CLUB_ALIASES[clean] || clean;
}

function clubMatchesSide(team, sideStr) {
  if (!team || !sideStr) return false;
  const sNorm = normClub(sideStr);
  const nNorm = normClub(team.name);
  const shNorm = normClub(team.shortName);
  const abNorm = normClub(team.abbreviation);
  if (!sNorm || !nNorm) return false;
  if (sNorm === nNorm || (shNorm && sNorm === shNorm) || (abNorm && sNorm === abNorm)) return true;
  if (nNorm.length >= 4 && !STOPWORDS.has(nNorm) && (` ${sNorm} `.includes(` ${nNorm} `) || ` ${nNorm} `.includes(` ${sNorm} `))) {
    return true;
  }
  const sToks = sNorm.split(" ").filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  const nToks = nNorm.split(" ").filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  if (!sToks.length || !nToks.length) return false;
  const shared = sToks.filter((t) => nToks.includes(t));
  const shorter = sToks.length <= nToks.length ? sToks : nToks;
  return shared.length > 0 && shared.length === shorter.length;
}

export function espnFootballCenterLink(m) {
  if (!m?.gameId) return "";
  const homeCode = m.home?.abbreviation || m.home?.shortName || m.home?.name || "Home";
  const awayCode = m.away?.abbreviation || m.away?.shortName || m.away?.name || "Away";
  return `/match-center/${encodeMatchHash({
    sport: "football",
    type: "espn_football",
    matchId: String(m.gameId),
    homeCode,
    awayCode,
    leagueLabel: m.league?.name || "Football",
    title: `${m.home?.name || homeCode} vs ${m.away?.name || awayCode}`,
  })}`;
}

export function matchFootballToFixture(itemOrTitle, payload) {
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
  const isWomQ = /\b(?:women'?s?|woman|female|ladies|femenino|wsl|a-league women)\b/i.test(ctxText);

  let sideA = teamA;
  let sideB = teamB;
  if (!sideA || !sideB) {
    const parts = raw.split(/\s+(?:vs\.?|v)\s+/i);
    if (parts.length >= 2) {
      sideA = parts[0].replace(/^.*?:\s*/, "").trim();
      sideB = parts[1].replace(/\s*[-–|:(].*$/, "").trim();
    }
  }
  if (!sideA || !sideB) return null;

  const candidates = all.filter((m) => {
    const mWom = /\b(?:women'?s?|woman|femenino)\b/i.test(
      `${m.league?.name || ""} ${m.home?.name || ""} ${m.away?.name || ""}`,
    );
    if (isWomQ !== mWom) return false;
    return (clubMatchesSide(m.home, sideA) && clubMatchesSide(m.away, sideB))
      || (clubMatchesSide(m.home, sideB) && clubMatchesSide(m.away, sideA));
  });
  candidates.sort((x, y) => Number(y.isLive) - Number(x.isLive) || Number(y.isFinished) - Number(x.isFinished));
  return candidates[0] || null;
}

export function splitFootballGoalsBySide(goals = [], homeId = "", awayId = "") {
  const home = [];
  const away = [];
  for (const g of Array.isArray(goals) ? goals : []) {
    if (g.side === "home" || (homeId && g.teamId === homeId)) home.push(g);
    else if (g.side === "away" || (awayId && g.teamId === awayId)) away.push(g);
  }
  return { home, away };
}
