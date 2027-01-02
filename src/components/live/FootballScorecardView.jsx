import React, { useCallback, useEffect, useState } from "react";
import { RefreshCw, Users, MapPin, Shield, Clock, Activity, Table2, MessageSquare } from "lucide-react";
import { fetchFootballScorecard, splitFootballGoalsBySide } from "../../utils/football";
import { useSessionUiState } from "../../utils/sessionUiState";

function ClubCrest({ logo, name, abbr, size = "lg" }) {
  const [broken, setBroken] = useState(false);
  const dim = size === "sm" ? "w-8 h-8" : size === "md" ? "w-11 h-11" : "w-14 h-14 sm:w-16 sm:h-16";
  return (
    <div className={`${dim} rounded-2xl bg-white/[0.06] ring-1 ring-white/15 flex items-center justify-center overflow-hidden p-1.5 shrink-0`}>
      {logo && !broken ? (
        <img
          src={logo}
          alt={name || abbr || "Club"}
          className="w-full h-full object-contain"
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
        />
      ) : (
        <span className="text-xs font-black tracking-wider text-white/85">
          {String(abbr || name || "FC").slice(0, 3).toUpperCase()}
        </span>
      )}
    </div>
  );
}

function EventIconBadge({ kind }) {
  if (kind === "goal" || kind === "penalty") {
    return (
      <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-[11px]">
        ⚽
      </span>
    );
  }
  if (kind === "own-goal") {
    return (
      <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-red-500/20 border border-red-400/40 text-[10px] font-black text-red-300">
        OG
      </span>
    );
  }
  if (kind === "yellow-card") {
    return <span className="inline-block w-3 h-4 rounded-[2px] bg-amber-400 shadow-sm shrink-0" aria-label="Yellow card" />;
  }
  if (kind === "red-card") {
    return <span className="inline-block w-3 h-4 rounded-[2px] bg-red-500 shadow-sm shrink-0" aria-label="Red card" />;
  }
  if (kind === "substitution") {
    return (
      <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-sky-500/15 border border-sky-400/35 text-[10px] font-black text-sky-300">
        ⇄
      </span>
    );
  }
  return <span className="w-2 h-2 rounded-full bg-white/30 shrink-0" />;
}

function StatCompareRow({ stat }) {
  const h = Number(stat.homeNum || 0);
  const a = Number(stat.awayNum || 0);
  const sum = h + a;
  const hPct = sum > 0 ? Math.round((h / sum) * 100) : 50;
  const aPct = sum > 0 ? 100 - hPct : 50;
  const hLeads = h > a;
  const aLeads = a > h;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs sm:text-sm">
        <span className={`font-bold tabular-nums w-14 text-left ${hLeads ? "text-emerald-300" : "text-gray-300"}`}>
          {stat.home}
        </span>
        <span className="text-[11px] sm:text-xs font-semibold text-gray-400 text-center flex-1 truncate px-2">
          {stat.label}
        </span>
        <span className={`font-bold tabular-nums w-14 text-right ${aLeads ? "text-sky-300" : "text-gray-300"}`}>
          {stat.away}
        </span>
      </div>
      <div className="flex gap-1 h-1.5 rounded-full overflow-hidden bg-white/[0.06]">
        <div
          className={`h-full transition-all ${hLeads ? "bg-emerald-400" : "bg-white/25"}`}
          style={{ width: `${hPct}%` }}
        />
        <div
          className={`h-full transition-all ${aLeads ? "bg-sky-400" : "bg-white/25"}`}
          style={{ width: `${aPct}%` }}
        />
      </div>
    </div>
  );
}

