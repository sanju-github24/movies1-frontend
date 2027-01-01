import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { X, RefreshCw, ExternalLink, Loader2, Film, Play } from "lucide-react";
import {
  fetchCricbuzzScorecard,
  fetchMovieboxCricketHighlights,
  matchHighlightsForCricbuzzMatch,
  cricbuzzMatchCenterLink,
  parseRecentOverBalls,
} from "../../utils/cricbuzz";
import { espnFootballCenterLink } from "../../utils/football";
import { espnNbaCenterLink } from "../../utils/nba";
import HighlightPlayer from "../HighlightPlayer";
import FootballScorecardView from "./FootballScorecardView";
import NbaScorecardView from "./NbaScorecardView";
import { codeForTeam, teamCrest } from "../../utils/teamCrest";

function TeamBadgeSmall({ team, shortCode }) {
  const code = shortCode || codeForTeam(team?.name) || String(team?.shortName || team?.name || "TM").slice(0, 3).toUpperCase();
  const crest = teamCrest(code);
  const [broken, setBroken] = useState(false);

  return (
    <div className="w-10 h-7 rounded bg-white/[0.08] ring-1 ring-white/15 overflow-hidden flex items-center justify-center shrink-0">
      {crest && !broken ? (
        <img
          src={crest}
          alt={code}
          className="w-full h-full object-cover"
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
        />
      ) : (
        <span className="text-[10px] font-black tracking-wider text-white/90">{code}</span>
      )}
    </div>
  );
}

function ballPillStyle(raw) {
  const up = String(raw || "").toUpperCase();
  if (up === "W") return "bg-red-600 text-white border-red-500";
  if (up === "6") return "bg-blue-600 text-white border-blue-500";
  if (up === "4") return "bg-emerald-600 text-white border-emerald-500";
  if (up.includes("WD") || up.includes("NB")) return "bg-amber-500/20 text-amber-300 border-amber-500/35";
  return "bg-white/[0.06] text-gray-200 border-white/10";
}

function formatTeamInningsSummary(team, inningsList = []) {
  const teamInn = inningsList.filter((i) => !team?.id || i.batTeamId === team.id);
  const used = teamInn.length ? teamInn : [];
  if (!used.length) return { score: "Yet to Bat", overs: "" };
  const last = used[used.length - 1];
  if (used.length === 1) {
    return {
      score: `${last.runs}-${last.wickets}`,
      overs: `(${last.overs})`,
    };
  }
  return {
    score: used.map((i) => `${i.runs}-${i.wickets}`).join(" & "),
    overs: `(${last.overs})`,
  };
}

/**
 * Hotstar-style dark mobile/compact scorecard docked beneath (or beside)
 * LiveViewer's active video stream when matched with Cricbuzz.
 */
