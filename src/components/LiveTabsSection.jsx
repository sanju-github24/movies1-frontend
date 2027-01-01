import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../utils/supabaseClient";
import { Radio, Clock3, Play, ExternalLink, AlertCircle, ClipboardList, ChevronRight, Calendar, Film } from "lucide-react";
import LiveViewer from "./LiveViewer";
import HighlightPlayer from "./HighlightPlayer";
import { TeamsPoster } from "./CricfyLiveSection";
import { fetchCricfyEvents, cricfySources } from "../utils/cricfy";
import { oneperMatch } from "../utils/langs";
import { fetchTabFeed, parseTabUrl, tabItemUrl, posterFor, startLabel, fixtureKey, isIndiaFixture, splitTeams } from "../utils/liveTabs";
import { codeForTeam, teamCrest } from "../utils/teamCrest";
import { warmPlayer } from "../utils/liveSources";
import { LANDSCAPE_GRID } from "../utils/posterGrid";
import {
  fetchCricbuzzMatches,
  matchCricbuzzToFixture,
  deriveSeriesFromMatches,
  joinSeriesWithStreams,
  fetchMovieboxCricketHighlights,
  matchHighlightsForCricbuzzMatch,
  matchHighlightsForSeries,
  cricbuzzMatchCenterLink,
  cricbuzzTeamLogo,
} from "../utils/cricbuzz";
import { fetchFootballMatches, matchFootballToFixture, espnFootballCenterLink } from "../utils/football";

/* Fixtures behind the player's tabs, on the live page.
 *
 * The admin saves a tab URL (see the Tab links form in the live-channels
 * admin); this reads the same feed the player reads and lists what is on now
 * and what is next. Nothing is stored about the fixtures themselves — they
 * change hourly, and a copy would be wrong by the time anyone looked. */