function LineupClubBlock({ team }) {
  if (!team) return null;
  const renderPlayer = (p) => (
    <div
      key={p.id || `${p.jersey}-${p.name}`}
      className="flex items-center justify-between gap-2 rounded-lg bg-white/[0.03] border border-white/[0.06] px-2.5 py-2"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="w-7 h-7 rounded-lg bg-white/[0.08] text-[11px] font-black text-white/90 flex items-center justify-center shrink-0 tabular-nums">
          {p.jersey || "–"}
        </span>
        <div className="min-w-0">
          <div className="text-xs sm:text-sm font-semibold text-white truncate">{p.name}</div>
          <div className="text-[10px] text-gray-400 flex items-center gap-1.5 flex-wrap">
            {p.position && <span>{p.position}</span>}
            {p.subbedOut && p.subClock && (
              <span className="text-amber-300">↓ {p.subClock}{p.subPartner ? ` · ${p.subPartner}` : ""}</span>
            )}
            {p.subbedIn && p.subClock && (
              <span className="text-emerald-300">↑ {p.subClock}{p.subPartner ? ` · ${p.subPartner}` : ""}</span>
            )}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-1 shrink-0 text-[11px]">
        {p.goals > 0 && (
          <span className="rounded bg-emerald-500/20 text-emerald-300 px-1.5 py-0.5 font-bold">
            ⚽{p.goals > 1 ? `×${p.goals}` : ""}
          </span>
        )}
        {p.assists > 0 && (
          <span className="rounded bg-sky-500/20 text-sky-300 px-1.5 py-0.5 font-bold">
            A{p.assists > 1 ? `×${p.assists}` : ""}
          </span>
        )}
        {p.yellowCards > 0 && (
          <span className="inline-block w-2.5 h-3.5 rounded-[2px] bg-amber-400" title="Yellow card" />
        )}
        {p.redCards > 0 && (
          <span className="inline-block w-2.5 h-3.5 rounded-[2px] bg-red-500" title="Red card" />
        )}
      </div>
    </div>
  );

  return (
    <div className="rounded-xl bg-white/[0.02] border border-white/[0.08] p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.06]">
        <div className="flex items-center gap-2 min-w-0">
          <ClubCrest logo={team.logo} name={team.name} abbr={team.shortName} size="sm" />
          <span className="text-sm font-bold text-white truncate">{team.name}</span>
        </div>
        {team.formation && (
          <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[11px] font-black text-emerald-300 shrink-0">
            {team.formation}
          </span>
        )}
      </div>

      <div>
        <div className="text-[10px] font-black uppercase tracking-widest text-gray-500 mb-2">
          Starting XI ({team.starters?.length || 0})
        </div>
        <div className="space-y-1.5">{(team.starters || []).map(renderPlayer)}</div>
      </div>

      {team.subs?.length > 0 && (
        <div>
          <div className="text-[10px] font-black uppercase tracking-widest text-gray-500 mt-3 mb-2">
            Substitutes ({team.subs.length})
          </div>
          <div className="space-y-1.5">{team.subs.map(renderPlayer)}</div>
        </div>
      )}
    </div>
  );
}

/**
 * Clean, zero-iframe ESPN Football scorecard for BOTH live and full-time matches.
 * Works both on the dedicated MatchCenter page and compactly inside LiveViewer.
 */