export default function HotstarScorecardPanel({ matchId, sport = "cricket", matchMeta = null, onClose, onNavigateToCenter }) {
  const isFootball = sport === "football";
  const isNba = sport === "basketball" || sport === "nba";
  const isExternalEspn = isFootball || isNba;
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(!isExternalEspn);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState("scorecard");
  const [selInningsId, setSelInningsId] = useState(null);
  const [mbHighlights, setMbHighlights] = useState([]);
  const [hiModal, setHiModal] = useState(null);

  useEffect(() => {
    if (isExternalEspn) return undefined;
    let alive = true;
    fetchMovieboxCricketHighlights().then((items) => { if (alive && items?.length) setMbHighlights(items); }).catch(() => {});
    return () => { alive = false; };
  }, [isExternalEspn]);

  const load = useCallback(async (silent = false) => {
    if (!matchId || isExternalEspn) return;
    if (!silent) setLoading(true);
    setRefreshing(true);
    try {
      const sc = await fetchCricbuzzScorecard({ matchId, force: silent });
      if (sc?.available) {
        setData(sc);
        setSelInningsId((prev) => {
          if (prev != null && sc.innings?.some((i) => i.inningsId === prev)) return prev;
          return sc.innings?.[sc.innings.length - 1]?.inningsId || sc.innings?.[0]?.inningsId || 1;
        });
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [matchId, isExternalEspn]);

  useEffect(() => {
    if (isExternalEspn) return undefined;
    setData(null);
    setSelInningsId(null);
    load(false);
    const id = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        load(true);
      }
    }, 15_000);
    return () => clearInterval(id);
  }, [load, isExternalEspn]);

  if (isExternalEspn) {
    const centerHref = isNba
      ? (matchMeta?.gameId ? espnNbaCenterLink(matchMeta) : espnNbaCenterLink({ gameId: matchId }))
      : (matchMeta?.gameId ? espnFootballCenterLink(matchMeta) : espnFootballCenterLink({ gameId: matchId }));
    return (
      <div
        className="flex flex-col h-full bg-[#0b0d13] text-white select-text"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="px-4 py-3 border-b border-white/[0.07] bg-[#0e1119] flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h2 className="text-[15px] font-bold text-white truncate">
              {matchMeta?.name || (isNba ? "NBA Box Score" : "Football Scorecard")}
            </h2>
            {matchMeta?.league?.name && (
              <p className="text-xs text-gray-400 truncate">{matchMeta.league.name}</p>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {centerHref && (
              <Link
                to={centerHref}
                onClick={() => onNavigateToCenter?.()}
                className="min-h-9 px-2.5 rounded-full bg-white/[0.07] hover:bg-white/15 text-[11px] font-semibold text-gray-200 inline-flex items-center gap-1"
              >
                <span>Full</span>
                <ExternalLink className="w-3 h-3" />
              </Link>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close scorecard"
              className="min-h-9 min-w-9 flex items-center justify-center rounded-full text-gray-300 hover:text-white hover:bg-white/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-4">
          {isNba
            ? <NbaScorecardView gameId={matchId} compact />
            : <FootballScorecardView gameId={matchId} compact />}
        </div>
      </div>
    );
  }

  const header = data?.header || {};
  const innings = Array.isArray(data?.innings) ? data.innings : [];
  const t1 = innings[0]?.batTeamId
    ? ({ id: innings[0].batTeamId, name: innings[0].batTeamName, shortName: innings[0].batTeamShortName })
    : (data?.team1 || matchMeta?.team1 || {});
  const t2 = innings.find((i) => i.batTeamId && i.batTeamId !== t1.id)
    ? (() => {
        const second = innings.find((i) => i.batTeamId !== t1.id);
        return { id: second.batTeamId, name: second.batTeamName, shortName: second.batTeamShortName };
      })()
    : (data?.team1?.id && data.team1.id !== t1.id ? data.team1 : (data?.team2 || matchMeta?.team2 || {}));

  const leftCode = t1?.shortName || codeForTeam(t1?.name) || "T1";
  const rightCode = t2?.shortName || codeForTeam(t2?.name) || "T2";
  const leftSummary = formatTeamInningsSummary(t1, innings);
  const rightSummary = formatTeamInningsSummary(t2, innings);

  const activeInn = innings.find((i) => i.inningsId === selInningsId) || innings[innings.length - 1] || innings[0] || null;
  const mini = data?.miniscore || null;
  const overTokens = parseRecentOverBalls(mini?.recentOvsStats || "", mini?.overs);
  const centerHref = cricbuzzMatchCenterLink({
    matchId,
    seriesName: header.seriesName || matchMeta?.seriesName || "Cricket",
    team1: { name: t1?.name || leftCode, shortName: leftCode },
    team2: { name: t2?.name || rightCode, shortName: rightCode },
  });

  const matchHeading = [
    t1?.name && t2?.name ? `${t1.name} vs ${t2.name}` : `${leftCode} vs ${rightCode}`,
    header.matchDesc || matchMeta?.matchDesc,
  ].filter(Boolean).join(": ");

  const panelMatchMeta = {
    matchId,
    seriesName: header.seriesName || matchMeta?.seriesName || "",
    matchDesc: header.matchDesc || matchMeta?.matchDesc || "",
    matchFormat: header.matchFormat || "",
    team1: t1,
    team2: t2,
  };
  const panelHighlights = matchHighlightsForCricbuzzMatch(panelMatchMeta, mbHighlights);

  return (
    <div
      className="flex flex-col h-full bg-[#0b0d13] text-white select-text"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      {hiModal && (
        <HighlightPlayer
          mbSubjectId={hiModal.subjectId}
          title={hiModal.title}
          poster={hiModal.cover || ""}
          accent="#f59e0b"
          onClose={() => setHiModal(null)}
        />
      )}
      {/* Top match title & controls */}
      <div className="px-4 pt-3 pb-2 border-b border-white/[0.07] bg-[#0e1119] shrink-0">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] sm:text-base font-bold text-white leading-snug truncate">
              {matchHeading}
            </h2>
            {(header.seriesName || matchMeta?.seriesName) && (
              <p className="text-xs text-gray-400 truncate mt-0.5">
                {header.seriesName || matchMeta?.seriesName}
              </p>
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => load(true)}
              aria-label="Refresh scorecard"
              className="min-h-9 min-w-9 flex items-center justify-center rounded-full text-gray-400 hover:text-white hover:bg-white/10"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
            </button>
            {centerHref && (
              <Link
                to={centerHref}
                onClick={() => onNavigateToCenter?.()}
                aria-label="Open full Match Center"
                title="Open full Match Center"
                className="min-h-9 px-2.5 rounded-full bg-white/[0.07] hover:bg-white/15 text-[11px] font-semibold text-gray-200 inline-flex items-center gap-1"
              >
                <span>Full</span>
                <ExternalLink className="w-3 h-3" />
              </Link>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close scorecard"
              className="min-h-9 min-w-9 flex items-center justify-center rounded-full text-gray-300 hover:text-white hover:bg-white/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Hotstar-style underline tabs */}
        <div className="flex items-center gap-6 mt-2.5 -mb-2 overflow-x-auto no-scrollbar">
          {[
            { id: "scorecard", label: "Scorecard" },
            { id: "summary", label: "Summary" },
            ...(panelHighlights.length > 0 ? [{ id: "highlights", label: `Highlights (${panelHighlights.length})` }] : []),
          ].map((t) => {
            const on = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`relative pb-2.5 text-sm font-semibold whitespace-nowrap transition-colors ${
                  on ? "text-white" : "text-gray-400 hover:text-gray-200"
                }`}
              >
                {t.label}
                {on && <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-white" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable scorecard content */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
        {loading && !data ? (
          <div className="flex flex-col items-center justify-center py-14 gap-3 text-gray-400">
            <Loader2 className="w-6 h-6 animate-spin text-sky-400" />
            <p className="text-xs font-semibold uppercase tracking-wider">Loading scorecard…</p>
          </div>
        ) : !data?.available ? (
          <div className="p-6 text-center text-sm text-gray-400">
            Live scorecard details are not available yet.
          </div>
        ) : (
          <div className="p-3 sm:p-4 space-y-3">
            {/* Hero score card */}
            <div className="rounded-xl bg-[#141720] border border-white/[0.07] p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                {/* Left team */}
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex flex-col items-center gap-1">
                    <TeamBadgeSmall team={t1} shortCode={leftCode} />
                    <span className="text-[11px] font-bold text-gray-400">{leftCode}</span>
                  </div>
                  <div>
                    <p className="text-xl font-extrabold text-white tabular-nums leading-none">
                      {leftSummary.score}
                    </p>
                    {leftSummary.overs && (
                      <p className="text-xs text-gray-400 mt-1 tabular-nums">{leftSummary.overs}</p>
                    )}
                  </div>
                </div>

                {/* Right team */}
                <div className="flex items-center gap-2.5 min-w-0 text-right">
                  <div>
                    <p className={`text-base sm:text-xl font-extrabold tabular-nums leading-none ${
                      rightSummary.score === "Yet to Bat" ? "text-gray-300 font-semibold" : "text-white"
                    }`}>
                      {rightSummary.score}
                    </p>
                    {rightSummary.overs && (
                      <p className="text-xs text-gray-400 mt-1 tabular-nums">{rightSummary.overs}</p>
                    )}
                  </div>
                  <div className="flex flex-col items-center gap-1">
                    <TeamBadgeSmall team={t2} shortCode={rightCode} />
                    <span className="text-[11px] font-bold text-gray-400">{rightCode}</span>
                  </div>
                </div>
              </div>

              {(header.status || header.toss) && (
                <p className="text-center text-xs font-medium text-gray-300">
                  {header.status || header.toss}
                </p>
              )}

              {/* Over balls strip */}
              {overTokens.length > 0 && (
                <div className="flex items-center justify-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
                  {overTokens.slice(-14).map((tok, i) => (
                    tok.kind === "sep" ? (
                      <span
                        key={`sep-${i}`}
                        className="px-1.5 text-[11px] font-semibold text-gray-500 border-l border-white/10"
                      >
                        {tok.label}
                      </span>
                    ) : (
                      <span
                        key={`b-${i}`}
                        className={`min-w-[26px] h-[26px] px-1.5 rounded-md border text-[11px] font-bold inline-flex items-center justify-center shrink-0 ${ballPillStyle(tok.raw)}`}
                      >
                        {tok.label}
                      </span>
                    )
                  ))}
                </div>
              )}

              {/* Active crease summary */}
              {(mini?.striker?.name || mini?.bowler?.name) && (
                <div className="pt-2 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-3 text-gray-200 min-w-0 truncate">
                    {mini.striker?.name && (
                      <span className="truncate">
                        <span className="text-gray-400">{mini.striker.name}</span>{" "}
                        <strong className="text-white tabular-nums">{mini.striker.runs} ({mini.striker.balls})</strong>
                      </span>
                    )}
                    {mini.nonStriker?.name && (
                      <span className="truncate">
                        <span className="text-gray-400">{mini.nonStriker.name}</span>{" "}
                        <strong className="text-white tabular-nums">{mini.nonStriker.runs} ({mini.nonStriker.balls})</strong>
                      </span>
                    )}
                  </div>
                  {mini.bowler?.name && (
                    <div className="text-gray-300 shrink-0 tabular-nums">
                      <span className="text-gray-400">{mini.bowler.name}</span>{" "}
                      <strong className="text-white">{mini.bowler.runs}/{mini.bowler.wickets} ({mini.bowler.overs})</strong>
                    </div>
                  )}
                </div>
              )}
            </div>

            {activeTab === "highlights" ? (
              <div className="space-y-2.5">
                {panelHighlights.map((clip) => (
                  <button
                    key={clip.subjectId}
                    type="button"
                    onClick={() => setHiModal(clip)}
                    className="w-full flex items-center gap-3 rounded-xl bg-[#11141c] border border-white/[0.08] hover:border-amber-400/40 p-2 text-left transition cursor-pointer"
                  >
                    <div className="relative w-24 aspect-video rounded-lg overflow-hidden bg-black/70 shrink-0">
                      {clip.cover && (
                        <img
                          src={clip.cover}
                          alt=""
                          className="w-full h-full object-cover"
                          referrerPolicy="no-referrer"
                          onError={(ev) => { ev.currentTarget.style.display = "none"; }}
                        />
                      )}
                      <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
                        <Play className="w-4 h-4 text-white fill-current" />
                      </div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-white line-clamp-2">{clip.title}</p>
                      <span className="inline-flex items-center gap-1 text-[10px] text-amber-300 font-semibold mt-1">
                        <Film className="w-3 h-3" /> Play Highlight
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            ) : activeTab === "scorecard" ? (
              <>
                {/* Innings team selector bar */}
                {innings.length > 0 && (
                  <div className="grid grid-cols-2 rounded-lg bg-[#141720] border border-white/[0.07] overflow-hidden">
                    {innings.slice(0, 4).map((inn) => {
                      const on = activeInn?.inningsId === inn.inningsId;
                      return (
                        <button
                          key={inn.inningsId}
                          type="button"
                          onClick={() => setSelInningsId(inn.inningsId)}
                          className={`relative py-2.5 px-3 text-xs font-bold uppercase tracking-wide transition-colors ${
                            on ? "text-white bg-white/[0.04]" : "text-gray-400 hover:text-gray-200"
                          }`}
                        >
                          <span>{inn.batTeamShortName || inn.batTeamName}</span>
                          {innings.length > 2 ? ` · ${inn.inningsId}` : ""}
                          {on && <span className="absolute inset-x-0 bottom-0 h-0.5 bg-white" />}
                        </button>
                      );
                    })}
                    {innings.length === 1 && rightCode && (
                      <div className="py-2.5 px-3 text-xs font-bold uppercase tracking-wide text-gray-500 text-center">
                        {rightCode}
                      </div>
                    )}
                  </div>
                )}

                {/* Batting table */}
                {activeInn && (
                  <div className="rounded-xl bg-[#11141c] border border-white/[0.07] overflow-hidden">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-white/[0.07] text-[10px] font-bold uppercase tracking-wider text-gray-400">
                          <th className="py-2.5 pl-3 text-left">Batting</th>
                          <th className="py-2.5 px-2 text-right">R</th>
                          <th className="py-2.5 px-2 text-right">B</th>
                          <th className="py-2.5 px-2 text-right">4s</th>
                          <th className="py-2.5 px-2 text-right">6s</th>
                          <th className="py-2.5 pr-3 pl-2 text-right">SR</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeInn.batsmen.map((b, i) => (
                          <tr key={b.id || i} className="border-b border-white/[0.04]">
                            <td className="py-2.5 pl-3 pr-2">
                              <p className="font-semibold text-white leading-tight">
                                {b.name}
                                {b.isCaptain ? " (c)" : ""}
                                {b.isKeeper ? " (wk)" : ""}
                              </p>
                              <p className={`text-[11px] mt-0.5 leading-snug ${b.isNotOut ? "text-emerald-400/90" : "text-gray-400"}`}>
                                {b.outDesc}
                              </p>
                            </td>
                            <td className="py-2.5 px-2 text-right font-bold text-white tabular-nums align-top">{b.runs}</td>
                            <td className="py-2.5 px-2 text-right text-gray-300 tabular-nums align-top">{b.balls}</td>
                            <td className="py-2.5 px-2 text-right text-gray-300 tabular-nums align-top">{b.fours}</td>
                            <td className="py-2.5 px-2 text-right text-gray-300 tabular-nums align-top">{b.sixes}</td>
                            <td className="py-2.5 pr-3 pl-2 text-right text-gray-400 tabular-nums align-top">{b.strikeRate}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>

                    {/* Extras & Total footer */}
                    <div className="px-3 py-2.5 border-t border-white/[0.06] flex items-center justify-between text-xs text-gray-300 bg-white/[0.02]">
                      <span>
                        Extras <strong className="text-white ml-1">{activeInn.extras?.total ?? 0}</strong>
                        <span className="text-[11px] text-gray-500 ml-1.5">
                          (b {activeInn.extras?.byes ?? 0}, lb {activeInn.extras?.legByes ?? 0}, w {activeInn.extras?.wides ?? 0}, nb {activeInn.extras?.noBalls ?? 0})
                        </span>
                      </span>
                      <span className="font-bold text-white tabular-nums">
                        {activeInn.runs}/{activeInn.wickets} ({activeInn.overs})
                      </span>
                    </div>

                    {activeInn.didNotBat?.length > 0 && (
                      <div className="px-3 py-2 border-t border-white/[0.05] text-[11px] text-gray-400">
                        <span className="text-gray-500 font-semibold mr-1.5">Did not bat:</span>
                        {activeInn.didNotBat.map((p) => p.name).join(", ")}
                      </div>
                    )}
                  </div>
                )}

                {/* Bowling table */}
                {activeInn?.bowlers?.length > 0 && (
                  <div className="rounded-xl bg-[#11141c] border border-white/[0.07] overflow-hidden">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-white/[0.07] text-[10px] font-bold uppercase tracking-wider text-gray-400">
                          <th className="py-2.5 pl-3 text-left">Bowling</th>
                          <th className="py-2.5 px-2 text-right">O</th>
                          <th className="py-2.5 px-2 text-right">M</th>
                          <th className="py-2.5 px-2 text-right">R</th>
                          <th className="py-2.5 px-2 text-right">W</th>
                          <th className="py-2.5 pr-3 pl-2 text-right">ER</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeInn.bowlers.map((bw, i) => (
                          <tr key={bw.id || i} className="border-b border-white/[0.04]">
                            <td className="py-2.5 pl-3 pr-2 font-semibold text-white">{bw.name}</td>
                            <td className="py-2.5 px-2 text-right text-gray-300 tabular-nums">{bw.overs}</td>
                            <td className="py-2.5 px-2 text-right text-gray-400 tabular-nums">{bw.maidens}</td>
                            <td className="py-2.5 px-2 text-right text-gray-200 tabular-nums">{bw.runs}</td>
                            <td className="py-2.5 px-2 text-right font-bold text-emerald-400 tabular-nums">{bw.wickets}</td>
                            <td className="py-2.5 pr-3 pl-2 text-right text-gray-400 tabular-nums">{bw.economy}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            ) : (
              /* Summary tab: match info, FOW, POTM */
              <div className="space-y-3">
                <div className="rounded-xl bg-[#11141c] border border-white/[0.07] divide-y divide-white/[0.05] text-xs">
                  {header.toss && (
                    <div className="flex justify-between gap-3 px-3.5 py-2.5">
                      <span className="text-gray-400">Toss</span>
                      <span className="text-right font-medium text-white">{header.toss}</span>
                    </div>
                  )}
                  {(header.venue || header.city) && (
                    <div className="flex justify-between gap-3 px-3.5 py-2.5">
                      <span className="text-gray-400">Venue</span>
                      <span className="text-right font-medium text-white">
                        {[header.venue, header.city].filter(Boolean).join(", ")}
                      </span>
                    </div>
                  )}
                  {header.potm?.name && (
                    <div className="flex justify-between gap-3 px-3.5 py-2.5">
                      <span className="text-gray-400">Player of the Match</span>
                      <span className="text-right font-semibold text-amber-300">{header.potm.name}</span>
                    </div>
                  )}
                  {mini?.crr > 0 && (
                    <div className="flex justify-between gap-3 px-3.5 py-2.5">
                      <span className="text-gray-400">Run Rate</span>
                      <span className="text-right font-semibold text-emerald-400">
                        CRR {mini.crr}{mini.rrr > 0 ? ` · RRR ${mini.rrr}` : ""}
                      </span>
                    </div>
                  )}
                </div>

                {activeInn?.wicketsData?.length > 0 && (
                  <div className="rounded-xl bg-[#11141c] border border-white/[0.07] p-3.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-2">
                      Fall of Wickets ({activeInn.batTeamShortName || activeInn.batTeamName})
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {activeInn.wicketsData.map((w) => (
                        <span
                          key={w.wktNbr}
                          className="rounded-lg bg-white/[0.05] border border-white/[0.08] px-2.5 py-1 text-[11px] text-gray-200 tabular-nums"
                        >
                          <strong className="text-white">{w.wktRuns}/{w.wktNbr}</strong> ({w.batName}, {w.wktOver})
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
