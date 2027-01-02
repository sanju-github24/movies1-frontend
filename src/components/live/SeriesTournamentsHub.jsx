import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Calendar, Play, ClipboardList, ChevronRight, ChevronLeft,
  Trophy, Table2, Radio, Clock3, Film, Loader2, X,
} from "lucide-react";
import {
  cricbuzzMatchCenterLink,
  cricbuzzTeamLogo,
  extractSeriesCardMeta,
  fetchCricbuzzSeriesDetails,
  joinSeriesWithStreams,
  matchHighlightsForCricbuzzMatch,
} from "../../utils/cricbuzz";
import { codeForTeam, teamCrest } from "../../utils/teamCrest";
import { isSameLocalDay } from "../../utils/sportsNormalize";
import { formatMatchTimeParts } from "../../utils/sportsTime";
import { useSessionUiState, readSessionUi, writeSessionUi } from "../../utils/sessionUiState";

export function formatSeriesKickoff(startMs, fallbackDate) {
  const { startLabel, countdownText } = formatMatchTimeParts(startMs || fallbackDate);
  if (countdownText && startLabel) return `${startLabel} · ${countdownText}`;
  return countdownText || startLabel || "Scheduled";
}

export function SeriesMatchCard({ match, onWatch, onPlayHighlight }) {
  const t1Name = match.team1?.name || match.team1?.shortName || "TBA";
  const t2Name = match.team2?.name || match.team2?.shortName || "TBA";
  const t1Code = match.team1?.shortName || codeForTeam(t1Name) || t1Name.slice(0, 3).toUpperCase();
  const t2Code = match.team2?.shortName || codeForTeam(t2Name) || t2Name.slice(0, 3).toUpperCase();
  const t1Logo = teamCrest(t1Code, cricbuzzTeamLogo(match.team1?.imageId));
  const t2Logo = teamCrest(t2Code, cricbuzzTeamLogo(match.team2?.imageId));
  const sources = match.streamItem?._entry?.sources || [];
  const isCardLive = Boolean(match.isLive || (match.hasStream && match.streamItem?._isLiveFeed));
  const hasPlayable = isCardLive && match.hasStream && sources.length > 0;
  const highlights = Array.isArray(match.highlights) ? match.highlights : [];
  const venueLine = [match.venue?.ground, match.venue?.city].filter(Boolean).join(", ");
  const kickoff = formatSeriesKickoff(match.startDate, match.scheduleDate);

  return (
    <div
      className={`group flex flex-col justify-between rounded-xl bg-white/[0.03] border p-3.5 transition-colors ${
        isCardLive
          ? "border-red-500/35 hover:border-red-400/55 bg-white/[0.04]"
          : "border-white/[0.08] hover:border-white/20 hover:bg-white/[0.05]"
      }`}
    >
      <div
        onClick={hasPlayable ? () => onWatch(match) : undefined}
        className={hasPlayable ? "cursor-pointer" : ""}
      >
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="font-semibold text-gray-300 truncate">
            {[match.matchDesc, match.matchFormat].filter(Boolean).join(" · ") || match.category || "Cricket"}
          </span>
          {isCardLive ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-red-600/20 text-red-400 border border-red-500/30 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
              Live
            </span>
          ) : match.isFinished ? (
            <span className="rounded-full bg-white/[0.08] text-gray-300 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider shrink-0">
              Over
            </span>
          ) : hasPlayable ? (
            <span className="rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 px-2 py-0.5 text-[10px] font-semibold tracking-wider shrink-0">
              {sources.length > 1 ? `${sources.length} Streams` : "Stream Ready"}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] text-gray-400 px-2 py-0.5 text-[10px] font-medium shrink-0">
              <Calendar className="w-3 h-3" aria-hidden="true" />
              {kickoff}
            </span>
          )}
        </div>

        <div className="mt-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {t1Logo ? (
                <img src={t1Logo} alt={t1Name} width={24} height={24} loading="lazy" decoding="async" className="w-6 h-6 rounded-full object-cover bg-white/10 shrink-0" referrerPolicy="no-referrer" />
              ) : (
                <span className="w-6 h-6 rounded-full bg-white/10 text-[10px] font-bold flex items-center justify-center text-white shrink-0">
                  {t1Code.slice(0, 3)}
                </span>
              )}
              <span className="text-sm font-semibold text-white truncate">{t1Name}</span>
            </div>
            {match.team1?.scoreText ? (
              <span className="text-xs font-bold text-gray-200 tabular-nums shrink-0">{match.team1.scoreText}</span>
            ) : (
              <span className="text-[11px] font-semibold text-gray-500 shrink-0">{t1Code}</span>
            )}
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {t2Logo ? (
                <img src={t2Logo} alt={t2Name} width={24} height={24} loading="lazy" decoding="async" className="w-6 h-6 rounded-full object-cover bg-white/10 shrink-0" referrerPolicy="no-referrer" />
              ) : (
                <span className="w-6 h-6 rounded-full bg-white/10 text-[10px] font-bold flex items-center justify-center text-white shrink-0">
                  {t2Code.slice(0, 3)}
                </span>
              )}
              <span className="text-sm font-semibold text-white truncate">{t2Name}</span>
            </div>
            {match.team2?.scoreText ? (
              <span className="text-xs font-bold text-gray-200 tabular-nums shrink-0">{match.team2.scoreText}</span>
            ) : (
              <span className="text-[11px] font-semibold text-gray-500 shrink-0">{t2Code}</span>
            )}
          </div>
        </div>

        <p className="mt-2.5 text-[11px] text-gray-400 truncate">
          {match.isLive || match.isFinished
            ? (match.status || venueLine || kickoff)
            : (venueLine ? `${kickoff} · ${venueLine}` : (match.status || kickoff))}
        </p>
      </div>

      <div className="mt-3 pt-2.5 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          {hasPlayable ? (
            <button
              type="button"
              data-tv-focus="true"
              onClick={() => onWatch(match)}
              className="min-h-11 sm:min-h-[34px] tv:min-h-12 inline-flex items-center gap-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white px-3 py-1.5 text-xs tv:text-sm font-semibold transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
              Watch Live
            </button>
          ) : (
            highlights.length === 0 && (
              <span className="text-[11px] text-gray-500 truncate">
                {match.isFinished ? "Match over" : "Schedule & info"}
              </span>
            )
          )}

          {highlights.length > 0 && (
            <button
              type="button"
              data-tv-focus="true"
              onClick={() => onPlayHighlight?.(highlights[0], match)}
              className="min-h-11 sm:min-h-[34px] tv:min-h-12 inline-flex items-center gap-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 px-3 py-1.5 text-xs tv:text-sm font-semibold transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
              title={highlights[0].title}
            >
              <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
              <span>Watch Highlights{highlights.length > 1 ? ` (${highlights.length})` : ""}</span>
            </button>
          )}
        </div>

        <Link
          to={cricbuzzMatchCenterLink(match)}
          data-tv-focus="true"
          className="min-h-11 sm:min-h-[34px] tv:min-h-12 inline-flex items-center gap-1 text-xs tv:text-sm font-semibold text-emerald-400 hover:text-emerald-300 transition-colors shrink-0 ml-auto px-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 rounded-lg"
        >
          <ClipboardList className="w-3.5 h-3.5" aria-hidden="true" />
          Scorecard
          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}