const MatchPosterFallback = ({ item }) => {
  const sides = splitTeams(item?.name);
  const homeName = sides?.home || item?.teamA || item?.name || "Live Match";
  const awayName = sides?.away || (item?.teamB && item.teamB !== item?.teamA ? item.teamB : "");
  const homeCode = codeForTeam(homeName);
  const awayCode = awayName ? codeForTeam(awayName) : "";
  const homeCrest = (homeCode ? teamCrest(homeCode) : null) || item?.teamAFlag || null;
  const awayCrest = (awayCode ? teamCrest(awayCode) : null) || item?.teamBFlag || null;
  const [homeBroken, setHomeBroken] = useState(false);
  const [awayBroken, setAwayBroken] = useState(false);
  const initials = (name, code) =>
    code || String(name || "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "TV";

  return (
    <div className="w-full h-full flex flex-col items-center justify-center px-4 bg-[radial-gradient(circle_at_top,_rgba(239,68,68,0.18),_rgba(15,23,42,0.95)_55%,_rgba(5,7,15,1))] select-none">
      {sides ? (
        <div className="flex items-center justify-center gap-3 sm:gap-4 mt-3">
          <div className="flex flex-col items-center gap-1 min-w-0">
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-white/[0.08] ring-1 ring-white/15 overflow-hidden flex items-center justify-center">
              {homeCrest && !homeBroken ? (
                <img src={homeCrest} alt={homeName} className="w-full h-full object-cover" referrerPolicy="no-referrer" onError={() => setHomeBroken(true)} />
              ) : (
                <span className="text-xs font-black tracking-wider text-white/90">{initials(homeName, homeCode)}</span>
              )}
            </div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-gray-300 max-w-[76px] truncate">
              {homeCode || homeName}
            </span>
          </div>

          <span className="px-2 py-0.5 rounded-full bg-white/[0.07] border border-white/15 text-[10px] font-black tracking-widest text-red-400">
            VS
          </span>

          <div className="flex flex-col items-center gap-1 min-w-0">
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-white/[0.08] ring-1 ring-white/15 overflow-hidden flex items-center justify-center">
              {awayCrest && !awayBroken ? (
                <img src={awayCrest} alt={awayName} className="w-full h-full object-cover" referrerPolicy="no-referrer" onError={() => setAwayBroken(true)} />
              ) : (
                <span className="text-xs font-black tracking-wider text-white/90">{initials(awayName, awayCode)}</span>
              )}
            </div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-gray-300 max-w-[76px] truncate">
              {awayCode || awayName}
            </span>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-1.5 mt-3">
          <div className="w-12 h-12 rounded-full bg-white/[0.08] ring-1 ring-white/15 overflow-hidden flex items-center justify-center">
            {homeCrest && !homeBroken ? (
              <img src={homeCrest} alt={homeName} className="w-full h-full object-cover" referrerPolicy="no-referrer" onError={() => setHomeBroken(true)} />
            ) : (
              <Radio className="w-5 h-5 text-red-400" aria-hidden="true" />
            )}
          </div>
          <span className="text-[11px] font-bold text-gray-300 line-clamp-1 max-w-[200px] text-center">
            {item?.event || item?.category || homeName}
          </span>
        </div>
      )}
    </div>
  );
};

function formatCountdown(startMs) {
  if (!Number.isFinite(startMs)) return "";
  const diff = startMs - Date.now();
  if (diff <= 0) return "";
  const mins = Math.max(1, Math.round(diff / 60_000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h >= 24) {
    const d = Math.floor(h / 24);
    const rh = h % 24;
    return rh > 0 ? `in ${d}d ${rh}h` : `in ${d}d`;
  }
  if (h > 0) return m > 0 ? `in ${h}h ${m}m` : `in ${h}h`;
  return `in ${m}m`;
}

const Card = ({ item, href, live, fallbackPoster, badge, noStreams = false, onPlay, allowExternal = true, cricbuzzMatch = null, footballMatch = null }) => {
  // Willow fixtures remain in the app even when no stream is available.
  const external = allowExternal && !href && item.link ? item.link : null;
  const poster = posterFor(item, fallbackPoster);
  const when = startLabel(item);
  const countdown = !live ? formatCountdown(item?.startMs) : "";
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => { setImgFailed(false); }, [poster]);
  const scorecardLink = cricbuzzMatch
    ? cricbuzzMatchCenterLink(cricbuzzMatch)
    : (footballMatch ? espnFootballCenterLink(footballMatch) : "");
  const scoreSummaryText = cricbuzzMatch?.scoreSummary || footballMatch?.scoreSummary || "";
  const scoreStatusText = cricbuzzMatch?.status || (footballMatch ? (footballMatch.goals?.[0]?.label || footballMatch.status?.shortDetail || footballMatch.league?.name || "") : "");
  const isScoreLive = !!(cricbuzzMatch?.isLive || footballMatch?.isLive);
  const isScoreFinished = !!(cricbuzzMatch?.isFinished || footballMatch?.isFinished);

  /* Upcoming rows have no URL because they are not signed yet. Rendering them
     as playable would promise something that can only fail, so they are plain.

     A live one is a button rather than a link: it plays here, in the page the
     viewer is already on, instead of handing them off to another site. */
  const Tag = href ? "button" : external ? "a" : "div";
  const linkProps = href
    ? { type: "button", onClick: () => onPlay(item, href) }
    : external
      ? { href: external, target: "_blank", rel: "noopener noreferrer" }
      : {};

  return (
    <div className={`flex flex-col overflow-hidden rounded-xl bg-white/[0.03] ring-1 ring-white/[0.06] ${href || external ? "hover:ring-white/20 transition-shadow" : ""}`}>
      <Tag
        {...linkProps}
        className={`group relative block w-full flex-1 text-left ${href || external ? "cursor-pointer" : "cursor-default"}`}
      >
        <div className="relative aspect-video bg-[#0b0e17] overflow-hidden">
          {poster && !imgFailed ? (
            <img
              src={poster}
              alt={item.name}
              loading="lazy"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover object-top"
              onError={() => setImgFailed(true)}
            />
          ) : (item?.logoA || item?.logoB || item?.coverPoster || item?.mobilePoster) ? (
            <TeamsPoster ev={item} />
          ) : (
            <MatchPosterFallback item={item} />
          )}

          <span
            className={`absolute top-2 left-2 inline-flex items-center gap-1 rounded-md px-2 py-0.5
                        text-[10px] font-black uppercase tracking-widest
                        ${live
                          ? "bg-red-600 text-white"
                          : countdown
                            ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/35"
                            : "bg-black/70 text-gray-200 ring-1 ring-white/15"}`}
          >
            {live ? <Radio className="w-3 h-3" aria-hidden="true" />
              : <Clock3 className="w-3 h-3" aria-hidden="true" />}
            {live ? "Live" : (countdown || "Scheduled")}
          </span>

          {/* Which publisher / stream state this carries. */}
          {(noStreams || badge) && (
            <span
              className={`absolute top-2 right-2 rounded-md px-2 py-0.5 text-[10px] font-black uppercase tracking-widest ${
                noStreams
                  ? "bg-black/70 text-gray-400 ring-1 ring-white/10"
                  : "bg-black/70 text-gray-200 ring-1 ring-white/15"
              }`}
            >
              {noStreams ? "No streams" : badge}
            </span>
          )}

          {(href || external) && (
            <span className="absolute inset-0 hidden items-center justify-center bg-black/45 group-hover:flex">
              {href
                ? <Play className="w-7 h-7 text-white fill-white" aria-hidden="true" />
                : <ExternalLink className="w-6 h-6 text-white" aria-hidden="true" />}
            </span>
          )}
        </div>

        <div className="p-3">
          <p className="text-sm font-bold leading-snug line-clamp-2">{item.name}</p>
          <p className="mt-1 text-[11px] text-gray-500 line-clamp-1">
            {[
              item.event && item.event !== item.name ? item.event : "",
              item.category,
              item.lang,
              !live && (item.start || when),
            ].filter(Boolean).join(" · ")}
          </p>
          {(scoreSummaryText || scoreStatusText) && (
            <div className="mt-2 rounded-lg bg-white/[0.04] border border-white/[0.06] px-2.5 py-1.5 space-y-0.5">
              {scoreSummaryText && (
                <p className="text-[11px] font-bold text-emerald-300 tabular-nums truncate">
                  {scoreSummaryText}
                </p>
              )}
              {scoreStatusText && (
                <p className="text-[10px] text-gray-400 truncate">{scoreStatusText}</p>
              )}
            </div>
          )}
        </div>
      </Tag>

      {scorecardLink && (
        <Link
          to={scorecardLink}
          className="flex items-center justify-between gap-2 px-3 py-2 border-t border-white/[0.06] bg-white/[0.02] hover:bg-white/[0.06] text-[11px] font-bold text-sky-300 transition-colors"
        >
          <span className="inline-flex items-center gap-1.5 truncate">
            <ClipboardList className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{isScoreLive ? "Live Scorecard" : isScoreFinished ? "Full Scorecard" : "Match Scorecard"}</span>
          </span>
          <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-75" aria-hidden="true" />
        </Link>
      )}
    </div>
  );
};

/* One row of what is on, then a short list of what is next.
 *
 * It used to be a section per tab, each with its own live and upcoming rows.
 * That put the same match in two places when two publishers carried it, and
 * buried the handful of things playing now under forty fixtures that are not.
 *
 * So: everything live, merged and deduplicated, first — that is what someone
 * opening a sports page wants. Then what is coming up, a few at a time, with
 * the rest behind a button. */
const UPCOMING_SHOWN = 12;

/* Hotstar's headings: one plain bold line, a red dot only where something is
   live, and the count as a quiet chip on the right. */
const Group = (props) => {
  const { title, tone, count, children } = props;
  const live = /red/.test(tone || "");
  return (
    <section className="mb-8 sm:mb-10">
      <div className="flex items-center justify-between gap-3 mb-3 sm:mb-4">
        <h2 className="flex items-center gap-2.5 text-lg sm:text-[22px] font-bold text-white tracking-tight">
          {live && <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse motion-reduce:animate-none" aria-hidden="true" />}
          {title}
        </h2>
        {count > 0 && (
          <span className="rounded-full bg-white/[0.05] border border-white/[0.07] px-3 py-1 text-xs sm:text-[13px] font-semibold text-gray-400 shrink-0">{count} {count === 1 ? "match" : "matches"}</span>
        )}
      </div>
      {children}
    </section>
  );
};

const formatSeriesKickoff = (startMs, fallbackDate) => {
  const n = Number(startMs);
  if (Number.isFinite(n) && n > 0) {
    try {
      const d = new Date(n);
      const day = d.toLocaleDateString([], { month: "short", day: "numeric" });
      const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      return `${day} · ${time}`;
    } catch { /* fallback below */ }
  }
  return fallbackDate || "Scheduled";
};

const formatDurationBadge = (secs) => {
  const s = Math.max(0, Math.floor(Number(secs) || 0));
  if (!s) return "";
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, "0")}`;
};

const SeriesMatchCard = ({ match, onWatch, onPlayHighlight }) => {
  const t1Name = match.team1?.name || match.team1?.shortName || "TBA";
  const t2Name = match.team2?.name || match.team2?.shortName || "TBA";
  const t1Code = match.team1?.shortName || codeForTeam(t1Name) || t1Name.slice(0, 3).toUpperCase();
  const t2Code = match.team2?.shortName || codeForTeam(t2Name) || t2Name.slice(0, 3).toUpperCase();
  const t1Logo = teamCrest(t1Code, cricbuzzTeamLogo(match.team1?.imageId));
  const t2Logo = teamCrest(t2Code, cricbuzzTeamLogo(match.team2?.imageId));
  const sources = match.streamItem?._entry?.sources || [];
  const hasPlayable = match.hasStream && sources.length > 0;
  const highlights = Array.isArray(match.highlights) ? match.highlights : [];
  const venueLine = [match.venue?.ground, match.venue?.city].filter(Boolean).join(", ");
  const kickoff = formatSeriesKickoff(match.startDate, match.scheduleDate);

  return (
    <div
      className="group flex flex-col justify-between rounded-xl bg-white/[0.03] border border-white/[0.08]
                 hover:border-white/20 hover:bg-white/[0.05] p-3.5 transition-colors"
    >
      <div>
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="font-semibold text-gray-300 truncate">
            {[match.matchDesc, match.matchFormat].filter(Boolean).join(" · ") || match.category || "Cricket"}
          </span>
          {match.isLive ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-red-600/20 text-red-400 border border-red-500/30 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />
              Live
            </span>
          ) : match.isFinished ? (
            <span className="rounded-full bg-white/[0.08] text-gray-300 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider shrink-0">
              Result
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
                <img src={t1Logo} alt={t1Name} className="w-6 h-6 rounded-full object-cover bg-white/10 shrink-0" referrerPolicy="no-referrer" />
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
                <img src={t2Logo} alt={t2Name} className="w-6 h-6 rounded-full object-cover bg-white/10 shrink-0" referrerPolicy="no-referrer" />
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
              onClick={() => onWatch(match)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer"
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
              onClick={() => onPlayHighlight?.(highlights[0], match)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer"
              title={highlights[0].title}
            >
              <Film className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Highlights{highlights.length > 1 ? ` (${highlights.length})` : ""}</span>
            </button>
          )}
        </div>

        <Link
          to={cricbuzzMatchCenterLink(match)}
          className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400 hover:text-emerald-300 transition-colors shrink-0 ml-auto"
        >
          <ClipboardList className="w-3.5 h-3.5" aria-hidden="true" />
          Scorecard
          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
};

const LiveTabsSection = ({ rows, heading, mixCricfy = false, midSlot = null }) => {
  const [fetched, setFetched] = useState(null);
  const [feeds, setFeeds] = useState({});
  const [cricfyEvents, setCricfyEvents] = useState([]);
  const [cricfyDone, setCricfyDone] = useState(!mixCricfy);
  const [liveCat, setLiveCat] = useState("All");
  const [soonCat, setSoonCat] = useState("All");
  const [playing, setPlaying] = useState(null);
  const [showAllSoon, setShowAllSoon] = useState(false);
  const [cricbuzzData, setCricbuzzData] = useState(null);
  const [footballData, setFootballData] = useState(null);
  const [mbHighlights, setMbHighlights] = useState([]);
  const [playingHighlight, setPlayingHighlight] = useState(null);
  const [selectedSeries, setSelectedSeries] = useState("All");
  const [showAllSeriesMatches, setShowAllSeriesMatches] = useState(false);
  const given = Array.isArray(rows);

  useEffect(() => {
    let alive = true;
    const pullScores = () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      fetchCricbuzzMatches().then((d) => { if (alive && d?.ok) setCricbuzzData(d); }).catch(() => {});
      fetchFootballMatches().then((d) => { if (alive && d?.ok) setFootballData(d); }).catch(() => {});
    };
    pullScores();
    fetchMovieboxCricketHighlights().then((items) => { if (alive && items?.length) setMbHighlights(items); }).catch(() => {});
    const id = setInterval(pullScores, 30_000);
    const onVis = () => { if (document.visibilityState === "visible") pullScores(); };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      alive = false;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  useEffect(() => {
    if (!mixCricfy) { setCricfyDone(true); return; }
    let alive = true;
    fetchCricfyEvents()
      .then((d) => { if (alive) { setCricfyEvents(Array.isArray(d) ? d : []); setCricfyDone(true); } })
      .catch(() => { if (alive) setCricfyDone(true); });
    return () => { alive = false; };
  }, [mixCricfy]);

  useEffect(() => {
    if (given) return;
    let alive = true;
    (async () => {
      const { data, error } = await supabase
        .from("live_channel_bundles")
        .select("*")
        .eq("is_active", true)
        .order("created_at", { ascending: false });
      if (alive) setFetched(error ? [] : data || []);
    })();
    return () => { alive = false; };
  }, [given]);

  /* Rows come from the caller when it has them, and are fetched here when it
     does not. Always include the built-in Willow, Cricket Live, and SportLink
     cricket feeds unless an admin bundle already configures them, so Willow and
     SportLink fixtures always share the same layout and merge matching sources. */
  const source = useMemo(() => {
    const base = given ? rows : fetched;
    if (given || base === null) return base;
    const extra = [...base];
    const hasKey = (key) => extra.some((r) => parseTabUrl(r?.bundle_url)?.key === key);
    if (!hasKey("willow")) {
      extra.push({ id: "builtin-willow", bundle_url: "https://m3u8-player-orcin.vercel.app/?tab=willow", title: "Willow Cricket" });
    }
    if (!hasKey("cricket")) {
      extra.push({ id: "builtin-cricket", bundle_url: "https://m3u8-player-orcin.vercel.app/?tab=cricket", title: "Cricket Live" });
    }
    if (!hasKey("sportlink")) {
      extra.push({ id: "builtin-sportlink", bundle_url: "https://m3u8-player-orcin.vercel.app/?tab=sportlink", title: "SportLink" });
    }
    return extra;
  }, [given, rows, fetched]);

  const tabRows = useMemo(
    () =>
      (source || []).filter((r) => {
        const p = parseTabUrl(r?.bundle_url);
        return p && p.key !== "live";
      }),
    [source]
  );
  const keys = Array.from(new Set(tabRows.map((r) => parseTabUrl(r.bundle_url)?.key).filter(Boolean))).join(",");

  /* Somebody looking at a list of live fixtures is about to press play on
     one, so the player and the proxy connection are made ready while they
     read — out of idle time, not out of the first frame. */
  useEffect(() => { if (keys) warmPlayer(); }, [keys]);

  /* One fetch per tab. Two saved rows can point at the same one, and matching
     a fixture across publishers needs every feed in the same place anyway. */
  useEffect(() => {
    if (!keys) return;
    let alive = true;
    keys.split(",").forEach(async (key) => {
      try {
        const { live, upcoming } = await fetchTabFeed(key);
        if (alive) setFeeds((f) => ({ ...f, [key]: { loading: false, live, upcoming, error: null } }));
      } catch (e) {
        if (alive) setFeeds((f) => ({ ...f, [key]: { loading: false, live: [], upcoming: [], error: e.message } }));
      }
    });
    return () => { alive = false; };
  }, [keys]);

  /* Everything from every tab, each fixture once.
     A match two publishers carry becomes one card holding both, so the viewer
     picks a source in the player rather than guessing between two tiles. */
  const { live, soon, loading } = useMemo(() => {
    const liveBy = new Map();
    const soonBy = new Map();
    let pending = false;

    tabRows.forEach((r) => {
      const p = parseTabUrl(r.bundle_url);
      const f = feeds[p.key];
      if (!f) { pending = true; return; }

      /* Each commentary arrives as its own stream, and they share a name once
         the worker strips "[Hindi]" — so the merge below, which keeps one
         stream per publisher, kept whichever language was listed first and
         dropped the rest. Collapsed first instead, keeping the viewer's own
         language where the match has it; the player offers the others. */
      // The Willow/Prime/Cricket worker returns live fixtures only when a stream is available.
      // A match page URL is not a media stream.
      const playableLive = (p.key === "willow" || p.key === "prime" || p.key === "cricket" || p.key === "sportlink")
        ? (f.live || []).filter((m) => typeof m.url === "string" && /^https?:\/\//i.test(m.url.trim()))
        : (f.live || []);
      oneperMatch(playableLive).forEach((m) => {
        const k = fixtureKey(m);
        const candPoster = posterFor(m, r.thumbnail);
        const at = liveBy.get(k) || { item: m, poster: candPoster, sources: [] };
        if (m.cardPoster || m.coverPoster) {
          at.poster = m.cardPoster || m.coverPoster;
          at.item = {
            ...at.item,
            ...(m.coverPoster ? { coverPoster: m.coverPoster } : {}),
            ...(m.mobilePoster ? { mobilePoster: m.mobilePoster } : {}),
            ...(m.cardPoster ? { cardPoster: m.cardPoster } : {}),
          };
        } else if (!at.poster && candPoster) {
          at.poster = candPoster;
        }
        if (m.poster && !at.item?.poster) at.item = { ...at.item, poster: m.poster };
        if (m.teamAFlag && !at.item?.teamAFlag) at.item = { ...at.item, teamAFlag: m.teamAFlag, teamA: at.item?.teamA || m.teamA };
        if (m.teamBFlag && !at.item?.teamBFlag) at.item = { ...at.item, teamBFlag: m.teamBFlag, teamB: at.item?.teamB || m.teamB };

        if (p.key === "sportlink" && Array.isArray(m.sources) && m.sources.length > 0) {
          m.sources.forEach((srv, si) => {
            if (!srv?.src) return;
            const sk = `sportlink-${m.id}-${si}`;
            if (!at.sources.some((x) => x.src === srv.src || x.key === sk)) {
              at.sources.push({
                key: sk,
                label: srv.label || `SportLink ${si + 1}`,
                src: srv.src,
                kind: srv.kind,
                ...(srv.drm ? { drm: srv.drm } : {}),
              });
            }
          });
        } else if (p.key === "cricket" && Array.isArray(m.servers) && m.servers.length > 0) {
          m.servers.forEach((srv, si) => {
            const sk = `${p.key}-${si}`;
            if (!at.sources.some((x) => x.key === sk)) {
              at.sources.push({
                key: sk,
                label: srv.name || `${p.def.label} ${si + 1}`,
                src: `${tabItemUrl(p.base, p.key, m.id, true)}&srv=${si}`,
              });
            }
          });
        } else if (!at.sources.some((x) => x.key === p.key)) {
          at.sources.push({ key: p.key, label: p.def.label, src: tabItemUrl(p.base, p.key, m.id, true) });
        }
        liveBy.set(k, at);
      });

      oneperMatch(f.upcoming || []).forEach((m) => {
        const k = fixtureKey(m);
        if (liveBy.has(k)) return;           // already on: not "coming up"
        const existing = soonBy.get(k);
        if (!existing) {
          const initialSources = (p.key === "sportlink" && Array.isArray(m.sources)) ? [...m.sources] : [];
          soonBy.set(k, {
            item: m,
            poster: posterFor(m, r.thumbnail),
            label: p.def.label,
            key: p.key,
            sources: initialSources,
          });
        } else {
          const candPoster = posterFor(m, r.thumbnail);
          if (m.cardPoster || m.coverPoster) {
            existing.poster = m.cardPoster || m.coverPoster;
            existing.item = {
              ...existing.item,
              ...(m.coverPoster ? { coverPoster: m.coverPoster } : {}),
              ...(m.mobilePoster ? { mobilePoster: m.mobilePoster } : {}),
              ...(m.cardPoster ? { cardPoster: m.cardPoster } : {}),
            };
          } else if (!existing.poster && candPoster) {
            existing.poster = candPoster;
          }
          if (m.teamAFlag && !existing.item?.teamAFlag) {
            existing.item = { ...existing.item, teamAFlag: m.teamAFlag, teamA: existing.item?.teamA || m.teamA };
          }
          if (m.teamBFlag && !existing.item?.teamBFlag) {
            existing.item = { ...existing.item, teamBFlag: m.teamBFlag, teamB: existing.item?.teamB || m.teamB };
          }
          if (p.key === "sportlink" && Array.isArray(m.sources) && m.sources.length > 0) {
            m.sources.forEach((srv) => {
              if (srv?.src && !existing.sources.some((x) => x.src === srv.src)) {
                existing.sources.push(srv);
              }
            });
          }
        }
      });
    });

    if (mixCricfy && cricfyEvents.length) {
      const httpsUrl = (u) => String(u || "").replace(/^http:\/\//i, "https://");
      for (const ev of cricfyEvents) {
        if (!ev || ev.status === "ended") continue;
        const evSrcs = cricfySources(ev);
        if (ev.status === "live" && !evSrcs.length) continue;
        const pseudoItem = {
          id: `cf:${ev.id}`,
          name: ev.title,
          category: ev.category || "Sports",
          teamA: ev.teamA || "",
          teamB: ev.teamB || "",
          logoA: ev.logoA || "",
          logoB: ev.logoB || "",
          poster: httpsUrl(ev.poster || ev.logoA || ""),
          coverPoster: httpsUrl(ev.coverPoster || ev.cardPoster || ""),
          mobilePoster: httpsUrl(ev.mobilePoster || ""),
          cardPoster: httpsUrl(ev.cardPoster || ""),
          startMs: ev.startMs || (ev.startTime ? Date.parse(ev.startTime) : undefined),
          start: ev.timeLabel || "",
          timeLabel: ev.timeLabel || "",
        };
        const k = fixtureKey(pseudoItem);
        const cfPoster = pseudoItem.cardPoster || pseudoItem.coverPoster || pseudoItem.poster || "";

        if (ev.status === "live") {
          const at = liveBy.get(k) || { item: pseudoItem, poster: cfPoster, sources: [] };
          if (!at.poster && cfPoster) at.poster = cfPoster;
          if (pseudoItem.coverPoster && !at.item.coverPoster) at.item = { ...at.item, coverPoster: pseudoItem.coverPoster, mobilePoster: pseudoItem.mobilePoster || at.item.mobilePoster };
          if (pseudoItem.logoA && !at.item.logoA) at.item = { ...at.item, logoA: pseudoItem.logoA, logoB: pseudoItem.logoB, teamA: at.item.teamA || pseudoItem.teamA, teamB: at.item.teamB || pseudoItem.teamB };
          for (const srv of evSrcs) {
            if (srv?.src && !at.sources.some((x) => x.src === srv.src)) {
              at.sources.push({ key: `cf-${ev.id}-${at.sources.length}`, ...srv });
            }
          }
          liveBy.set(k, at);
        } else if (ev.status === "upcoming" && !liveBy.has(k)) {
          const existing = soonBy.get(k);
          if (!existing) {
            soonBy.set(k, {
              item: pseudoItem,
              poster: cfPoster,
              label: ev.category || "Sports",
              key: "cricfy",
              sources: evSrcs,
            });
          } else {
            if (!existing.poster && cfPoster) existing.poster = cfPoster;
            if (pseudoItem.logoA && !existing.item.logoA) {
              existing.item = { ...existing.item, logoA: pseudoItem.logoA, logoB: pseudoItem.logoB, teamA: existing.item.teamA || pseudoItem.teamA, teamB: existing.item.teamB || pseudoItem.teamB };
            }
            for (const srv of evSrcs) {
              if (srv?.src && !existing.sources.some((x) => x.src === srv.src)) {
                existing.sources.push(srv);
              }
            }
          }
        }
      }
    }

    /* India first in live; chronological kickoff time first in upcoming (India ties first). */
    const byIndia = (a, b) => Number(isIndiaFixture(b.item)) - Number(isIndiaFixture(a.item));
    const bySoon = (a, b) => {
      const sa = Number.isFinite(a.item?.startMs) ? a.item.startMs : Number.MAX_SAFE_INTEGER;
      const sb = Number.isFinite(b.item?.startMs) ? b.item.startMs : Number.MAX_SAFE_INTEGER;
      if (sa !== sb) return sa - sb;
      return byIndia(a, b);
    };
    return {
      live: [...liveBy.values()].sort(byIndia),
      soon: [...soonBy.entries()].filter(([key]) => !liveBy.has(key)).map(([, entry]) => entry).sort(bySoon),
      loading: pending || !cricfyDone,
    };
  }, [feeds, tabRows, mixCricfy, cricfyEvents, cricfyDone]);

  const catOf = (entry) => entry?.item?.category || entry?.item?.event || "Sports";
  const liveCats = useMemo(() => {
    const counts = {};
    for (const e of live) { const c = catOf(e); counts[c] = (counts[c] || 0) + 1; }
    const list = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    return list.length > 1 ? [["All", live.length], ...list] : [];
  }, [live]);
  const soonCats = useMemo(() => {
    const counts = {};
    for (const e of soon) { const c = catOf(e); counts[c] = (counts[c] || 0) + 1; }
    const list = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    return list.length > 1 ? [["All", soon.length], ...list] : [];
  }, [soon]);

  const filteredLive = useMemo(
    () => (liveCat === "All" ? live : live.filter((e) => catOf(e) === liveCat)),
    [live, liveCat]
  );
  const filteredSoon = useMemo(
    () => (soonCat === "All" ? soon : soon.filter((e) => catOf(e) === soonCat)),
    [soon, soonCat]
  );

  const seriesJoined = useMemo(() => {
    const rawSeries = deriveSeriesFromMatches(cricbuzzData);
    if (!rawSeries.length) return [];
    const streamPool = [...live, ...soon].map((e) => ({
      ...e.item,
      event: e.item?.event || e.label || "",
      category: e.item?.category || e.item?.event || "",
      sources: e.sources,
      poster: e.poster,
      _entry: e,
    }));
    const joined = joinSeriesWithStreams(rawSeries, streamPool);
    if (!mbHighlights.length) return joined;
    return joined.map((ser) => ({
      ...ser,
      seriesHighlights: matchHighlightsForSeries(ser, mbHighlights),
      matches: ser.matches.map((m) => ({
        ...m,
        highlights: matchHighlightsForCricbuzzMatch(m, mbHighlights),
      })),
    }));
  }, [cricbuzzData, live, soon, mbHighlights]);

  const seriesTabs = useMemo(() => {
    if (!seriesJoined.length) return [];
    const total = seriesJoined.reduce((acc, s) => acc + s.matches.length, 0);
    return [
      { id: "All", label: "All Series", count: total, liveCount: seriesJoined.reduce((a, s) => a + (s.liveCount || 0), 0), playableCount: seriesJoined.reduce((a, s) => a + (s.playableCount || 0), 0) },
      ...seriesJoined.map((s) => ({
        id: s.seriesId || s.seriesName,
        label: s.seriesName,
        category: s.category,
        count: s.matches.length,
        liveCount: s.liveCount || 0,
        playableCount: s.playableCount || 0,
      })),
    ];
  }, [seriesJoined]);

  const shownSeriesList = useMemo(() => {
    if (selectedSeries === "All") return seriesJoined;
    const picked = seriesJoined.filter((s) => (s.seriesId || s.seriesName) === selectedSeries);
    return picked.length ? picked : seriesJoined;
  }, [seriesJoined, selectedSeries]);

  const openSeriesStream = (match) => {
    const entry = match?.streamItem?._entry;
    if (!entry?.sources?.length) return;
    setPlaying({
      title: `${match.team1?.name || match.team1?.shortName} vs ${match.team2?.name || match.team2?.shortName}`,
      section: match.seriesName || "Cricket Series",
      scorecardMatchId: match.matchId || "",
      sources: entry.sources.map(({ label, src, kind, drm, proxy }) => ({
        label,
        src,
        ...(kind ? { kind } : {}),
        ...(drm ? { drm } : {}),
        ...(proxy ? { proxy } : {}),
      })),
      poster: entry.poster,
    });
  };

  if ((!source || !tabRows.length) && !seriesJoined.length) return null;

  const shownSoon = showAllSoon ? filteredSoon : filteredSoon.slice(0, UPCOMING_SHOWN);
  const hidden = filteredSoon.length - shownSoon.length;
  const nothing = !loading && !live.length && !soon.length && !seriesJoined.length;

  return (
    <div className="mt-8 sm:mt-10">
      {heading && (
        <h2 className="text-lg sm:text-xl font-semibold tracking-wide flex items-center gap-2 mb-4 sm:mb-6 text-red-400">
          <Radio className="w-5 h-5 shrink-0" aria-hidden="true" /> {heading}
        </h2>
      )}

      {loading && (
        <div className={LANDSCAPE_GRID}>
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="aspect-video rounded-xl bg-white/[0.04] animate-pulse" />
          ))}
        </div>
      )}

      {nothing && (
        <p className="flex items-center gap-2 text-xs text-gray-500">
          <AlertCircle className="w-4 h-4" aria-hidden="true" />
          Nothing is on right now, and nothing is scheduled.
        </p>
      )}

      {!loading && live.length > 0 && (
        <Group title="Live now" icon={Radio} tone="text-red-400" count={filteredLive.length}>
          {liveCats.length > 0 && (
            <div className="flex gap-2 overflow-x-auto pb-3 mb-2 -mx-1 px-1 scrollbar-none">
              {liveCats.map(([c, count]) => (
                <button key={c} type="button" onClick={() => setLiveCat(c)}
                  className={`flex-none px-3 py-1.5 rounded-full text-xs font-semibold border whitespace-nowrap transition ${c === liveCat ? "bg-red-600 border-red-500 text-white" : "bg-white/[0.04] border-white/[0.08] text-gray-300 hover:bg-white/10"}`}>
                  {c} <span className="opacity-70">{count}</span>
                </button>
              ))}
            </div>
          )}
          <div className={LANDSCAPE_GRID}>
            {filteredLive.map((e, i) => {
              const cbMatch = matchCricbuzzToFixture({ ...e.item, category: catOf(e) }, cricbuzzData);
              const fbMatch = !cbMatch ? matchFootballToFixture({ ...e.item, category: catOf(e) }, footballData) : null;
              return (
                <Card
                  key={`l-${e.sources[0]?.src || e.item?.id || i}`}
                  item={e.item}
                  live
                  cricbuzzMatch={cbMatch}
                  footballMatch={fbMatch}
                  href={e.sources[0]?.src || null}
                  fallbackPoster={e.poster}
                  badge={e.sources.length > 1
                    ? `${e.sources.length} sources`
                    : e.item.langCount > 1
                      ? `${e.sources[0]?.label} · ${e.item.langCount} languages`
                      : e.sources[0]?.label}
                  onPlay={(item) => setPlaying({
                    title: item.name,
                    section: "Live Now",
                    scorecardMatchId: cbMatch?.matchId || fbMatch?.gameId || "",
                    scorecardSport: cbMatch ? "cricket" : fbMatch ? "football" : "",
                    sources: e.sources.map(({ label, src, kind, drm, proxy }) => ({
                      label,
                      src,
                      ...(kind ? { kind } : {}),
                      ...(drm ? { drm } : {}),
                      ...(proxy ? { proxy } : {}),
                    })),
                    poster: e.poster,
                  })}
                />
              );
            })}
          </div>
        </Group>
      )}

      {midSlot}

      {seriesJoined.length > 0 && (
        <Group
          title="Ongoing & Scheduled Cricket Series"
          icon={Calendar}
          tone="text-emerald-300"
          count={seriesTabs[0]?.count || 0}
        >
          <div className="flex gap-2 overflow-x-auto pb-3 mb-4 -mx-1 px-1 scrollbar-none">
            {seriesTabs.map((tab) => {
              const active = tab.id === selectedSeries;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setSelectedSeries(tab.id);
                    setShowAllSeriesMatches(false);
                  }}
                  className={`flex-none inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border whitespace-nowrap transition cursor-pointer ${
                    active
                      ? "bg-emerald-600 border-emerald-500 text-white"
                      : "bg-white/[0.04] border-white/[0.08] text-gray-300 hover:bg-white/10"
                  }`}
                >
                  {tab.liveCount > 0 && (
                    <span className="w-1.5 h-1.5 rounded-full bg-red-400 animate-pulse" aria-hidden="true" />
                  )}
                  {tab.label}
                  <span className="opacity-75">{tab.count}</span>
                  {tab.playableCount > 0 && tab.id !== "All" && (
                    <span className="ml-0.5 rounded bg-black/25 px-1.5 py-0.5 text-[10px] text-emerald-200">
                      {tab.playableCount} Live/Stream
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="space-y-6">
            {(selectedSeries === "All" && !showAllSeriesMatches ? shownSeriesList.slice(0, 4) : shownSeriesList).map((ser) => {
              const matchesToShow = selectedSeries === "All" ? ser.matches.slice(0, 6) : ser.matches;
              return (
                <div key={ser.seriesId || ser.seriesName} className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <h3 className="text-sm sm:text-base font-bold text-white truncate">{ser.seriesName}</h3>
                      {ser.category && (
                        <span className="rounded-full bg-white/[0.06] border border-white/[0.08] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-gray-300 shrink-0">
                          {ser.category}
                        </span>
                      )}
                    </div>
                    <span className="text-xs text-gray-400 shrink-0">
                      {ser.liveCount > 0 ? `${ser.liveCount} live · ` : ""}
                      {ser.upcomingCount > 0 ? `${ser.upcomingCount} upcoming` : `${ser.recentCount} completed`}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {matchesToShow.map((m) => (
                      <SeriesMatchCard
                        key={m.matchId}
                        match={m}
                        onWatch={openSeriesStream}
                        onPlayHighlight={(clip) => setPlayingHighlight({
                          subjectId: clip.subjectId,
                          title: clip.title,
                          poster: clip.cover || "",
                        })}
                      />
                    ))}
                  </div>
                  {ser.seriesHighlights?.length > 0 && (
                    <div className="pt-1">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-300 mb-2">
                        <Film className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Series Highlights ({ser.seriesHighlights.length})</span>
                      </div>
                      <div className="flex gap-2.5 overflow-x-auto pb-2 scrollbar-none">
                        {ser.seriesHighlights.slice(0, 8).map((clip) => (
                          <button
                            key={clip.subjectId}
                            type="button"
                            onClick={() => setPlayingHighlight({
                              subjectId: clip.subjectId,
                              title: clip.title,
                              poster: clip.cover || "",
                            })}
                            className="flex-none w-52 sm:w-56 rounded-xl bg-white/[0.03] border border-white/[0.08] hover:border-amber-400/40 overflow-hidden text-left transition cursor-pointer group"
                          >
                            <div className="relative aspect-video bg-black/60">
                              {clip.cover && (
                                <img src={clip.cover} alt={clip.title} className="w-full h-full object-cover" loading="lazy" referrerPolicy="no-referrer" />
                              )}
                              <div className="absolute inset-0 bg-black/30 flex items-center justify-center group-hover:bg-black/15 transition">
                                <span className="w-9 h-9 rounded-full bg-amber-500 text-black flex items-center justify-center shadow-lg">
                                  <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
                                </span>
                              </div>
                              {clip.duration > 0 && (
                                <span className="absolute bottom-1.5 right-1.5 rounded bg-black/80 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                                  {formatDurationBadge(clip.duration)}
                                </span>
                              )}
                            </div>
                            <p className="p-2 text-[11px] font-semibold text-gray-200 line-clamp-2 leading-snug">
                              {clip.title}
                            </p>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {selectedSeries === "All" && shownSeriesList.length > 4 && (
            <button
              type="button"
              onClick={() => setShowAllSeriesMatches((v) => !v)}
              className="mt-4 w-full sm:w-auto rounded-full bg-white/[0.06] px-5 py-2 text-xs font-semibold
                         text-gray-200 ring-1 ring-white/10 hover:bg-white/[0.12] hover:text-white transition-colors cursor-pointer"
            >
              {showAllSeriesMatches ? "Show fewer series" : `View all ${shownSeriesList.length} ongoing series`}
            </button>
          )}
        </Group>
      )}

      {!loading && soon.length > 0 && (
        <Group title="Scheduled & Coming up" icon={Clock3} tone="text-gray-300" count={filteredSoon.length}>
          {soonCats.length > 0 && (
            <div className="flex gap-2 overflow-x-auto pb-3 mb-2 -mx-1 px-1 scrollbar-none">
              {soonCats.map(([c, count]) => (
                <button key={c} type="button" onClick={() => { setSoonCat(c); setShowAllSoon(false); }}
                  className={`flex-none px-3 py-1.5 rounded-full text-xs font-semibold border whitespace-nowrap transition ${c === soonCat ? "bg-blue-600 border-blue-500 text-white" : "bg-white/[0.04] border-white/[0.08] text-gray-300 hover:bg-white/10"}`}>
                  {c} <span className="opacity-70">{count}</span>
                </button>
              ))}
            </div>
          )}
          <div className={LANDSCAPE_GRID}>
            {shownSoon.map((e, i) => {
              const streamCount = e.sources?.length || 0;
              const cbMatch = matchCricbuzzToFixture({ ...e.item, category: catOf(e) }, cricbuzzData);
              const fbMatch = !cbMatch ? matchFootballToFixture({ ...e.item, category: catOf(e) }, footballData) : null;
              return (
                <Card key={`u-${e.item.id || i}`} item={e.item} live={false}
                  cricbuzzMatch={cbMatch}
                  footballMatch={fbMatch}
                  href={streamCount > 0 ? e.sources[0].src : null}
                  fallbackPoster={e.poster}
                  noStreams={e.key === "sportlink" && streamCount === 0}
                  badge={streamCount > 1 ? `${streamCount} streams` : streamCount === 1 ? (e.sources[0].label || e.label) : e.label}
                  onPlay={streamCount > 0 ? (item) => setPlaying({
                    title: item.name,
                    section: "Scheduled",
                    scorecardMatchId: cbMatch?.matchId || fbMatch?.gameId || "",
                    scorecardSport: cbMatch ? "cricket" : fbMatch ? "football" : "",
                    sources: e.sources.map(({ label, src, kind, drm, proxy }) => ({
                      label,
                      src,
                      ...(kind ? { kind } : {}),
                      ...(drm ? { drm } : {}),
                      ...(proxy ? { proxy } : {}),
                    })),
                    poster: e.poster,
                  }) : undefined}
                  allowExternal={e.key !== "willow" && e.key !== "prime" && e.key !== "cricket" && e.key !== "sportlink" && e.key !== "cricfy"} />
              );
            })}
          </div>

          {/* The feeds together run to dozens of fixtures, most of them days
              out. A few, and the rest for whoever wants them. */}
          {hidden > 0 && (
            <button
              type="button"
              onClick={() => setShowAllSoon(true)}
              className="mt-5 w-full sm:w-auto rounded-full bg-white/[0.06] px-6 py-2.5 text-sm font-semibold
                         text-gray-200 ring-1 ring-white/10 hover:bg-white/[0.12] hover:text-white transition-colors
                         focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              View all {hidden + shownSoon.length}
            </button>
          )}
          {showAllSoon && filteredSoon.length > UPCOMING_SHOWN && (
            <button
              type="button"
              onClick={() => setShowAllSoon(false)}
              className="mt-5 w-full sm:w-auto rounded-full px-6 py-2.5 text-sm font-semibold
                         text-gray-500 hover:text-white transition-colors"
            >
              Show fewer
            </button>
          )}
        </Group>
      )}

      <LiveViewer
        open={!!playing}
        title={playing?.title || ""}
        sources={playing?.sources}
        poster={playing?.poster}
        scorecardMatchId={playing?.scorecardMatchId || ""}
        scorecardSport={playing?.scorecardSport || ""}
        streamType="live_sports"
        section={playing?.section || "Live Sports"}
        onClose={() => setPlaying(null)}
      />

      {playingHighlight && (
        <HighlightPlayer
          mbSubjectId={playingHighlight.subjectId}
          title={playingHighlight.title}
          poster={playingHighlight.poster}
          accent="#f59e0b"
          onClose={() => setPlayingHighlight(null)}
        />
      )}
    </div>
  );
};

export default LiveTabsSection;
