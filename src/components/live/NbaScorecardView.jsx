import React, { useCallback, useEffect, useState } from "react";
import { RefreshCw, MapPin, Activity, Table2, Users, Trophy } from "lucide-react";
import { fetchNbaScorecard } from "../../utils/nba";
import { useSessionUiState } from "../../utils/sessionUiState";

function NbaTeamCrest({ logo, name, abbr, size = "lg" }) {
  const [broken, setBroken] = useState(false);
  const dim = size === "sm" ? "w-7 h-7" : size === "md" ? "w-10 h-10" : "w-14 h-14 sm:w-16 sm:h-16";
  return (
    <div className={`${dim} rounded-2xl bg-white/[0.06] ring-1 ring-white/15 flex items-center justify-center overflow-hidden p-1.5 shrink-0`}>
      {logo && !broken ? (
        <img
          src={logo}
          alt={name || abbr || "NBA"}
          className="w-full h-full object-contain"
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
        />
      ) : (
        <span className="text-xs font-black tracking-wider text-orange-300">
          {String(abbr || name || "NBA").slice(0, 3).toUpperCase()}
        </span>
      )}
    </div>
  );
}

function NbaStatBar({ stat }) {
  const h = Number(stat.homeNum || 0);
  const a = Number(stat.awayNum || 0);
  const sum = h + a;
  const aPct = sum > 0 ? Math.round((a / sum) * 100) : 50;
  const hPct = sum > 0 ? 100 - aPct : 50;
  const aLeads = a > h;
  const hLeads = h > a;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs sm:text-sm">
        <span className={`font-bold tabular-nums w-16 text-left ${aLeads ? "text-orange-300" : "text-gray-300"}`}>
          {stat.away}
        </span>
        <span className="text-[11px] sm:text-xs font-semibold text-gray-400 text-center flex-1 truncate px-2">
          {stat.label}
        </span>
        <span className={`font-bold tabular-nums w-16 text-right ${hLeads ? "text-sky-300" : "text-gray-300"}`}>
          {stat.home}
        </span>
      </div>
      <div className="flex gap-1 h-1.5 rounded-full overflow-hidden bg-white/[0.06]">
        <div
          className={`h-full transition-all ${aLeads ? "bg-orange-400" : "bg-white/25"}`}
          style={{ width: `${aPct}%` }}
        />
        <div
          className={`h-full transition-all ${hLeads ? "bg-sky-400" : "bg-white/25"}`}
          style={{ width: `${hPct}%` }}
        />
      </div>
    </div>
  );
}

