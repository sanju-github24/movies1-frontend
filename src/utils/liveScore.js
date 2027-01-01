import { useEffect, useState } from "react";
import { backendUrl } from "./api";
import { splitTeams } from "./liveTabs";
import { fetchCricbuzzMatches, matchCricbuzzToFixture } from "./cricbuzz";

const normTeam = (s) => String(s || "")
  .toLowerCase()
  .replace(/\b(women|wom|u-?19s?|under[- ]?19s?|men|team)\b/g, "")
  .replace(/[^a-z0-9]+/g, " ")
  .trim();

export function matchTitleSimilarity(matchTitle, candidate) {
  const hay = `${candidate?.MatchName || ""} ${candidate?.HomeTeamName || ""} ${candidate?.AwayTeamName || ""}`.toLowerCase();
  const sides = splitTeams(matchTitle);
  if (sides) {
    const h = normTeam(sides.home);
    const a = normTeam(sides.away);
    if (h && a && hay.includes(h) && hay.includes(a)) return 2;
  }
  const clean = normTeam(matchTitle);
  if (clean && clean.length >= 4 && hay.includes(clean)) return 1;
  return 0;
}

export function formatBcciScoreSummary(m) {
  if (!m) return null;
  const venue = String(m.GroundName || m.GroundCity || "").split(",")[0].trim();
  const comp = String(m.CompetitionName || "").trim();
  const fmt = String(m.MatchType || "").replace(/Tests?/i, "Test").trim();
  const ord = String(m.MatchOrder || "").replace(/\bMatch\s*0\b/i, "").trim();
  const result = String(m.MatchResult || "").trim();
  const teams = [m.FirstBattingTeamCode || m.HomeTeamName, m.SecondBattingTeamCode || m.AwayTeamName].filter(Boolean).join(" vs ");
  const contextLine = [fmt, ord, venue || comp].filter(Boolean).join(" · ");

  const inn1 = m.FirstBattingSummary
    ? `${m.FirstBattingTeamCode || m.HomeTeamName || ""} ${m.FirstBattingSummary}`.trim()
    : "";
  const inn2 = m.SecondBattingSummary
    ? `${m.SecondBattingTeamCode || m.AwayTeamName || ""} ${m.SecondBattingSummary}`.trim()
    : "";
  const rawScore = [inn1, inn2].filter(Boolean).join(" · ");
  const scoreLine = rawScore && rawScore !== result ? rawScore : "";

  return {
    teams,
    result,
    contextLine,
    scoreLine,
    updatedAt: Date.now(),
  };
}

export function formatCricbuzzTickerSummary(m) {
  if (!m) return null;
  const teams = [m.team1?.shortName || m.team1?.name, m.team2?.shortName || m.team2?.name].filter(Boolean).join(" vs ");
  const contextLine = [m.matchFormat, m.matchDesc, m.venue?.city || m.seriesName].filter(Boolean).join(" · ");
  const scoreLine = m.scoreSummary || m.status || "";
  return {
    teams,
    result: m.status || "",
    contextLine,
    scoreLine,
    matchId: m.matchId,
    updatedAt: Date.now(),
  };
}

/**
 * Fetches & refreshes live cricket match score/context from /api/cricbuzz/matches
 * (all International, League, Domestic, Women) and /api/bcci/live every intervalMs
 * only while the tab is visible.
 */
export function useLiveScoreTicker({ title = "", enabled = false, intervalMs = 20_000 } = {}) {
  const [score, setScore] = useState(null);
  const [ageSec, setAgeSec] = useState(0);

  useEffect(() => {
    if (!enabled || !title) {
      setScore(null);
      return undefined;
    }
    let alive = true;

    const load = async () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      try {
        const [cbRes, bcciRes] = await Promise.allSettled([
          fetchCricbuzzMatches(),
          fetch(`${backendUrl}/api/bcci/live`, { signal: AbortSignal.timeout?.(8000) }).then((r) => (r.ok ? r.json() : null)),
        ]);

        if (!alive) return;

        const cbPayload = cbRes.status === "fulfilled" ? cbRes.value : null;
        const cbMatch = cbPayload ? matchCricbuzzToFixture(title, cbPayload) : null;
        if (cbMatch && (cbMatch.scoreSummary || cbMatch.status)) {
          setScore(formatCricbuzzTickerSummary(cbMatch));
          return;
        }

        const list = bcciRes.status === "fulfilled" && Array.isArray(bcciRes.value?.liveMatches)
          ? bcciRes.value.liveMatches
          : [];
        let best = null;
        let bestRank = 0;
        for (const m of list) {
          const rank = matchTitleSimilarity(title, m);
          if (rank > bestRank) { bestRank = rank; best = m; }
        }
        if (best) setScore(formatBcciScoreSummary(best));
      } catch { /* non-fatal */ }
    };

    load();
    const poll = setInterval(load, Math.max(20_000, intervalMs));
    const onVis = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      alive = false;
      clearInterval(poll);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [title, enabled, intervalMs]);

  useEffect(() => {
    if (!score?.updatedAt) return undefined;
    const updateAge = () => setAgeSec(Math.max(0, Math.round((Date.now() - score.updatedAt) / 1000)));
    updateAge();
    const id = setInterval(updateAge, 5000);
    return () => clearInterval(id);
  }, [score?.updatedAt]);

  return score ? { ...score, ageSec } : null;
}