export default function FootballScorecardView({ gameId, compact = false, onMatchState = null }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useSessionUiState(`fb:tab:${gameId || "default"}`, "summary");
  const [lineupSide, setLineupSide] = useSessionUiState(`fb:side:${gameId || "default"}`, "home");

  const load = useCallback(async (silent = false) => {
    if (!gameId) return;
    if (!silent) setLoading(true);
    setRefreshing(true);
    try {
      const sc = await fetchFootballScorecard({ gameId, force: silent });
      if (sc?.available) {
        setData(sc);
        onMatchState?.({
          isLive: !!sc.isLive,
          isFinished: !!sc.isFinished,
          result: sc.isFinished
            ? `${sc.home?.shortName || sc.home?.name} ${sc.home?.score ?? 0} - ${sc.away?.score ?? 0} ${sc.away?.shortName || sc.away?.name} · ${sc.status?.shortDetail || "FT"}`
            : "",
          mom: "",
          momRuns: "",
          momWickets: "",
          momImg: "",
        });
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [gameId, onMatchState]);

  useEffect(() => {
    setData(null);
    load(false);
    const id = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        load(true);
      }
    }, 15_000);
    return () => clearInterval(id);
  }, [load]);

  if (loading && !data) {
    return (
      <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-8 flex flex-col items-center justify-center gap-3 text-gray-400">
        <div className="w-7 h-7 rounded-full border-2 border-white/15 border-t-emerald-400 animate-spin" />
        <span className="text-xs font-bold uppercase tracking-widest">Loading football scorecard…</span>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-6 text-center text-sm text-gray-400">
        Football match details are not available yet.
      </div>
    );
  }

  const { home, away, league, status, goals = [], stats = [], timeline = [], lineups = {}, standings = [], recentForm = [], commentary = [], venue, officials = [] } = data;
  const goalsBySide = splitFootballGoalsBySide(goals, home?.id, away?.id);
  const kickStr = data.date
    ? new Date(data.date).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
    : "";

  const tabs = [
    { id: "summary", label: "Summary", icon: Activity, show: true },
    { id: "stats", label: "Stats", icon: Shield, show: stats.length > 0 },
    { id: "lineups", label: "Lineups", icon: Users, show: Boolean(lineups.home?.starters?.length || lineups.away?.starters?.length) },
    { id: "table", label: "Table", icon: Table2, show: standings.length > 0 },
    { id: "commentary", label: "Commentary", icon: MessageSquare, show: commentary.length > 0 },
  ].filter((t) => t.show);

  const visibleTimeline = timeline.filter((e) => e.kind !== "kickoff");

  return (
    <div className="space-y-4">
      {/* ── Match Score Banner Card ── */}
      <div className={`rounded-2xl bg-gradient-to-b from-white/[0.06] to-white/[0.02] border border-white/[0.1] ${compact ? "p-3.5" : "p-4 sm:p-6"}`}>
        <div className="flex items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2 min-w-0">
            {league?.logo && <img src={league.logo} alt="" className="w-5 h-5 object-contain shrink-0" />}
            <span className="text-xs font-bold text-gray-300 truncate">{league?.name || "Football"}</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {status?.isLive ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500/15 border border-red-500/35 px-2.5 py-0.5 text-[11px] font-black text-red-400">
                <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                {status.displayClock || status.shortDetail || "LIVE"}
              </span>
            ) : status?.isFinished ? (
              <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[11px] font-black uppercase tracking-wider text-emerald-300">
                {status.shortDetail || "FT"}
              </span>
            ) : (
              <span className="rounded-full bg-white/[0.08] px-2.5 py-0.5 text-[11px] font-semibold text-gray-300">
                {status?.shortDetail || kickStr || "Scheduled"}
              </span>
            )}
            <button
              type="button"
              onClick={() => load(true)}
              className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-gray-300 transition-colors cursor-pointer"
              title="Refresh scorecard"
              aria-label="Refresh scorecard"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        {/* Home vs Away Scoreboard */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 sm:gap-6">
          <div className="flex flex-col items-center text-center gap-1.5 min-w-0">
            <ClubCrest logo={home?.logo} name={home?.name} abbr={home?.abbreviation} size={compact ? "md" : "lg"} />
            <div className={`font-bold text-white leading-tight line-clamp-2 ${compact ? "text-xs" : "text-sm sm:text-base"}`}>
              {home?.name}
            </div>
            {home?.form && !compact && (
              <div className="flex gap-1">
                {home.form.split("").map((ch, idx) => (
                  <span
                    key={idx}
                    className={`w-4 h-4 rounded text-[9px] font-black flex items-center justify-center ${
                      ch === "W" ? "bg-emerald-500/20 text-emerald-300" : ch === "D" ? "bg-white/10 text-gray-300" : "bg-red-500/20 text-red-300"
                    }`}
                  >
                    {ch}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col items-center justify-center px-2">
            {status?.isUpcoming ? (
              <div className="text-lg sm:text-2xl font-black tracking-widest text-gray-400">VS</div>
            ) : (
              <div className={`font-black tracking-tight text-white tabular-nums ${compact ? "text-2xl" : "text-3xl sm:text-5xl"}`}>
                {home?.score ?? 0} <span className="text-gray-500 font-bold">-</span> {away?.score ?? 0}
              </div>
            )}
            <div className="text-[11px] text-gray-400 mt-1 text-center">
              {status?.description || status?.detail || kickStr}
            </div>
          </div>

          <div className="flex flex-col items-center text-center gap-1.5 min-w-0">
            <ClubCrest logo={away?.logo} name={away?.name} abbr={away?.abbreviation} size={compact ? "md" : "lg"} />
            <div className={`font-bold text-white leading-tight line-clamp-2 ${compact ? "text-xs" : "text-sm sm:text-base"}`}>
              {away?.name}
            </div>
            {away?.form && !compact && (
              <div className="flex gap-1">
                {away.form.split("").map((ch, idx) => (
                  <span
                    key={idx}
                    className={`w-4 h-4 rounded text-[9px] font-black flex items-center justify-center ${
                      ch === "W" ? "bg-emerald-500/20 text-emerald-300" : ch === "D" ? "bg-white/10 text-gray-300" : "bg-red-500/20 text-red-300"
                    }`}
                  >
                    {ch}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Goalscorers summary row */}
        {(goalsBySide.home.length > 0 || goalsBySide.away.length > 0) && (
          <div className="mt-4 pt-3 border-t border-white/[0.06] grid grid-cols-2 gap-3 text-[11px] text-gray-300">
            <div className="space-y-0.5 text-right pr-2">
              {goalsBySide.home.map((g, i) => (
                <div key={i} className="truncate">⚽ {g.label}</div>
              ))}
            </div>
            <div className="space-y-0.5 text-left pl-2 border-l border-white/[0.06]">
              {goalsBySide.away.map((g, i) => (
                <div key={i} className="truncate">⚽ {g.label}</div>
              ))}
            </div>
          </div>
        )}

        {/* Venue & Officials strip */}
        {(venue?.fullName || officials.length > 0 || kickStr) && (
          <div className="mt-3 pt-2.5 border-t border-white/[0.06] flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-gray-400">
            {venue?.fullName && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                {[venue.fullName, venue.city].filter(Boolean).join(", ")}
              </span>
            )}
            {venue?.attendance > 0 && <span>Att: {venue.attendance.toLocaleString()}</span>}
            {officials[0]?.name && <span>Ref: {officials[0].name}</span>}
            {kickStr && (
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                {kickStr}
              </span>
            )}
          </div>
        )}
      </div>

      {/* ── Navigation Tabs ── */}
      <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
        {tabs.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex-none inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold border transition cursor-pointer ${
                active
                  ? "bg-emerald-600 border-emerald-500 text-white"
                  : "bg-white/[0.04] border-white/[0.08] text-gray-300 hover:bg-white/[0.1]"
              }`}
            >
              {React.createElement(t.icon, { className: "w-3.5 h-3.5", "aria-hidden": true })}
              {t.label}
            </button>
          );
        })}
      </div>

      {/* ── Summary / Timeline Tab ── */}
      {tab === "summary" && (
        <div className="space-y-4">
          {visibleTimeline.length > 0 ? (
            <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-4 space-y-2.5">
              <div className="text-xs font-black uppercase tracking-widest text-gray-400">Match Events & Timeline</div>
              <div className="divide-y divide-white/[0.05]">
                {visibleTimeline.map((ev) => (
                  !ev.side ? (
                    <div key={ev.id} className="py-2 flex items-center justify-center">
                      <span className="rounded-full bg-white/[0.06] border border-white/[0.08] px-3 py-0.5 text-[11px] font-bold text-gray-300">
                        {[ev.clock, ev.shortText || ev.text].filter(Boolean).join(" · ")}
                      </span>
                    </div>
                  ) : (
                    <div key={ev.id} className="py-2.5 grid grid-cols-[1fr_auto_1fr] items-center gap-2.5 text-xs">
                      <div className={`flex items-center justify-end gap-2 text-right min-w-0 ${ev.side === "home" ? "" : "opacity-0 pointer-events-none"}`}>
                        {ev.side === "home" && (
                          <>
                            <span className="text-gray-200 font-medium leading-snug">{ev.shortText || ev.text}</span>
                            <EventIconBadge kind={ev.kind} />
                          </>
                        )}
                      </div>
                      <div className="flex flex-col items-center justify-center min-w-[44px]">
                        {ev.clock ? (
                          <span className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[11px] font-black text-white tabular-nums">
                            {ev.clock}
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold uppercase text-gray-400">{ev.shortText}</span>
                        )}
                      </div>
                      <div className={`flex items-center justify-start gap-2 text-left min-w-0 ${ev.side === "away" ? "" : "opacity-0 pointer-events-none"}`}>
                        {ev.side === "away" && (
                          <>
                            <EventIconBadge kind={ev.kind} />
                            <span className="text-gray-200 font-medium leading-snug">{ev.shortText || ev.text}</span>
                          </>
                        )}
                      </div>
                    </div>
                  )
                ))}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-4 text-xs text-gray-400 text-center">
              {status?.isUpcoming ? "Match events will appear here after kickoff." : "No key events recorded."}
            </div>
          )}

          {stats.length > 0 && (
            <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black uppercase tracking-widest text-gray-400">Key Match Stats</span>
                <button
                  type="button"
                  onClick={() => setTab("stats")}
                  className="text-xs font-semibold text-emerald-400 hover:text-emerald-300 cursor-pointer"
                >
                  All stats →
                </button>
              </div>
              <div className="space-y-3">
                {stats.slice(0, 5).map((st) => <StatCompareRow key={st.key} stat={st} />)}
              </div>
            </div>
          )}

          {recentForm.length > 0 && !compact && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {recentForm.map((fg) => (
                <div key={fg.teamId || fg.teamName} className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-4 space-y-2">
                  <div className="text-xs font-black uppercase tracking-widest text-gray-400">
                    {fg.teamName} · Last 5 Matches
                  </div>
                  <div className="space-y-1.5">
                    {fg.events.map((e) => (
                      <div key={e.id} className="flex items-center justify-between text-xs py-1 border-b border-white/[0.04] last:border-0">
                        <span className="text-gray-300 truncate">{e.atVs} {e.opponent}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-gray-200 font-semibold tabular-nums">{e.score}</span>
                          <span className={`w-5 h-5 rounded text-[10px] font-black flex items-center justify-center ${
                            e.result === "W" ? "bg-emerald-500/20 text-emerald-300" : e.result === "D" ? "bg-white/10 text-gray-300" : "bg-red-500/20 text-red-300"
                          }`}>{e.result || "-"}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── Stats Tab ── */}
      {tab === "stats" && stats.length > 0 && (
        <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-4 space-y-3.5">
          <div className="flex items-center justify-between text-xs font-bold text-gray-300 pb-2 border-b border-white/[0.06]">
            <span>{home?.shortName || home?.name}</span>
            <span className="uppercase tracking-widest text-[10px] text-gray-500">Team Comparison</span>
            <span>{away?.shortName || away?.name}</span>
          </div>
          {stats.map((st) => <StatCompareRow key={st.key} stat={st} />)}
        </div>
      )}

      {/* ── Lineups Tab ── */}
      {tab === "lineups" && (
        <div className="space-y-3">
          {compact ? (
            <>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setLineupSide("home")}
                  className={`flex-1 rounded-xl py-2 px-3 text-xs font-bold border transition cursor-pointer ${
                    lineupSide === "home" ? "bg-white/15 border-white/25 text-white" : "bg-white/[0.03] border-white/[0.06] text-gray-400"
                  }`}
                >
                  {home?.shortName || home?.name}
                </button>
                <button
                  type="button"
                  onClick={() => setLineupSide("away")}
                  className={`flex-1 rounded-xl py-2 px-3 text-xs font-bold border transition cursor-pointer ${
                    lineupSide === "away" ? "bg-white/15 border-white/25 text-white" : "bg-white/[0.03] border-white/[0.06] text-gray-400"
                  }`}
                >
                  {away?.shortName || away?.name}
                </button>
              </div>
              <LineupClubBlock team={lineupSide === "home" ? lineups.home : lineups.away} />
            </>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <LineupClubBlock team={lineups.home} />
              <LineupClubBlock team={lineups.away} />
            </div>
          )}
        </div>
      )}

      {/* ── Table Tab ── */}
      {tab === "table" && standings.length > 0 && (
        <div className="space-y-4">
          {standings.map((grp, gIdx) => (
            <div key={gIdx} className="rounded-2xl bg-white/[0.03] border border-white/[0.08] overflow-hidden">
              <div className="px-4 py-2.5 border-b border-white/[0.06] text-xs font-black uppercase tracking-widest text-gray-400">
                {grp.name}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-gray-500 border-b border-white/[0.05]">
                      <th className="py-2 px-3 text-left">#</th>
                      <th className="py-2 px-2 text-left">Club</th>
                      <th className="py-2 px-2 text-center">P</th>
                      <th className="py-2 px-2 text-center">W</th>
                      <th className="py-2 px-2 text-center">D</th>
                      <th className="py-2 px-2 text-center">L</th>
                      <th className="py-2 px-2 text-center">GD</th>
                      <th className="py-2 px-3 text-right">Pts</th>
                    </tr>
                  </thead>
                  <tbody>
                    {grp.rows.map((r) => (
                      <tr
                        key={r.teamId || r.teamName}
                        className={`border-b border-white/[0.04] last:border-0 ${r.isMatchTeam ? "bg-emerald-500/15 font-bold text-white" : "text-gray-300"}`}
                      >
                        <td className="py-2 px-3 tabular-nums">{r.rank}</td>
                        <td className="py-2 px-2 flex items-center gap-2 min-w-[140px]">
                          {r.logo && <img src={r.logo} alt="" className="w-4 h-4 object-contain shrink-0" />}
                          <span className="truncate">{r.teamName}</span>
                        </td>
                        <td className="py-2 px-2 text-center tabular-nums">{r.played}</td>
                        <td className="py-2 px-2 text-center tabular-nums">{r.won}</td>
                        <td className="py-2 px-2 text-center tabular-nums">{r.drawn}</td>
                        <td className="py-2 px-2 text-center tabular-nums">{r.lost}</td>
                        <td className="py-2 px-2 text-center tabular-nums">{r.gd}</td>
                        <td className="py-2 px-3 text-right font-bold tabular-nums">{r.points}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── Commentary Tab ── */}
      {tab === "commentary" && commentary.length > 0 && (
        <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-4 space-y-2.5 max-h-[520px] overflow-y-auto">
          {commentary.map((c) => (
            <div key={c.id} className="flex gap-3 py-2 border-b border-white/[0.05] last:border-0 text-xs">
              <span className="min-w-[40px] font-black text-emerald-300 tabular-nums shrink-0">{c.clock || "•"}</span>
              <p className="text-gray-200 leading-relaxed">{c.text}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