function PlayerBoxTable({ side }) {
  if (!side) {
    return (
      <div className="rounded-xl bg-white/[0.025] border border-white/[0.07] p-5 text-center text-xs text-gray-400">
        Player box score will appear once tip-off begins.
      </div>
    );
  }
  const renderRows = (rows = [], groupLabel) => {
    if (!rows.length) return null;
    return (
      <>
        <tr className="bg-white/[0.03] text-[10px] font-black uppercase tracking-widest text-gray-400">
          <td colSpan={(side.labels?.length || 0) + 1} className="px-3 py-1.5">
            {groupLabel}
          </td>
        </tr>
        {rows.map((p) => (
          <tr
            key={p.id || p.name}
            className="border-b border-white/[0.04] last:border-0 text-xs hover:bg-white/[0.03]"
          >
            <td className="py-2 px-3 whitespace-nowrap sticky left-0 bg-[#0c1018]/95 backdrop-blur-sm">
              <div className="flex items-center gap-2">
                {p.jersey && (
                  <span className="text-[10px] font-bold text-gray-500 w-5 tabular-nums">#{p.jersey}</span>
                )}
                <span className="font-semibold text-white">{p.shortName || p.name}</span>
                {p.position && (
                  <span className="text-[10px] text-gray-500">{p.position}</span>
                )}
              </div>
            </td>
            {p.didNotPlay ? (
              <td colSpan={side.labels.length} className="py-2 px-2 text-center text-[11px] text-gray-500 italic">
                DNP {p.reason ? `· ${p.reason}` : ""}
              </td>
            ) : (
              p.cells.map((val, idx) => (
                <td
                  key={idx}
                  className={`py-2 px-2 text-center tabular-nums whitespace-nowrap ${
                    idx === 1 ? "font-black text-orange-300" : "text-gray-300"
                  }`}
                >
                  {val}
                </td>
              ))
            )}
          </tr>
        ))}
      </>
    );
  };

  return (
    <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] overflow-hidden">
      <div className="px-4 py-2.5 border-b border-white/[0.06] flex items-center gap-2">
        <NbaTeamCrest logo={side.logo} name={side.name} abbr={side.abbreviation} size="sm" />
        <span className="text-xs font-black uppercase tracking-wider text-white">{side.name || side.abbreviation}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-gray-500 border-b border-white/[0.06] text-[10px] uppercase">
              <th className="py-2 px-3 text-left sticky left-0 bg-[#0d111a]">Player</th>
              {(side.labels || []).map((lbl) => (
                <th key={lbl} className="py-2 px-2 text-center whitespace-nowrap">{lbl}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {renderRows(side.starters, "Starters")}
            {renderRows(side.bench, "Bench")}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * ESPN NBA Live & Full-Time Scorecard + Box Score view.
 * Works full-width in MatchCenter and compact inside LiveViewer's drawer.
 */
export default function NbaScorecardView({ gameId, compact = false, onMatchState }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useSessionUiState(`nba:tab:${gameId || "default"}`, "box");
  const [boxSide, setBoxSide] = useSessionUiState(`nba:side:${gameId || "default"}`, "away");

  const load = useCallback(async (silent = false) => {
    if (!gameId) return;
    if (!silent) setLoading(true);
    setRefreshing(true);
    try {
      const sc = await fetchNbaScorecard({ gameId, force: silent });
      if (sc?.available) {
        setData(sc);
        onMatchState?.({
          isLive: !!sc.isLive,
          isFinished: !!sc.isFinished,
          result: sc.resultText || "",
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
      <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-8 flex items-center justify-center">
        <div className="w-6 h-6 rounded-full border-2 border-white/15 border-t-orange-400 animate-spin" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-6 text-center text-sm text-gray-400">
        NBA box score is temporarily unavailable. Please try refreshing shortly.
      </div>
    );
  }

  const { home, away, status, stats = [], players = {}, leaders = [], standings = [], venue } = data;
  const maxPeriods = Math.max(away?.linescores?.length || 0, home?.linescores?.length || 0, 4);
  const periodHeaders = Array.from({ length: maxPeriods }, (_, idx) => (
    idx < 4 ? `Q${idx + 1}` : (idx === 4 ? "OT" : `${idx - 3}OT`)
  ));
  const hasBox = Boolean((players.away?.starters?.length || 0) + (players.home?.starters?.length || 0) > 0);
  const tabs = [
    ...(hasBox || leaders.length > 0 ? [{ id: "box", label: hasBox ? "Box Score" : "Team Leaders", icon: Users }] : []),
    ...(stats.length > 0 ? [{ id: "stats", label: "Team Stats", icon: Activity }] : []),
    ...(standings.length > 0 ? [{ id: "table", label: "Standings", icon: Table2 }] : []),
  ];
  const activeTab = tabs.some((t) => t.id === tab) ? tab : (tabs[0]?.id || "box");

  return (
    <div className={compact ? "p-3 space-y-3" : "space-y-5"}>
      {/* Header Scoreboard */}
      <div className="rounded-2xl bg-gradient-to-b from-orange-950/35 to-white/[0.02] border border-white/[0.09] p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-2 min-w-0">
            {data.isLive ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-red-600/20 border border-red-500/35 px-2.5 py-0.5 font-black text-red-400 uppercase tracking-wider">
                <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
                {status?.periodLabel || "LIVE"} {status?.displayClock || ""}
              </span>
            ) : data.isFinished ? (
              <span className="rounded-full bg-white/[0.08] px-2.5 py-0.5 font-bold text-gray-200 uppercase tracking-wider">
                {status?.shortDetail || "Final"}
              </span>
            ) : (
              <span className="rounded-full bg-amber-500/15 border border-amber-500/30 px-2.5 py-0.5 font-bold text-amber-300 uppercase tracking-wider">
                {status?.shortDetail || "Scheduled"}
              </span>
            )}
            {venue?.fullName && (
              <span className="hidden sm:inline-flex items-center gap-1 text-gray-400 truncate">
                <MapPin className="w-3 h-3 shrink-0" />
                {venue.fullName}{venue.city ? `, ${venue.city}` : ""}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => load(true)}
            disabled={refreshing}
            aria-label="Refresh NBA box score"
            className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] hover:bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-gray-300 cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-3 h-3 ${refreshing ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>

        {/* Away @ Home Score */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
          <div className="flex flex-col items-center text-center gap-1.5 min-w-0">
            <NbaTeamCrest logo={away?.logo} name={away?.name} abbr={away?.abbreviation} size={compact ? "md" : "lg"} />
            <div className="min-w-0 w-full">
              <p className="text-xs sm:text-sm font-extrabold text-white truncate">{away?.name}</p>
              <p className="text-[11px] text-gray-400">
                {away?.abbreviation}{away?.record ? ` · ${away.record}` : ""} · Away
              </p>
            </div>
          </div>

          <div className="text-center px-2">
            {data.isUpcoming ? (
              <div className="text-sm sm:text-base font-black text-amber-300 tracking-wider">VS</div>
            ) : (
              <div className="text-2xl sm:text-4xl font-black tracking-tight text-white tabular-nums whitespace-nowrap">
                <span className={away?.winner ? "text-orange-300" : ""}>{away?.score ?? "0"}</span>
                <span className="text-gray-600 mx-1.5">-</span>
                <span className={home?.winner ? "text-sky-300" : ""}>{home?.score ?? "0"}</span>
              </div>
            )}
            {data.resultText && !compact && (
              <p className="text-[11px] text-gray-400 mt-1 line-clamp-1">{data.resultText}</p>
            )}
          </div>

          <div className="flex flex-col items-center text-center gap-1.5 min-w-0">
            <NbaTeamCrest logo={home?.logo} name={home?.name} abbr={home?.abbreviation} size={compact ? "md" : "lg"} />
            <div className="min-w-0 w-full">
              <p className="text-xs sm:text-sm font-extrabold text-white truncate">{home?.name}</p>
              <p className="text-[11px] text-gray-400">
                {home?.abbreviation}{home?.record ? ` · ${home.record}` : ""} · Home
              </p>
            </div>
          </div>
        </div>

        {/* Quarter-by-Quarter Linescore */}
        {!data.isUpcoming && ((away?.linescores?.length || 0) > 0 || (home?.linescores?.length || 0) > 0) && (
          <div className="overflow-x-auto pt-2 border-t border-white/[0.06]">
            <table className="w-full text-xs tabular-nums">
              <thead>
                <tr className="text-[10px] font-bold uppercase text-gray-500">
                  <th className="py-1 text-left">Team</th>
                  {periodHeaders.map((h) => (
                    <th key={h} className="py-1 text-center">{h}</th>
                  ))}
                  <th className="py-1 text-right">T</th>
                </tr>
              </thead>
              <tbody>
                {[away, home].map((t, i) => (
                  <tr key={t?.id || i} className="border-t border-white/[0.05] text-gray-200">
                    <td className="py-1.5 font-bold text-white">{t?.abbreviation || t?.shortName}</td>
                    {periodHeaders.map((_, idx) => (
                      <td key={idx} className="py-1.5 text-center text-gray-300">
                        {t?.linescores?.[idx]?.value ?? "-"}
                      </td>
                    ))}
                    <td className="py-1.5 text-right font-black text-white">{t?.score ?? "0"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Tabs */}
      {tabs.length > 0 && (
        <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none border-b border-white/[0.07]">
          {tabs.map((t) => {
            const on = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`flex-none inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold border-b-2 transition cursor-pointer whitespace-nowrap ${
                  on ? "border-orange-400 text-white" : "border-transparent text-gray-400 hover:text-gray-200"
                }`}
              >
                {React.createElement(t.icon, { className: "w-3.5 h-3.5", "aria-hidden": true })}
                {t.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Box Score / Leaders Tab */}
      {activeTab === "box" && (
        hasBox ? (
          <div className="space-y-4">
            <div className="flex gap-2">
              {[
                { id: "away", side: players.away, fallback: away },
                { id: "home", side: players.home, fallback: home },
              ].map(({ id, side, fallback }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setBoxSide(id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-bold border transition cursor-pointer ${
                    boxSide === id
                      ? "bg-orange-500 border-orange-400 text-white"
                      : "bg-white/[0.04] border-white/[0.08] text-gray-300 hover:bg-white/10"
                  }`}
                >
                  {side?.shortName || fallback?.shortName || fallback?.abbreviation}
                </button>
              ))}
            </div>
            <PlayerBoxTable side={boxSide === "away" ? players.away : players.home} />
          </div>
        ) : leaders.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {leaders.map((grp) => (
              <div key={grp.teamId || grp.abbreviation} className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-orange-400" />
                  <span className="text-xs font-black uppercase tracking-wider text-white">{grp.name || grp.abbreviation} Leaders</span>
                </div>
                <div className="space-y-2">
                  {grp.leaders.map((l, i) => (
                    <div key={i} className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.03] px-3 py-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-bold text-white truncate">{l.athlete}</div>
                        <div className="text-[10px] text-gray-400">{l.category}</div>
                      </div>
                      <span className="font-black text-orange-300 tabular-nums shrink-0">{l.value}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-2xl bg-white/[0.025] border border-white/[0.08] p-5 text-center text-xs text-gray-400">
            Live box score &amp; player stats will populate once the game tips off.
          </div>
        )
      )}

      {/* Team Stats Tab */}
      {activeTab === "stats" && stats.length > 0 && (
        <div className="rounded-2xl bg-white/[0.03] border border-white/[0.08] p-4 space-y-3.5">
          <div className="flex items-center justify-between text-[11px] font-black uppercase tracking-wider text-gray-400 pb-1 border-b border-white/[0.06]">
            <span className="text-orange-300">{away?.abbreviation || away?.shortName}</span>
            <span>Team Comparison</span>
            <span className="text-sky-300">{home?.abbreviation || home?.shortName}</span>
          </div>
          {stats.map((st) => (
            <NbaStatBar key={st.key} stat={st} />
          ))}
        </div>
      )}

      {/* Standings Tab */}
      {activeTab === "table" && standings.length > 0 && (
        <div className="space-y-4">
          {standings.map((grp, idx) => (
            <div key={idx} className="rounded-2xl bg-white/[0.03] border border-white/[0.08] overflow-hidden">
              <div className="px-4 py-2.5 border-b border-white/[0.06] text-xs font-black uppercase tracking-widest text-gray-400">
                {grp.name}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs tabular-nums">
                  <thead>
                    <tr className="text-gray-500 border-b border-white/[0.05]">
                      <th className="py-2 px-3 text-left">#</th>
                      <th className="py-2 px-2 text-left">Team</th>
                      <th className="py-2 px-2 text-center">W</th>
                      <th className="py-2 px-2 text-center">L</th>
                      <th className="py-2 px-2 text-center">PCT</th>
                      <th className="py-2 px-2 text-center">GB</th>
                      <th className="py-2 px-3 text-right">STRK</th>
                    </tr>
                  </thead>
                  <tbody>
                    {grp.rows.map((r) => {
                      const highlight = r.teamId === home?.id || r.teamId === away?.id;
                      return (
                        <tr
                          key={r.teamId || r.abbreviation}
                          className={`border-b border-white/[0.04] last:border-0 ${highlight ? "bg-orange-500/15 font-bold text-white" : "text-gray-300"}`}
                        >
                          <td className="py-2 px-3">{r.rank}</td>
                          <td className="py-2 px-2 flex items-center gap-2 min-w-[140px]">
                            {r.logo && <img src={r.logo} alt="" className="w-4 h-4 object-contain shrink-0" />}
                            <span className="truncate">{r.name || r.abbreviation}</span>
                          </td>
                          <td className="py-2 px-2 text-center">{r.wins}</td>
                          <td className="py-2 px-2 text-center">{r.losses}</td>
                          <td className="py-2 px-2 text-center">{r.pct}</td>
                          <td className="py-2 px-2 text-center">{r.gb}</td>
                          <td className="py-2 px-3 text-right">{r.streak}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