function TournamentTeamBadge({ team }) {
  const code = String(team?.shortName || codeForTeam(team?.name) || team?.name || "TM").slice(0, 4).toUpperCase();
  const logo = teamCrest(code, cricbuzzTeamLogo(team?.imageId));
  return (
    <div className="flex flex-col items-center gap-1 min-w-0">
      <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-white/[0.1] ring-1 ring-white/20 overflow-hidden flex items-center justify-center p-0.5">
        {logo ? (
          <img src={logo} alt={team?.name || code} width={40} height={40} loading="lazy" decoding="async" className="w-full h-full object-cover rounded-full" referrerPolicy="no-referrer" />
        ) : (
          <span className="text-[11px] font-black text-white">{code}</span>
        )}
      </div>
      <span className="text-[10px] font-extrabold uppercase tracking-wider text-white/90 truncate max-w-[56px]">
        {code}
      </span>
    </div>
  );
}

function TournamentCard({ series, active, hasPlayableLive, onSelect }) {
  const meta = extractSeriesCardMeta(series);
  const cat = String(series.category || "").toLowerCase();
  const bgGradient = cat === "league"
    ? "from-emerald-950/75 via-slate-900/95 to-[#090d16]"
    : cat === "women"
      ? "from-fuchsia-950/65 via-slate-900/95 to-[#090d16]"
      : cat === "domestic"
        ? "from-amber-950/65 via-slate-900/95 to-[#090d16]"
        : "from-sky-950/75 via-slate-900/95 to-[#090d16]";

  return (
    <button
      type="button"
      data-tv-focus="true"
      onClick={() => onSelect(series)}
      className={`group relative flex-none w-[205px] sm:w-[235px] aspect-[16/9] rounded-xl overflow-hidden text-left transition-all cursor-pointer bg-gradient-to-br ${bgGradient} ${
        active
          ? "ring-2 ring-emerald-400 border border-emerald-400/60 scale-[1.01]"
          : "border border-white/[0.1] hover:border-white/30"
      }`}
    >
      {/* Top category / live badge row */}
      <div className="absolute top-2 inset-x-2.5 flex items-center justify-between gap-1.5 z-10">
        <span className="rounded bg-black/55 backdrop-blur-xs border border-white/10 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-widest text-gray-200 truncate">
          {series.category || (meta.isBilateral ? "Series" : "Tournament")}
        </span>
        {(series.liveCount > 0 || hasPlayableLive) && (
          <span className="inline-flex items-center gap-1 rounded bg-red-600 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-widest text-white shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
            Live
          </span>
        )}
      </div>

      {/* Center Emblem or Team1 vs Team2 */}
      <div className="w-full h-full flex flex-col items-center justify-center px-3 pt-4 pb-6">
        {meta.isBilateral && meta.team1 && meta.team2 ? (
          <div className="flex items-center justify-center gap-3 w-full">
            <TournamentTeamBadge team={meta.team1} />
            <span className="text-[11px] font-black tracking-widest text-white/45">VS</span>
            <TournamentTeamBadge team={meta.team2} />
          </div>
        ) : (
          <div className="text-center px-1">
            <div className="text-base sm:text-lg font-black tracking-tight text-white leading-tight line-clamp-2 drop-shadow">
              {meta.emblem}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Series Name + status caption */}
      <div className="absolute inset-x-0 bottom-0 px-2.5 py-1.5 bg-gradient-to-t from-black/95 via-black/75 to-transparent">
        <p className="text-[11px] font-bold text-white truncate">{series.seriesName}</p>
        <p className="text-[10px] text-gray-400 truncate">{meta.subtitle}</p>
      </div>
    </button>
  );
}

function PointsTableView({ groups = [] }) {
  const [grpIdx, setGrpIdx] = useState(0);
  if (!groups.length) return null;
  const activeGrp = groups[grpIdx] || groups[0];

  return (
    <div className="space-y-3">
      {groups.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
          {groups.map((g, idx) => (
            <button
              key={g.groupName || idx}
              type="button"
              onClick={() => setGrpIdx(idx)}
              className={`flex-none px-3 py-1 rounded-full text-xs font-bold border transition cursor-pointer ${
                grpIdx === idx
                  ? "bg-emerald-600 border-emerald-500 text-white"
                  : "bg-white/[0.04] border-white/[0.08] text-gray-300 hover:bg-white/10"
              }`}
            >
              {g.groupName}
            </button>
          ))}
        </div>
      )}

      <div className="rounded-xl bg-white/[0.02] border border-white/[0.08] overflow-hidden">
        <div className="px-4 py-2.5 border-b border-white/[0.06] flex items-center justify-between text-xs">
          <span className="font-black uppercase tracking-widest text-gray-300 flex items-center gap-2">
            <Table2 className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            {activeGrp.groupName || "Points Table"}
          </span>
          {activeGrp.qualifierCount > 0 && (
            <span className="text-[10px] font-semibold text-emerald-300">
              Top {activeGrp.qualifierCount} qualify
            </span>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-gray-400 border-b border-white/[0.06] bg-white/[0.02]">
                <th className="py-2.5 px-3 text-left font-bold">#</th>
                <th className="py-2.5 px-2 text-left font-bold">Team</th>
                <th className="py-2.5 px-2 text-center font-bold">M</th>
                <th className="py-2.5 px-2 text-center font-bold">W</th>
                <th className="py-2.5 px-2 text-center font-bold">L</th>
                <th className="py-2.5 px-2 text-center font-bold hidden sm:table-cell">NR/T</th>
                <th className="py-2.5 px-2 text-right font-bold">Pts</th>
                <th className="py-2.5 px-3 text-right font-bold">NRR</th>
              </tr>
            </thead>
            <tbody>
              {(activeGrp.rows || []).map((r, idx) => {
                const isCut = activeGrp.qualifierCount > 0 && idx + 1 === activeGrp.qualifierCount;
                const code = String(r.teamName || codeForTeam(r.teamFullName) || "TM").toUpperCase();
                const logo = teamCrest(code, cricbuzzTeamLogo(r.teamImageId));
                return (
                  <tr
                    key={r.teamId || r.teamName || idx}
                    className={`border-b ${
                      isCut ? "border-emerald-500/40" : "border-white/[0.05]"
                    } last:border-0 hover:bg-white/[0.03]`}
                  >
                    <td className="py-2.5 px-3 font-bold text-gray-400 tabular-nums">{r.rank}</td>
                    <td className="py-2.5 px-2 min-w-[140px]">
                      <div className="flex items-center gap-2">
                        {logo ? (
                          <img src={logo} alt={code} className="w-5 h-5 rounded-full object-cover bg-white/10 shrink-0" referrerPolicy="no-referrer" />
                        ) : (
                          <span className="w-5 h-5 rounded-full bg-white/10 text-[9px] font-bold flex items-center justify-center shrink-0">{code.slice(0, 2)}</span>
                        )}
                        <span className="font-semibold text-white truncate">{r.teamFullName || r.teamName}</span>
                      </div>
                    </td>
                    <td className="py-2.5 px-2 text-center text-gray-300 tabular-nums">{r.played}</td>
                    <td className="py-2.5 px-2 text-center text-emerald-300 font-semibold tabular-nums">{r.won}</td>
                    <td className="py-2.5 px-2 text-center text-gray-400 tabular-nums">{r.lost}</td>
                    <td className="py-2.5 px-2 text-center text-gray-500 tabular-nums hidden sm:table-cell">{r.noRes + r.tied}</td>
                    <td className="py-2.5 px-2 text-right font-black text-white tabular-nums">{r.points}</td>
                    <td className="py-2.5 px-3 text-right text-gray-300 tabular-nums">{r.nrr}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/**
 * Hotstar-style "Popular Tournaments & Scheduled Series" horizontal card strip
 * paired with an expandable Series Hub (Live, Scheduled, Overed Matches +
 * MovieBox Highlights, Scorecard Links, and Cricbuzz Points Table).
 */
export default function SeriesTournamentsHub({
  seriesJoined = [],
  streamPool = [],
  mbHighlights = [],
  onWatchMatch,
  onPlayHighlight,
  hideLiveFromOverview = false,
  excludeMatchKeys = null,
  sportFilter = "all",
  statusFilter = "all",
}) {
  const railRef = useRef(null);
  const [selectedId, setSelectedId] = useSessionUiState("seriesHub:selectedId", "");
  const [seriesDetail, setSeriesDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [activeTab, setActiveTab] = useSessionUiState("seriesHub:activeTab", "scheduled");
  const [visibleLimit, setVisibleLimit] = useState(12);

  useEffect(() => {
    setVisibleLimit(12);
  }, [selectedId, activeTab]);

  useEffect(() => {
    const el = railRef.current;
    if (!el) return undefined;
    const saved = Number(readSessionUi("seriesHub:railScrollLeft", 0) || 0);
    if (saved > 0) {
      requestAnimationFrame(() => { if (railRef.current) railRef.current.scrollLeft = saved; });
    }
    const onScroll = () => writeSessionUi("seriesHub:railScrollLeft", Math.round(el.scrollLeft));
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [seriesJoined.length]);

  const activeSummary = useMemo(
    () => seriesJoined.find((s) => (s.seriesId || s.seriesName) === selectedId) || null,
    [seriesJoined, selectedId],
  );

  useEffect(() => {
    if (!activeSummary?.seriesId) {
      setSeriesDetail(null);
      return undefined;
    }
    let alive = true;
    setDetailLoading(true);
    fetchCricbuzzSeriesDetails(activeSummary.seriesId)
      .then((d) => {
        if (!alive) return;
        if (d?.available) {
          setSeriesDetail(d);
          setActiveTab((prev) => {
            const validPrev =
              (prev === "live" && (d.live?.length || 0) > 0) ||
              (prev === "scheduled" && (d.upcoming?.length || 0) > 0) ||
              (prev === "overed" && (d.recent?.length || 0) > 0) ||
              (prev === "table" && (d.pointsTable?.length || 0) > 0);
            if (validPrev) return prev;
            if ((d.live?.length || 0) > 0) return "live";
            if ((d.upcoming?.length || 0) > 0) return "scheduled";
            if ((d.recent?.length || 0) > 0) return "overed";
            if ((d.pointsTable?.length || 0) > 0) return "table";
            return prev;
          });
        }
      })
      .finally(() => { if (alive) setDetailLoading(false); });
    return () => { alive = false; };
  }, [activeSummary?.seriesId, setActiveTab]);

  const enrichList = (arr = []) => {
    const joined = joinSeriesWithStreams([{ seriesId: activeSummary?.seriesId || "", seriesName: activeSummary?.seriesName || "", matches: arr }], streamPool)[0];
    return (joined?.matches || arr).map((m) => ({
      ...m,
      highlights: mbHighlights.length ? matchHighlightsForCricbuzzMatch(m, mbHighlights) : [],
    }));
  };

  const selectedData = useMemo(() => {
    if (!activeSummary) return null;
    const baseMatches = activeDetailMatches();
    function activeDetailMatches() {
      if (seriesDetail && String(seriesDetail.seriesId) === String(activeSummary.seriesId)) {
        return seriesDetail.matches || [];
      }
      return activeSummary.matches || [];
    }
    const enriched = enrichList(baseMatches);
    const live = enriched.filter((m) => m.isLive || (m.hasStream && m.streamItem?._isLiveFeed));
    const scheduled = enriched.filter((m) => m.isUpcoming && !live.includes(m));
    const overed = enriched.filter((m) => m.isFinished && !live.includes(m));
    const pointsTable = (seriesDetail && String(seriesDetail.seriesId) === String(activeSummary.seriesId))
      ? (seriesDetail.pointsTable || [])
      : [];
    return {
      seriesName: seriesDetail?.seriesName || activeSummary.seriesName,
      category: activeSummary.category,
      live,
      scheduled,
      overed,
      pointsTable,
      isTournament: activeSummary.isTournament || pointsTable.length > 0,
    };
  }, [activeSummary, seriesDetail, streamPool, mbHighlights]);

  const defaultOverviewSeries = useMemo(() => {
    const nowMs = Date.now();
    return seriesJoined
      .map((ser) => {
        const filtered = (ser.matches || []).filter((m) => {
          if (hideLiveFromOverview && m.isLive) return false;
          if (excludeMatchKeys && m.matchId && excludeMatchKeys.has(`cb-${m.matchId}`)) return false;
          if (statusFilter === "live" && !m.isLive) return false;
          if (statusFilter === "upcoming" && !m.isUpcoming) return false;
          if (statusFilter === "finished" && !m.isFinished) return false;
          if (statusFilter === "today" && !m.isLive && !isSameLocalDay(Number(m.startDate || 0), nowMs)) return false;
          return true;
        });
        return { ...ser, matches: filtered };
      })
      .filter((s) => (s.matches || []).length > 0)
      .slice(0, 4);
  }, [seriesJoined, hideLiveFromOverview, excludeMatchKeys, statusFilter]);

  if (!seriesJoined.length) return null;
  if (sportFilter && sportFilter !== "all" && sportFilter !== "cricket") return null;
  if (!selectedData && statusFilter && statusFilter !== "all" && defaultOverviewSeries.length === 0) return null;

  const scrollRail = (dir) => {
    if (!railRef.current) return;
    railRef.current.scrollBy({ left: dir * 480, behavior: "smooth" });
  };

  const handleSelectSeries = (ser) => {
    const key = ser.seriesId || ser.seriesName;
    if (selectedId === key) {
      setSelectedId("");
      setSeriesDetail(null);
      return;
    }
    setSelectedId(key);
    setSeriesDetail(null);
    if (ser.liveCount > 0) setActiveTab("live");
    else if (ser.upcomingCount > 0) setActiveTab("scheduled");
    else setActiveTab("overed");
  };

  return (
    <section id="sports-sec-series" className="mb-8 sm:mb-10 space-y-5">
      {/* Header row */}
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2.5 text-lg sm:text-[22px] font-bold text-white tracking-tight">
          <Trophy className="w-5 h-5 text-emerald-400 shrink-0" aria-hidden="true" />
          Popular Tournaments &amp; Series
        </h2>
        <div className="flex items-center gap-2 shrink-0">
          <span className="rounded-full bg-white/[0.05] border border-white/[0.07] px-3 py-1 text-xs font-semibold text-gray-400">
            {seriesJoined.length} series
          </span>
          <div className="hidden sm:flex tv:hidden items-center gap-1">
            <button
              type="button"
              onClick={() => scrollRail(-1)}
              aria-label="Scroll tournaments left"
              className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/15 text-gray-300 flex items-center justify-center transition cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollRail(1)}
              aria-label="Scroll tournaments right"
              className="w-8 h-8 rounded-full bg-white/[0.06] hover:bg-white/15 text-gray-300 flex items-center justify-center transition cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Hotstar-style Horizontal Tournament Card Rail */}
      <div
        ref={railRef}
        data-tv-row="true"
        className="flex gap-3 overflow-x-auto pb-2 -mx-1 px-1 scrollbar-none scroll-smooth"
      >
        {seriesJoined.map((ser) => {
          const key = ser.seriesId || ser.seriesName;
          const hasPlayableLive = (ser.matches || []).some((m) => m.hasStream && m.streamItem?._isLiveFeed);
          return (
            <TournamentCard
              key={key}
              series={ser}
              active={selectedId === key}
              hasPlayableLive={hasPlayableLive}
              onSelect={handleSelectSeries}
            />
          );
        })}
      </div>

      {/* Selected Series / Tournament Full Hub */}
      {selectedData ? (
        <div className="rounded-2xl bg-white/[0.025] border border-white/[0.1] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base sm:text-lg font-extrabold text-white">{selectedData.seriesName}</h3>
                {selectedData.category && (
                  <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                    {selectedData.category}
                  </span>
                )}
              </div>
              <p className="text-xs text-gray-400 mt-1">
                {selectedData.live.length > 0 ? `${selectedData.live.length} live · ` : ""}
                {selectedData.scheduled.length} scheduled · {selectedData.overed.length} overed
                {selectedData.pointsTable.length > 0 ? " · Points table available" : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={() => { setSelectedId(""); setSeriesDetail(null); }}
              aria-label="Close series panel"
              className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] hover:bg-white/15 px-3 py-1.5 text-xs font-semibold text-gray-300 transition cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              All Series
            </button>
          </div>

          {/* Series Hub Tabs */}
          <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none border-b border-white/[0.07]">
            {[
              { id: "live", label: `Live (${selectedData.live.length})`, icon: Radio, show: selectedData.live.length > 0 },
              { id: "scheduled", label: `Scheduled (${selectedData.scheduled.length})`, icon: Clock3, show: selectedData.scheduled.length > 0 },
              { id: "overed", label: `Overed & Highlights (${selectedData.overed.length})`, icon: Film, show: selectedData.overed.length > 0 },
              { id: "table", label: "Points Table", icon: Table2, show: selectedData.pointsTable.length > 0 },
            ].filter((t) => t.show).map((t) => {
              const on = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`flex-none inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold border-b-2 transition cursor-pointer whitespace-nowrap ${
                    on
                      ? "border-emerald-400 text-white"
                      : "border-transparent text-gray-400 hover:text-gray-200"
                  }`}
                >
                  {React.createElement(t.icon, { className: "w-3.5 h-3.5", "aria-hidden": true })}
                  {t.label}
                </button>
              );
            })}
          </div>

          {detailLoading && !seriesDetail && (
            <div className="flex items-center gap-2 text-xs text-gray-400 py-2">
              <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
              <span>Loading complete series schedule &amp; points table from Cricbuzz…</span>
            </div>
          )}

          {activeTab === "table" && selectedData.pointsTable.length > 0 ? (
            <PointsTableView groups={selectedData.pointsTable} />
          ) : (() => {
            const visibleMatches = activeTab === "live"
              ? selectedData.live
              : activeTab === "scheduled"
                ? selectedData.scheduled
                : activeTab === "overed"
                  ? selectedData.overed
                  : [...selectedData.live, ...selectedData.scheduled, ...selectedData.overed];
            if (visibleMatches.length === 0 && !detailLoading) {
              return (
                <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-6 text-center text-xs text-gray-400">
                  Full match schedule for this series will be published soon on Cricbuzz.
                </div>
              );
            }
            const shownMatches = visibleMatches.slice(0, visibleLimit);
            const remaining = Math.max(0, visibleMatches.length - shownMatches.length);
            return (
              <div className="space-y-4">
                <div className="grid grid-cols-1 touch-land:grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {shownMatches.map((m) => (
                    <SeriesMatchCard
                      key={m.matchId}
                      match={m}
                      onWatch={onWatchMatch}
                      onPlayHighlight={onPlayHighlight}
                    />
                  ))}
                </div>
                {remaining > 0 && (
                  <div>
                    <button
                      type="button"
                      data-tv-focus="true"
                      onClick={() => setVisibleLimit((n) => n + 12)}
                      className="min-h-11 inline-flex items-center justify-center rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 px-5 py-2 text-xs tv:text-sm font-bold text-gray-200 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                    >
                      Show more ({remaining} left)
                    </button>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      ) : (
        /* Default compact preview of active upcoming/overed matches across top 4 series */
        <div className="space-y-6">
          {defaultOverviewSeries.map((ser) => (
            <div key={ser.seriesId || ser.seriesName} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => handleSelectSeries(ser)}
                  className="flex items-center gap-2 min-w-0 text-left hover:text-emerald-300 transition cursor-pointer"
                >
                  <h3 className="text-sm sm:text-base font-bold text-white truncate">{ser.seriesName}</h3>
                  {ser.isTournament && (
                    <span className="rounded-full bg-emerald-500/15 border border-emerald-500/25 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 shrink-0">
                      Points Table
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectSeries(ser)}
                  className="text-xs font-semibold text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <span>Full schedule</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-1 touch-land:grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {ser.matches.slice(0, 6).map((m) => (
                  <SeriesMatchCard
                    key={m.matchId}
                    match={m}
                    onWatch={onWatchMatch}
                    onPlayHighlight={onPlayHighlight}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
