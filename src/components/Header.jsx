import React, { useContext, useState, useEffect, useRef, useCallback, useMemo } from "react";
import ProgressiveImg from "./ProgressiveImg";
import { SITE_ORIGIN, ownUrl } from "../utils/seo";
import { isIndiaMensMatch } from "../utils/indiaMatch";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "../utils/supabaseClient";
import { FaWhatsapp } from "react-icons/fa";
import { Copy, Zap, Sparkles, ChevronRight,
         Goal, Trophy, Play, ImageOff, Flame, Star, Download,
         Film, Music, Tv, Search, Clock } from "lucide-react";
import { AppContext } from "../context/AppContext";
import MobileDetailSheet from "./MobileDetailSheet";
import DesktopDetailOverlay from "../paged/DesktopDetailOverlay";
import { LIVE_SHOWS, liveStatus, useLiveClock } from "../utils/liveShow";
import { seasonNo } from "../utils/titleEpisodes";
import { teamCrest } from "../utils/teamCrest";
import { POSTER_GRID } from "../utils/posterGrid";
import ScrollRow from "./ScrollRow";
import ContinueWatchingRow from "./ContinueWatchingRow";
import TrendingNumbersRow from "./TrendingNumbersRow";
import UpcomingOttRow from "./UpcomingOttRow";
import { fetchTrending } from "../utils/trending";
import { enrichMovies, buildShelves, mxRowName } from "../utils/homeShelves";
import { STUDIOS } from "../utils/studios";
import { CATEGORY_STUDIOS, hsImg } from "../utils/categories";
import { readContinueList } from "../utils/continueWatching";
import { fetchHeroFixtures, splitTeams, heroPlayUrl, fixtureKey } from "../utils/liveTabs";
import { fetchHotstarSportsPosters, matchHotstarPoster } from "../utils/hotstarSports";
import { fetchAllrounderPosters, matchAllrounderPoster } from "../utils/allrounderPosters";
import { codeForTeam } from "../utils/teamCrest";
import { langName } from "../utils/langs";
import { detectHeroMatchSport, formatHeroMatchMeta } from "../utils/heroMatchMeta";
import LiveViewer from "./LiveViewer";
import StoriesViewer, { storyFromFresh, storyFromManual } from "./StoriesViewer";
import { useSiteSettings } from "../utils/siteSettings";
import { backendUrl } from "../utils/api";
// ─── MATCH HASH ENCODER ───────────────────────────────────────────────────────
function encodeMatchHash(payload) {
  return btoa(JSON.stringify(payload))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

// ─── CONSTANTS ────────────────────────────────────────────────────────────────
const API_BASE = backendUrl;
const WT20_SERIES_ID   = "12672";

// ─── FLAGS / HELPERS ──────────────────────────────────────────────────────────
const ICC_FLAGS = {
  ENG:"🏴󠁧󠁢󠁥󠁮󠁧󠁿",SL:"🇱🇰",AUS:"🇦🇺",SA:"🇿🇦",IND:"🇮🇳",AFG:"🇦🇫",
  PAK:"🇵🇰",NZ:"🇳🇿",WI:"🏴",SCO:"🏴󠁧󠁢󠁳󠁣󠁴󠁿",IRE:"🇮🇪",BAN:"🇧🇩",NED:"🇳🇱",
};
function getFlag(c) { return ICC_FLAGS[c] || "🏏"; }
const BCCI_FMT = { "One Day D/N":"ODI","One Day":"ODI","T20":"T20I","Test":"Test","Test D/N":"Test" };
function bcciFmt(t) { return BCCI_FMT[t] || t || "MATCH"; }

// ─── LIVE SPORTS HOOK ─────────────────────────────────────────────────────────
function useLiveSports() {
  const [matches, setMatches] = useState([]);
  const [loading, setLoading] = useState(true);

  const fetch_ = useCallback(async () => {
    const out = [];
    let feedFixtures = [];   // FanCode and SonyLiv's live fixtures, for their posters

    // BCCI India cricket
    try {
      const r = await fetch(`${API_BASE}/api/bcci/live`);
      if (r.ok) {
        const j = await r.json();
        /* India's senior men only. BCCI's live feed now carries every live
           match in the world, so without this the home page strip fills with
           Duleep Trophy zonal games and other boards' fixtures. */
        /* Live only. The endpoint is called /live but its array carries
           finished games too — the AUS v BAN fixtures come back as
           MatchStatus "complete" — so without this the hero would headline a
           match that ended hours ago with a "Live now" pill on it. */
        const isLiveStatus = (m) =>
          String(m?.MatchStatus ?? "").trim().toLowerCase() === "live";

        (j.liveMatches||[]).filter(isIndiaMensMatch).filter(isLiveStatus).forEach(m => out.push({
          id: `bcci-${m.MatchID}`,
          sport: "cricket", type: "bcci",
          badge: bcciFmt(m.MatchType),
          homeCode: m.FirstBattingTeamCode||"—",
          awayCode: m.SecondBattingTeamCode||"—",
          homeFlag: getFlag(m.FirstBattingTeamCode),
          awayFlag: getFlag(m.SecondBattingTeamCode),
          homeScore: m["1FallScore"] ? `${m["1FallScore"]}/${m["1FallWickets"]||0}` : null,
          awayScore: m["2FallScore"] ? `${m["2FallScore"]}/${m["2FallWickets"]||0}` : null,
          homeOvers: m["1FallOvers"]||"",
          striker: m.CurrentStrikerName ? `★ ${m.CurrentStrikerName} ${m.StrikerRuns}(${m.StrikerBalls})` : "",
          status: m.ChasingText||"",
          /* Everything below is straight off the feed — no invented view
             counts or "watching now" figures, because we do not have them and
             a made-up number on a live card is worse than no number. */
          homeName:  m.FirstBattingTeamName || m.FirstBattingTeamCode || "",
          awayName:  m.SecondBattingTeamName || m.SecondBattingTeamCode || "",
          series:    m.CompetitionName || "",
          matchOrder: m.MatchOrder || "",
          venue:     m.GroundName || "",
          year:      (m.MatchDate || "").slice(0, 4),
          hash: encodeMatchHash({
            sport:"cricket", type:"bcci",
            homeCode: m.FirstBattingTeamCode||"—",
            awayCode: m.SecondBattingTeamCode||"—",
            matchData: m,
          }),
        }));
      }
    } catch { /* non-fatal football score fetch */ }

    /* Anything watchable right now on FanCode or SonyLiv.
       BCCI and WT20 above say which matches exist; these say which ones this
       site can actually put on screen — so a live fixture reaches the home
       hero as something to watch, not only something to read a score about.
       India first, and only a couple, because the hero is not a listings page.

       A failing feed costs its own fixtures and nothing else; the rest of the
       hero is built from other sources entirely. */
    try {
      const { live: playable } = await fetchHeroFixtures({ upcomingPerSource: 0 });
      feedFixtures = playable;
      playable.slice(0, 6).forEach((m) => {
        const sides = splitTeams(m.name);
        /* The feeds name their sides and nothing else, so the code every flag
           lookup here needs has to come from the name. Without it the cover
           drew an empty circle with "Australia" faded inside, having asked for
           the flag of a country called AUSTRALIA rather than AUS.
           A club resolves to nothing, which is right — it has no flag. */
        const hc = codeForTeam(sides ? sides.home : m.name);
        const ac = codeForTeam(sides ? sides.away : "");
        const inferredSport = detectHeroMatchSport({
          category: m.category,
          event: m.event,
          badge: m.category || m.source,
          series: m.event || m.source,
        });
        out.push({
          id: `fx-${m.tabKey}-${m.id}`,
          sport: inferredSport, type: "fixture",
          badge: (m.category || m.source || "LIVE").toUpperCase(),
          // The code where there is one, the name where there is not: the
          // cover prints this, and "Kashima Antlers" beats a blank circle.
          homeCode: hc || (sides ? sides.home : (m.name || "")),
          awayCode: ac || (sides ? sides.away : ""),
          homeFlag: hc ? getFlag(hc) : null,
          awayFlag: ac ? getFlag(ac) : null,
          homeFlagUrl: m.teamAFlag || null,
          awayFlagUrl: m.teamBFlag || null,
          homeScore: null, awayScore: null, homeOvers: "", striker: "",
          status: m.event || "",
          homeName: sides ? sides.home : (m.name || ""),
          awayName: sides ? sides.away : "",
          series: m.event || m.source,
          venue: "", matchOrder: "",
          /* Both, because the hero reaches for a cover first and a poster
             second — a fixture that set only one showed a blank backdrop. */
          poster: m.mobilePoster || m.poster || m.cardPoster || m.logo || null,
          cover_poster: m.coverPoster || m.cardPoster || m.poster || m.logo || null,
          title_logo: m.titleLogo || undefined,
          // Which commentaries it has, the one it opens in first.
          languages: m.langs || [],
          // Direct JSON match streams (all merged servers/tabs for LiveViewer).
          sources: m.sources || [],
          playSrc: m.sources?.[0]?.src || heroPlayUrl(m),
          playTitle: m.name,
        });
      });
    } catch { /* the feeds are optional here */ }

    // WT20 Women's T20 WC
    try {
      const r = await fetch(`${API_BASE}/api/wt20/schedule?series_ids=${WT20_SERIES_ID}&game_count=10`);
      if (r.ok) {
        const j = await r.json();
        (j.data?.matches||[]).filter(m=>m.live).forEach(m => {
          const sc = m.scores?.[0];
          out.push({
            id: `wt20-${m.match_id}`,
            sport: "cricket", type: "wt20",
            badge: "T20I",
            homeCode: m.teama_short||"—",
            awayCode: m.teamb_short||"—",
            homeFlag: getFlag(m.teama_short),
            awayFlag: getFlag(m.teamb_short),
            homeScore: sc ? `${sc.team_runs}/${sc.team_wickets}` : null,
            awayScore: null,
            homeOvers: sc?.team_overs||"",
            striker: "",
            status: m.match_result||"",
            hash: encodeMatchHash({
              sport:"cricket", type:"wt20",
              homeCode: m.teama_short||"—",
              awayCode: m.teamb_short||"—",
              matchId: m.match_id,
            }),
          });
        });
      }
    } catch { /* non-fatal football score fetch */ }

    // Football (ESPN live matches across EPL, Championship, La Liga, A-League, etc.)
    try {
      const r = await fetch(`${API_BASE}/api/football/matches`, { signal: AbortSignal.timeout?.(6000) });
      if (r.ok) {
        const j = await r.json();
        (j.live || []).slice(0, 6).forEach((m) => {
          out.push({
            id: `fb-${m.gameId}`,
            gameId: String(m.gameId),
            sport: "football",
            type: "espn_football",
            badge: m.league?.abbreviation || m.league?.name || "Football",
            series: m.league?.name || "",
            homeName: m.home?.name || m.home?.shortName || "",
            awayName: m.away?.name || m.away?.shortName || "",
            homeCode: m.home?.abbreviation || m.home?.shortName || "—",
            awayCode: m.away?.abbreviation || m.away?.shortName || "—",
            homeFlagUrl: m.home?.logo || null,
            awayFlagUrl: m.away?.logo || null,
            homeScore: m.home?.score ?? null,
            awayScore: m.away?.score ?? null,
            homeOvers: "",
            striker: "",
            status: m.status?.displayClock || m.status?.shortDetail || "",
            hash: encodeMatchHash({
              sport: "football",
              type: "espn_football",
              homeCode: m.home?.abbreviation || m.home?.shortName || "—",
              awayCode: m.away?.abbreviation || m.away?.shortName || "—",
              leagueLabel: m.league?.name || "Football",
              title: `${m.home?.name || ""} vs ${m.away?.name || ""}`,
              matchId: m.gameId,
            }),
          });
        });
      }
    } catch { /* non-fatal football score fetch */ }

    // NBA Basketball (ESPN live games)
    try {
      const r = await fetch(`${API_BASE}/api/nba/matches`, { signal: AbortSignal.timeout?.(6000) });
      if (r.ok) {
        const j = await r.json();
        (j.live || []).slice(0, 6).forEach((m) => {
          out.push({
            id: `nba-${m.gameId}`,
            gameId: String(m.gameId),
            sport: "basketball",
            type: "espn_nba",
            badge: "NBA",
            series: "NBA",
            homeName: m.away?.name || m.away?.shortName || "",
            awayName: m.home?.name || m.home?.shortName || "",
            homeCode: m.away?.abbreviation || m.away?.shortName || "—",
            awayCode: m.home?.abbreviation || m.home?.shortName || "—",
            homeFlagUrl: m.away?.logo || null,
            awayFlagUrl: m.home?.logo || null,
            homeScore: m.away?.score ?? null,
            awayScore: m.home?.score ?? null,
            homeOvers: "",
            striker: "",
            status: `${m.status?.periodLabel || ""} ${m.status?.displayClock || m.status?.shortDetail || ""}`.trim(),
            hash: encodeMatchHash({
              sport: "basketball",
              type: "espn_nba",
              homeCode: m.away?.abbreviation || m.away?.shortName || "—",
              awayCode: m.home?.abbreviation || m.home?.shortName || "—",
              leagueLabel: "NBA",
              title: `${m.away?.name || ""} vs ${m.home?.name || ""}`,
              matchId: m.gameId,
            }),
          });
        });
      }
    } catch { /* non-fatal nba score fetch */ }

    /* Enrich every home hero match with its matching JSON feed streams (so clicking
       plays the actual JSON match in LiveViewer instead of opening Match Centre),
       deduplicate matching fixtures, and attach Hotstar first, then AllrounderLive
       desktop + mobile posters. */
    const [hsItems, arItems] = await Promise.all([
      fetchHotstarSportsPosters().catch(() => []),
      fetchAllrounderPosters().catch(() => []),
    ]);
    const words = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const isWomen = (s) => /\b(women'?s?|woman|w)\b/i.test(String(s || ""));
    const matchFixtureFor = (m) => {
      const a = words(m.homeName || m.homeCode), b = words(m.awayName || m.awayCode);
      if (!a || !b) return null;
      const mKey = fixtureKey({ name: `${m.homeName || m.homeCode} vs ${m.awayName || m.awayCode}` });
      const mW = isWomen(`${m.homeName} ${m.awayName} ${m.series}`);
      return feedFixtures.find((f) => {
        if (mW !== isWomen(`${f.name} ${f.event}`)) return false;
        if (fixtureKey(f) === mKey) return true;
        const n = words(f.name);
        return n.includes(a) && n.includes(b);
      }) || null;
    };

    const deduped = [];
    const seenFixtures = new Set();
    let fixtureAdded = 0;
    for (const m of out) {
      const mTitle = m.playTitle || `${m.homeName || m.homeCode} vs ${m.awayName || m.awayCode}`;
      const fk = m.sport === "cricket" ? `${fixtureKey({ name: mTitle })}|${isWomen(mTitle) ? "w" : "m"}` : m.id;

      const hit = matchFixtureFor(m);
      if (hit) {
        if (!m.playSrc) {
          m.playSrc = hit.sources?.[0]?.src || heroPlayUrl(hit);
          m.playTitle = hit.name;
        }
        if ((!m.sources || !m.sources.length) && Array.isArray(hit.sources) && hit.sources.length) {
          m.sources = hit.sources;
        }
        if (!m.poster && (hit.mobilePoster || hit.poster || hit.cardPoster || hit.logo)) {
          m.poster = hit.mobilePoster || hit.poster || hit.cardPoster || hit.logo;
        }
        if (!m.cover_poster && (hit.coverPoster || hit.cardPoster || hit.poster || hit.logo)) {
          m.cover_poster = hit.coverPoster || hit.cardPoster || hit.poster || hit.logo;
        }
        if (!m.homeFlagUrl && hit.teamAFlag) m.homeFlagUrl = hit.teamAFlag;
        if (!m.awayFlagUrl && hit.teamBFlag) m.awayFlagUrl = hit.teamBFlag;
      }

      const hs = matchHotstarPoster(m, hsItems);
      if (hs) {
        m.poster = hs.mobilePoster || hs.cardPoster || hs.coverPoster || m.poster;
        m.cover_poster = hs.coverPoster || hs.cardPoster || m.cover_poster;
        if (hs.titleLogo && !m.title_logo) m.title_logo = hs.titleLogo;
      } else {
        const ar = matchAllrounderPoster(m, arItems);
        if (ar) {
          const fallbackPoster = /sofascore\.com\/api\/v1\/unique-tournament\//i.test(String(m.poster || "")) ? null : m.poster;
          const fallbackCover = /sofascore\.com\/api\/v1\/unique-tournament\//i.test(String(m.cover_poster || "")) ? null : m.cover_poster;
          m.poster = ar.mobilePoster || ar.coverPoster || fallbackPoster;
          m.cover_poster = ar.coverPoster || ar.mobilePoster || fallbackCover;
        }
      }

      if (m.sport === "cricket") {
        if (seenFixtures.has(fk)) continue;
        if (m.type === "fixture") {
          if (fixtureAdded >= 2) continue;
          fixtureAdded += 1;
        }
        seenFixtures.add(fk);
      }
      deduped.push(m);
    }

    setMatches(deduped);
    setLoading(false);
  }, []);

  useEffect(() => {
    fetch_();
    const t = setInterval(fetch_, 45000);
    return () => clearInterval(t);
  }, [fetch_]);

  return { matches, loading };
}

// ─── PULSING DOT ──────────────────────────────────────────────────────────────
function Dot({ color="#ef4444", size=5 }) {
  return (
    <span className="relative flex shrink-0" style={{width:size,height:size}}>
      <span className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-60"
        style={{background:color}}/>
      <span className="relative inline-flex rounded-full h-full w-full"
        style={{background:color}}/>
    </span>
  );
}

// ─── ON-AIR BANNER ────────────────────────────────────────────────────────────
/* A nightly telecast that's mid-broadcast. Deliberately unlike the live-sports
   strip above it: sports is a muted card built around a running score, so it
   stays quiet and factual. A telecast has no score — the only thing worth
   saying is that it's on right now and for how much longer — so this one is
   loud on purpose: the show's own backdrop, an equalizer instead of a ping
   dot, and a red edge that makes it the first thing the eye lands on. It
   exists only while the show is actually on air. */
function OnAirBars() {
  return (
    <span className="flex items-end gap-[3px] h-4 shrink-0" aria-hidden="true">
      {[0, 180, 360, 120].map((delay, i) => (
        <span key={i}
          className="onair-bar w-[3px] h-full rounded-full bg-red-500"
          style={{ animationDelay: `${delay}ms` }} />
      ))}
    </span>
  );
}

function LiveShowBanner() {
  const navigate = useNavigate();
  const clock = useLiveClock();
  const [row, setRow] = useState(null);

  // Whichever telecast is on air this minute, if any.
  const onAir = useMemo(() => {
    for (const show of Object.values(LIVE_SHOWS)) {
      const st = liveStatus(show, clock);
      if (st.live) return { show, st };
    }
    return null;
  }, [clock]);

  const slug = onAir?.show.slug || null;

  /* Artwork comes from the show's own row, so the banner never drifts from
     what the rest of the site shows for it. */
  useEffect(() => {
    if (!slug) { setRow(null); return; }
    let alive = true;
    (async () => {
      const { data } = await supabase.from("watch_html")
        .select("slug,title,poster,cover_poster,title_logo").eq("slug", slug).limit(1);
      if (alive) setRow(data?.[0] || null);
    })();
    return () => { alive = false; };
  }, [slug]);

  if (!onAir) return null;
  const { show, st } = onAir;
  const art = row?.cover_poster || row?.poster || null;

  return (
    <button
      onClick={() => navigate(`/watch/${show.slug}`)}
      className="w-full max-w-[1800px] mt-4 text-left group relative overflow-hidden rounded-2xl border border-red-500/30 hover:border-red-500/60 transition-all duration-300 active:scale-[0.995] shadow-[0_0_40px_rgba(239,68,68,0.12)] hover:shadow-[0_0_60px_rgba(239,68,68,0.22)]"
    >
      {art && (
        <img src={art} alt="" aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover object-top opacity-40 scale-105 group-hover:opacity-55 group-hover:scale-110 transition-all duration-700" />
      )}
      <div className="absolute inset-0 bg-gradient-to-r from-gray-950 via-gray-950/85 to-gray-950/30" />
      <span className="absolute left-0 inset-y-0 w-[3px] bg-red-500 shadow-[0_0_20px_#ef4444]" />

      <div className="relative flex items-center gap-3 sm:gap-4 pl-4 pr-3 sm:pl-5 sm:pr-4 py-3.5">
        <OnAirBars />

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[10px] font-black uppercase tracking-[0.2em] text-white bg-red-600 px-2.5 py-1 rounded-full leading-none">
              On Air
            </span>
            <span className="text-[11px] font-black uppercase tracking-widest text-red-300">
              {st.episodeLabel}
            </span>
            <span className="text-[11px] text-gray-300 font-bold">
              · {st.minutesLeft}m left
            </span>
          </div>

          {row?.title_logo ? (
            <img src={row.title_logo} alt={row?.title || show.name}
              className="h-6 sm:h-8 w-auto max-w-[70%] object-contain object-left mt-1.5 drop-shadow-lg" />
          ) : (
            <p className="text-[13px] sm:text-[15px] font-black text-white truncate mt-1 uppercase italic tracking-tight">
              {row?.title || show.name}
            </p>
          )}
        </div>

        <span className="shrink-0 flex items-center gap-1 text-[11px] font-black uppercase tracking-widest text-white bg-red-600 group-hover:bg-red-500 px-4 py-2.5 rounded-xl transition-colors">
          Watch Live <ChevronRight className="w-3 h-3" />
        </span>
      </div>
    </button>
  );
}

/* The hero's metadata line: year, certification, seasons, languages.

   None of it comes from one place, and two of the four are not in the database
   at all. `movies` has no year and no certification column, and neither does
   `watch_html` — the earlier version of this read movie.year and
   movie.certification, which are always undefined, so the line silently showed
   nothing but the languages unless the title happened to carry "(2026)" in its
   text. Year, certification and the season count come from the same
   tmdb-details endpoint the detail overlay uses; the episode list on the
   watch_html row is the fallback for seasons when TMDB has no count. */
/* The commentaries on offer, as one piece of the meta line. Named rather than
   counted — "Hindi" tells someone whether to press play, "5 languages" does
   not — but only the first few, or the line runs past the edge of a phone.
   Nothing at all for a single language: that is not an offer of anything. */
function languageBit(codes) {
  if (!Array.isArray(codes) || codes.length < 2) return null;
  const names = codes.map(langName);
  return names.length <= 3 ? names.join(", ") : `${names.slice(0, 3).join(", ")} +${names.length - 3}`;
}

/* What kind of copy this is, said the way the site says it everywhere else.
   Neither `movies` nor `watch_html` has a column for it, so it is read off the
   release name and the download labels — which is where it has always lived.
   Ordered deliberately: a pre-DVD release often carries "HD" in its name too,
   so the rough sources are matched before the clean ones, and anything
   unrecognised says nothing rather than guessing. */
const HERO_SOURCES = [
  [/\bpre[\s._-]?dvd(\s*rip)?\b/i, "PRE DVD"],
  [/\bhdts\b|\bhd[\s._-]?cam\b|\bcam[\s._-]?rip\b/i, "CAM"],
  [/\bhdtc\b/i, "HDTC"],
  [/\b(true[\s._-]+)?web[\s._-]?dl\b/i, "WEB-DL HD"],
  [/\bweb[\s._-]?rip\b/i, "WEBRip HD"],
  [/\b(hq[\s._-]+)?hd[\s._-]?rip\b/i, "HDRip HD"],
  [/\bblu[\s._-]?ray\b|\bbd[\s._-]?rip\b/i, "BluRay HD"],
  [/\bhdtv\b/i, "HDTV"],
];

function sourceBit(movie) {
  const text = [
    movie.title,
    ...(Array.isArray(movie.subCategory) ? movie.subCategory : []),
    ...((movie.downloads || []).map((d) => `${d?.quality || ""} ${d?.format || ""} ${d?.title || ""}`)),
    ...((movie.download_links || []).map((b) => b?.quality || "")),
  ].filter(Boolean).join(" ");
  if (!text) return null;
  return HERO_SOURCES.find(([re]) => re.test(text))?.[1] || null;
}

function heroMeta(movie, art = {}, extra = {}) {
  /* A live match has none of the fields below — no year, no certification, no
     season count — but it does have the two things worth knowing at a glance:
     the format, and where the game stands. */
  if (movie.liveKind === LIVE_CRICKET) {
    return formatHeroMatchMeta(movie.match || {}, languageBit);
  }
  const langs = Array.isArray(movie.language) ? movie.language : (movie.language ? [movie.language] : []);
  const eps = Array.isArray(art.episodes) ? art.episodes : [];
  const seasons = Number(extra.number_of_seasons) || (eps.length ? new Set(eps.map(seasonNo)).size : 0);

  const bits = [];
  /* First, because it is the thing that decides whether someone presses play
     at all: a pre-DVD copy of a new release and a WEB-DL of the same film are
     not the same offer. */
  const source = sourceBit(movie);
  if (source) bits.push(source);
  const year = extra.year
    || extra.first_air_date?.slice(0, 4)   // TV series: TMDB returns first_air_date
    || extra.release_date?.slice(0, 4)     // Movies: TMDB returns release_date
    || String(movie.title || "").match(/\((\d{4})\)/)?.[1];
  if (year) bits.push(String(year));
  if (extra.certification) bits.push(extra.certification);
  if (seasons) bits.push(seasons > 1 ? `${seasons} Seasons` : "1 Season");
  if (langs.length) bits.push(langs.length > 1 ? `${langs.length} Languages` : langs[0]);
  return bits;
}

/* A hero is a place to be tempted, not briefed. Anything past a couple of
   sentences is unreadable over artwork anyway, so cut on a word boundary
   rather than letting CSS clip mid-word. */
function shortDescription(text, words = 28) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const parts = clean.split(" ");
  return parts.length <= words ? clean : parts.slice(0, words).join(" ") + "…";
}

/* How fast the hero's copy travels over its artwork as you scroll.

   Reads --hero-p, the 0→1 scroll progress published on the document element
   each frame. The
   text clears the frame well before the scroll completes (hence the 1.6) so it
   is gone by the time the catalogue reaches it, rather than fading out under
   the first row of posters. */
const heroCopyParallax = {
  transform: "translate3d(0, calc(var(--hero-p, 0) * -120px), 0)",
  opacity: "calc(1 - var(--hero-p, 0) * 1.6)",
  willChange: "transform, opacity",
};

/* ── Live slides in the hero ─────────────────────────────────────────────────

   The home page already knew about two kinds of live thing and showed neither
   in the hero: a cricket match (the strip below it) and a nightly telecast
   (the banner above it). Both are the most time-sensitive thing on the page
   while they are on, and both were relegated beneath the newest upload.

   They take very different shapes in the hero, because they are different
   things:

   - Cricket has no artwork. Boards publish no per-match image, so there is
     nothing to crop into a 21:9 band — which is why the sports hero fell back
     to a stock photo of the wrong match for so long. Rather than find a
     picture, the desktop slide IS the scoreboard: both crests, both scores,
     drawn by us. On a phone the card carries the two crests facing each other.

   - A telecast does have artwork — it is one of our own titles with a poster
     and a title logo — so it is shown exactly like a movie, with a live badge.
     Inventing a different treatment for it would make the same show look like
     two different products depending on the hour. */

const LIVE_CRICKET = "cricket";
const LIVE_SHOW    = "show";

function CricketSide({ crest, code, score, overs, compact }) {
  const [crestFailed, setCrestFailed] = useState(false);
  useEffect(() => { setCrestFailed(false); }, [crest]);
  return (
    <div className="flex flex-col items-center gap-2 min-w-0">
      <span className={`${compact ? "w-14 h-14" : "w-20 h-20 lg:w-24 lg:h-24"}
                        rounded-full bg-white/[0.06] ring-1 ring-white/15
                        flex items-center justify-center overflow-hidden shrink-0`}>
        {crest && !crestFailed
          ? <img src={crest} alt="" referrerPolicy="no-referrer" onError={() => setCrestFailed(true)} className="w-full h-full object-contain p-2" />
          : <span className={`${compact ? "text-base" : "text-2xl"} font-black text-white`}>{code}</span>}
      </span>
      <span className={`${compact ? "text-[11px]" : "text-sm"} font-black uppercase tracking-widest text-gray-300 max-w-[140px] truncate text-center`}>
        {code}
      </span>
      {score && (
        <span className={`${compact ? "text-lg" : "text-3xl lg:text-4xl"} font-black text-white leading-none whitespace-nowrap`}>
          {score}
          {overs && <span className={`${compact ? "text-[10px]" : "text-sm"} font-bold text-gray-400 ml-1.5`}>({overs})</span>}
        </span>
      )}
    </div>
  );
}

/* The scoreboard cover. A composition, not an image: nothing to fetch, correct
   for any pair of teams, and it updates with the score. */
function CricketCover({ match, compact = false }) {
  const home = teamCrest(match.homeCode, match.homeFlagUrl);
  const away = teamCrest(match.awayCode, match.awayFlagUrl);

  return (
    <div className="w-full h-full flex items-center justify-center gap-6 sm:gap-12 lg:gap-16 px-4">
      <CricketSide crest={home} code={match.homeCode} score={match.homeScore} overs={match.homeOvers} compact={compact} />
      <span className={`${compact ? "text-[10px]" : "text-xs"} font-black uppercase tracking-[0.3em] text-gray-500 shrink-0`}>
        v
      </span>
      <CricketSide crest={away} code={match.awayCode} score={match.awayScore} compact={compact} />
    </div>
  );
}

function LivePill({ label = "Live now" }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.2em]
                     text-white bg-red-600 px-3 py-1.5 rounded-full">
      <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse motion-reduce:animate-none" />
      {label}
    </span>
  );
}

const HERO_COUNT = 5;
const HERO_MS = 6000;

/* ── Mobile hero: a swipe deck ───────────────────────────────────────────────
   The phone hero used to be the desktop hero with a different crop — one slide
   filling the frame, advancing on a timer. Nothing about it said there were
   four more titles behind it, so most visitors saw one release and scrolled
   past. A deck says it in the layout: the next card is already on screen at
   the right edge, so the gesture is obvious before any hint appears, and the
   deck is driven by that gesture rather than by a clock that moves the page
   under someone mid-read.

   It bleeds past the page gutter deliberately — a card that stops short of the
   edge reads as a widget on the page, one that runs off it reads as something
   you can pull. */
/* The short slug inside a release slug.
 *
 * movies.slug is the whole release name — title, year, languages, every
 * quality and size — while watch_html.slug is just the title. That table
 * holds the wide cover and the title logo, so a slide whose watchUrl had
 * not been built yet looked its artwork up under the long name, found
 * nothing, and fell back to the portrait poster blurred across the band.
 *
 * The year is where one becomes the other, and every release slug has one.
 * Anything without a year is returned untouched and simply matches itself. */
const shortSlug = (slug) => {
const m = /^(.*?)-(?:19|20)\d{2}(?:-|$)/.exec(String(slug || ""));
  return m ? m[1] : null;
};

/* The artwork row for a slide, whichever name it is filed under.
 *
 * heroSlug answers with one name, and picking one was the mistake: a slide
 * whose watchUrl carries the full release name resolved to that and stopped,
 * never trying the short one the row is actually stored under. Every spelling
 * is tried here instead, and the first that exists wins — they cannot
 * disagree, since only one of them is ever a row. */
const pickArt = (art, m) => {
  /* A title from the latest releases is not ours and brings its own TMDB
     art. Looked up here, its shortened slug ("insidious") could land on an
     older upload of the same name and show that film's pictures. */
  if (m?._fresh) return {};
  if (!art || !m) return {};
  const u = m.watchUrl || "";
  const fromUrl = (u.match(/\/watch\/([^/?#]+)/) || [])[1];
  const names = [
    fromUrl && decodeURIComponent(fromUrl),
    m.watch_slug,
    shortSlug(m.slug),
    m.slug,
    shortSlug(fromUrl && decodeURIComponent(fromUrl)),
  ];
  for (const n of names) if (n && art[n]) return art[n];
  return {};
};

const heroSlug = (m) => {
const u = m?.watchUrl || "";
const hit = u.match(/\/watch\/([^/?#]+)/);
  if (hit) return decodeURIComponent(hit[1]);
  if (m?.watch_slug) return m.watch_slug;
  return shortSlug(m?.slug) || m?.slug || null;
};


/* A deck of cards, the way JioHotstar's phone app shows its hero: the card in
   front, and the next two tucked behind it — each a little smaller and
   peeking out further to the right — so the stack reads as more to come.
   A swipe left or right moves through it (the front card follows the
   finger), and it advances on its own every four seconds, wrapping at the
   end; never while a finger is down, the page is scrolling, or the deck is
   mostly off screen. */
const DECK_WIDTH = "calc(100% - 52px)";        // 16px gutter left, room for the stack on the right
const STACK = [                                 // front, then the two behind it
  { x: 0,  scale: 1,    z: 30, opacity: 1 },
  { x: 16, scale: 0.92, z: 20, opacity: 0.9 },
  { x: 30, scale: 0.84, z: 10, opacity: 0.7 },
];

function pickFirstWorking(urls, failedMap, ratioMap) {
  for (const u of urls) {
    if (!u) continue;
    if (failedMap?.[u]) continue;
    if (ratioMap && ratioMap[u] === 0) continue;
    return u;
  }
  return null;
}

const defaultHeroSlug = (m) => m?.slug || m?.id || "";

export function MobileHeroDeck({ slides, art = {}, extra = {}, heroSlug = defaultHeroSlug, onOpen, onSecondary }) {
  const deckRef = useRef(null);
  const [active, setActive] = useState(0);
  const [drag, setDrag] = useState(0);          // px the front card is being dragged
  const [failedSrcs, setFailedSrcs] = useState({});
  const [imgAspect, setImgAspect] = useState({});
  const markFailed = (u) => { if (u) setFailedSrcs((p) => (p[u] ? p : { ...p, [u]: true })); };
  const recordAspect = (u, im) => {
    if (!u || !im?.naturalWidth || !im?.naturalHeight) return;
    const ratio = im.naturalWidth / im.naturalHeight;
    setImgAspect((p) => (p[u] ? p : { ...p, [u]: ratio }));
  };
  const heldRef = useRef(false);
  const releaseRef = useRef(0);
  const touch = useRef(null);
  const n = slides.length;

  useEffect(() => { if (active >= n) setActive(0); }, [n, active]);
  const go = (step) => setActive((a) => (n ? (a + step + n) % n : 0));

  /* Where each card sits: d = how far behind the front it is (0 = front),
     and -1 = the one that just left, slid out to the left. */
  const place = (d) => {
    if (d === -1) return { transform: "translateX(-115%) scale(0.95)", zIndex: 40, opacity: 0, transformOrigin: "right center",
      transition: "transform 450ms cubic-bezier(.2,.8,.2,1), opacity 450ms" };
    const p = STACK[d];
    if (!p) return { transform: `translateX(${STACK[2].x}px) scale(0.8)`, zIndex: 0, opacity: 0, transformOrigin: "right center", pointerEvents: "none" };
    const dx = d === 0 ? drag : 0;
    return {
      transform: `translateX(${p.x + dx}px) scale(${p.scale})`,
      zIndex: p.z, opacity: p.opacity, transformOrigin: "right center",
      transition: drag && d === 0 ? "none" : "transform 450ms cubic-bezier(.2,.8,.2,1), opacity 450ms",
    };
  };

  /* A horizontal swipe moves the deck; a vertical one is left to the page. */
  const onTouchStart = (e) => {
    const t = e.touches[0];
    touch.current = { x: t.clientX, y: t.clientY, axis: null };
    heldRef.current = true; clearTimeout(releaseRef.current);
  };
  const onTouchMove = (e) => {
    const s = touch.current; if (!s) return;
    const t = e.touches[0], dx = t.clientX - s.x, dy = t.clientY - s.y;
    if (!s.axis && Math.abs(dx) + Math.abs(dy) > 8) s.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
    if (s.axis === "x") setDrag(dx);
  };
  const onTouchEnd = () => {
    const s = touch.current; touch.current = null;
    if (s?.axis === "x") {
      if (drag < -50) go(1); else if (drag > 50) go(-1);
    }
    setDrag(0);
    clearTimeout(releaseRef.current);
    releaseRef.current = setTimeout(() => { heldRef.current = false; }, 2500);
  };

  useEffect(() => {
    if (n < 2) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const el = deckRef.current;
    if (!el) return;
    let pageScrolling = false, pageTimer = 0, visible = true;
    const onPageScroll = () => {
      pageScrolling = true;
      clearTimeout(pageTimer);
      pageTimer = setTimeout(() => { pageScrolling = false; }, 1500);
    };
    window.addEventListener("scroll", onPageScroll, { passive: true });
    const io = typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver(([e]) => { visible = e.intersectionRatio >= 0.6; }, { threshold: [0, 0.6, 1] })
      : null;
    io?.observe(el);
    const tick = setInterval(() => {
      if (heldRef.current || document.hidden || pageScrolling || !visible) return;
      go(1);
    }, 4000);
    return () => {
      clearInterval(tick); clearTimeout(pageTimer); clearTimeout(releaseRef.current);
      window.removeEventListener("scroll", onPageScroll); io?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n]);

  return (
    <div className="sm:hidden">
      <div ref={deckRef} className="relative mx-4 select-none" style={{ width: DECK_WIDTH, touchAction: "pan-y" }}
        aria-roledescription="carousel" aria-label="Newest releases"
        onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd} onTouchCancel={onTouchEnd}>
        {/* Holds the deck's height: the cards inside are stacked absolutely. */}
        <div className="aspect-[3/4]" aria-hidden="true" />
        {slides.map((movie, i) => {
          const d = n < 2 ? 0 : (() => { const k = (i - active + n) % n; return k === n - 1 ? -1 : k; })();
          const a = pickArt(art, movie);
          const isCricketSlide = movie.liveKind === LIVE_CRICKET;
          const isLiveSlide    = !!movie.liveKind;
          // A telecast carries its own artwork on the slide, since watch_html
          // is read once for it rather than through the shared art map.
          const src = pickFirstWorking(
            [movie.poster, a.poster, movie.poster_url, a.cover_poster, movie.cover_poster],
            failedSrcs
          );
          // As on desktop: the cover stands in for a match with no picture.
          const useCover = isCricketSlide && !src;
          const rawLogo = movie.title_logo || a.title_logo || null;
          const logo = rawLogo && !failedSrcs[rawLogo] ? rawLogo : null;
          // Same strip the desktop band shows, from the same helper.
          const meta = heroMeta(movie, a, extra[heroSlug(movie)] || {});

          return (
            <article key={movie.id || movie.slug}
              aria-hidden={d !== 0 || undefined} inert={d !== 0 ? "" : undefined}
              className={`absolute top-0 left-0 w-full rounded-2xl overflow-hidden ring-1 ring-white/10
                         shadow-[0_18px_40px_rgba(0,0,0,0.55)] will-change-transform
                         ${isCricketSlide ? "bg-[#050814]" : "bg-gray-900"}`}
              style={place(d)}>
              <button type="button" onClick={() => onOpen(movie)}
                aria-label={`${movie.title} — open details`}
                className="block w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-white">
                <span className="block aspect-[3/4] relative">
                  {useCover ? (
                    /* Both sides facing each other, with the live score — for
                       a match the feeds gave us no picture for. */
                    <span className="absolute inset-0 flex items-center justify-center
                                     bg-[radial-gradient(ellipse_80%_60%_at_50%_35%,rgba(37,99,235,0.22),transparent_70%)]">
                      <CricketCover match={movie.match} compact />
                    </span>
                  ) : src && isCricketSlide ? (
                    src.includes("hotstar.com") ? (
                      /* Hotstar mobile (-b) artwork: flush at the top edge and faded cleanly into black like JioHotstar. */
                      <img src={src} alt="" aria-hidden="true"
                        fetchPriority={i === 0 ? "high" : "auto"}
                        loading={i === 0 ? "eager" : "lazy"} decoding="async"
                        referrerPolicy="no-referrer"
                        onError={() => markFailed(src)}
                        className="absolute inset-x-0 top-0 w-full h-[74%] object-cover object-top"
                        style={{
                          WebkitMaskImage: "linear-gradient(to bottom, #000 60%, transparent 100%)",
                          maskImage: "linear-gradient(to bottom, #000 60%, transparent 100%)",
                        }} />
                    ) : imgAspect[src] > 1.1 ? (
                      /* True landscape match poster: shown whole across the card on a blurred wash. */
                      <>
                        <img src={src} alt="" aria-hidden="true" loading="lazy" decoding="async"
                          referrerPolicy="no-referrer" onError={() => markFailed(src)}
                          className="absolute inset-0 w-full h-full object-cover blur-2xl scale-125 opacity-60 saturate-150" />
                        <img src={src} alt="" aria-hidden="true"
                          fetchPriority={i === 0 ? "high" : "auto"}
                          loading={i === 0 ? "eager" : "lazy"} decoding="async"
                          referrerPolicy="no-referrer" onError={() => markFailed(src)}
                          onLoad={(e) => recordAspect(src, e.currentTarget)}
                          className="absolute inset-x-0 top-12 w-full h-auto object-contain shadow-2xl shadow-black/60" />
                      </>
                    ) : (
                      /* Portrait mobile poster (e.g. AllrounderLive 4:5 Sporty / fc-app posters): fill edge-to-edge cleanly. */
                      <img src={src} alt="" aria-hidden="true"
                        fetchPriority={i === 0 ? "high" : "auto"}
                        loading={i === 0 ? "eager" : "lazy"} decoding="async"
                        referrerPolicy="no-referrer" onError={() => markFailed(src)}
                        onLoad={(e) => recordAspect(src, e.currentTarget)}
                        className="absolute inset-0 w-full h-full object-cover object-top" />
                    )
                  ) : src ? (
                    <img src={src} alt="" aria-hidden="true"
                      fetchPriority={i === 0 ? "high" : "auto"}
                      loading={i === 0 ? "eager" : "lazy"} decoding="async"
                      referrerPolicy="no-referrer" onError={() => markFailed(src)}
                      className="absolute inset-0 w-full h-full object-cover object-top" />
                  ) : null}

                  {isLiveSlide && (
                    <span className="absolute top-4 left-4 z-10">
                      {movie.status === "finished" ? (
                        <span className="inline-flex items-center text-[10px] font-black uppercase tracking-[0.2em] text-black bg-white px-3 py-1.5 rounded-full">
                          Result
                        </span>
                      ) : movie.status === "upcoming" ? (
                        <span className="inline-flex items-center text-[10px] font-black uppercase tracking-[0.2em] text-white bg-[#2563ff] px-3 py-1.5 rounded-full">
                          Upcoming
                        </span>
                      ) : (
                        <LivePill />
                      )}
                    </span>
                  )}
                  {/* Deep enough to carry a title logo and a metadata line, and
                      kept clear of the artwork's top two thirds. */}
                  <span className={`absolute inset-x-0 bottom-0 ${isCricketSlide ? "h-[58%] bg-gradient-to-t from-black via-black/80 to-transparent" : "h-1/2 bg-gradient-to-t from-black via-black/70 to-transparent"}`} />

                  <span className="absolute inset-x-0 bottom-0 px-5 pb-5 pr-24 flex flex-col items-start gap-2">
                    {logo
                      ? <img src={logo} alt={movie.title} referrerPolicy="no-referrer" onError={() => markFailed(logo)} className="h-14 w-auto max-w-[85%] object-contain object-left drop-shadow-2xl" />
                      : <span className="block text-3xl font-black text-white uppercase italic tracking-tighter leading-[0.95] line-clamp-2">
                          {String(movie.title).split("(")[0].trim()}
                        </span>}
                    {meta.length > 0 && (
                      <span className="flex flex-wrap items-center gap-x-2 text-[12px] font-bold text-gray-300">
                        {meta.map((bit, k) => (
                          <React.Fragment key={bit}>
                            {k > 0 && <span className="text-gray-500" aria-hidden="true">•</span>}
                            <span>{bit}</span>
                          </React.Fragment>
                        ))}
                      </span>
                    )}
                  </span>
                </span>
              </button>

              {/* Stacked at the trailing edge, clear of the title. Download sits
                  where a watchlist "+" would on other apps — on this site the
                  second thing anyone wants beside Play is the file. */}
              <div className="absolute right-5 bottom-5 flex flex-col items-center gap-3">
                {!isCricketSlide && (
                <Link to={`/search-torrent?q=${encodeURIComponent(movie.title || "")}`}
                  aria-label={`Download links for ${movie.title}`}
                  className="w-12 h-12 rounded-full bg-white/20 backdrop-blur-md border border-white/25 text-white
                             flex items-center justify-center active:scale-95 transition-transform">
                  <Download className="w-5 h-5" aria-hidden="true" />
                </Link>
                )}
                {isCricketSlide && onSecondary && movie.secondaryAction && (
                  <button
                    type="button"
                    onClick={() => onSecondary(movie)}
                    aria-label={movie.secondaryAction.label}
                    title={movie.secondaryAction.label}
                    className="w-12 h-12 rounded-full bg-white/20 backdrop-blur-md border border-white/25 text-white
                               flex items-center justify-center active:scale-95 transition-transform"
                  >
                    {movie.secondaryAction.icon}
                  </button>
                )}
                <button type="button" onClick={() => onOpen(movie)}
                  aria-label={`Play ${movie.title}`}
                  className="w-14 h-14 rounded-full bg-white text-black shadow-xl
                             flex items-center justify-center active:scale-95 transition-transform">
                  <Play className="w-6 h-6 fill-current ml-0.5" aria-hidden="true" />
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {n > 1 && (
        <div className="flex justify-center gap-1.5 mt-3" aria-hidden="true">
          {slides.map((m, k) => (
            <span key={m.id || m.slug}
              className={`h-1 rounded-full transition-all duration-300 ${
                k === active ? "w-5 bg-white" : "w-1.5 bg-white/30"}`} />
          ))}
        </div>
      )}
    </div>
  );
}

function HeroSpotlight({ movies = [], onOpen }) {
  const [art, setArt] = useState({});      // slug → { cover_poster, poster, title_logo }
  const { backendUrl } = useContext(AppContext);
  const [extra, setExtra] = useState({});  // slug → tmdb-details (year, cert, seasons)
  const [ratio, setRatio] = useState({});  // src → width/height
  const [failedSrcs, setFailedSrcs] = useState({});
  const markFailed = useCallback((u) => {
    if (!u) return;
    setFailedSrcs((p) => (p[u] ? p : { ...p, [u]: true }));
    setRatio((r) => (r[u] === 0 ? r : { ...r, [u]: 0 }));
  }, []);
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);

  /* Pausing on hover belongs to the copy and the indicators, not to the whole
     hero. It used to sit on the <section>, which was fine while the hero was a
     small inset card — but the hero is now full-bleed, ~74dvh and pinned, so
     the pointer is inside it almost all the time. The carousel was therefore
     paused permanently: it never advanced, and the indicator never filled. */
  const pauseOnHover = {
    onMouseEnter: () => setPaused(true),
    onMouseLeave: () => setPaused(false),
  };
  const shellRef = useRef(null);

  /* Live cricket, and whichever telecast is on air. Both already had a feed on
     this page; the hero simply never asked for them. */
  const { matches: liveMatches } = useLiveSports();
  const clock = useLiveClock();
  const [showRow, setShowRow] = useState(null);

  const onAirShow = useMemo(() => {
    for (const show of Object.values(LIVE_SHOWS)) {
      if (liveStatus(show, clock).live) return show;
    }
    return null;
  }, [clock]);

  /* The telecast's own artwork, so the hero cannot show something different
     from the rest of the site for the same title. */
  useEffect(() => {
    const slug = onAirShow?.slug;
    if (!slug) { setShowRow(null); return; }
    let alive = true;
    (async () => {
      const { data } = await supabase.from("watch_html")
        .select("slug,title,poster,cover_poster,title_logo,episodes,content_type")
        .eq("slug", slug).limit(1);
      if (alive) setShowRow(data?.[0] || null);
    })();
    return () => { alive = false; };
  }, [onAirShow?.slug]);

  /* Live first, then the newest uploads. A match in progress outranks anything
     published today, and stops being a slide the moment it is over. */
  const slides = useMemo(() => {
    const live = [];

    if (onAirShow) {
      live.push({
        liveKind: LIVE_SHOW,
        id: `live-show-${onAirShow.slug}`,
        slug: onAirShow.slug,
        show: onAirShow,
        // Shaped like a movie, because for display purposes it is one.
        title: showRow?.title || onAirShow.name,
        poster: showRow?.poster || null,
        cover_poster: showRow?.cover_poster || null,
        title_logo: showRow?.title_logo || null,
        language: [onAirShow.language],
        watchUrl: `/watch/${onAirShow.slug}`,
      });
    }

    for (const m of liveMatches.slice(0, 2)) {
      live.push({
        liveKind: LIVE_CRICKET,
        id: `live-match-${m.id}`,
        match: m,
        /* "AFG vs India 2026" — the way a live fixture is named, rather than
           a pair of codes. Built from the feed's own team names and date. */
        title: (m.awayName || (m.awayCode && m.awayCode !== "—"))
          ? [`${m.homeCode} vs ${m.awayName || m.awayCode}`, m.year].filter(Boolean).join(" ")
          : [m.playTitle || m.homeName || m.homeCode, m.year].filter(Boolean).join(" "),
        language: [],
        // The fixture's poster from Hotstar, FanCode or SonyLiv, when there is one.
        poster: m.poster || null,
        cover_poster: m.cover_poster || m.poster || null,
        ...(m.title_logo ? { title_logo: m.title_logo } : {}),
      });
    }

    return [...live, ...movies].slice(0, HERO_COUNT + live.length);
  }, [liveMatches, onAirShow, showRow, movies]);

  /* One query for all five, not one per slide.

     The two tables do not share a slug: movies.slug is the long release slug
     ("magudam-2026-telugu-true-web-dl-4k-1080p-…") while watch_html.slug is
     the short one ("magudam"). Matching on movies.slug found nothing, so every
     slide fell back to the portrait poster and no title logo ever appeared.
     watchUrl carries the watch_html slug, so read it from there. */


  /* Year and certification for the five slides. Five small calls against an
     endpoint the detail view already hits for the same titles, fired once the
     artwork rows have landed because that is where the tmdb ids live. Best
     effort throughout: a slide with no id, or a call that fails, simply keeps
     the shorter metadata line rather than blocking the hero. */
  useEffect(() => {
    if (!backendUrl || !slides.length) return;
    let alive = true;
    (async () => {
      const rows = await Promise.all(slides.map(async (m) => {
        // extra stays keyed by heroSlug, as every reader of it expects; the
        // id itself comes from whichever row actually holds this title.
        const key = heroSlug(m);
        const id = pickArt(art, m).tmdb_id;
        if (!key || !id || extra[key]) return null;
        try {
          const r = await fetch(`${backendUrl}/api/tmdb-details?tmdbId=${encodeURIComponent(id)}`);
          if (!r.ok) return null;
          const j = await r.json();
          return [key, j?.data || j || {}];
        } catch { return null; }
      }));
      const found = rows.filter(Boolean);
      if (alive && found.length) setExtra((p) => ({ ...p, ...Object.fromEntries(found) }));
    })();
    return () => { alive = false; };
    // `extra` is read to skip slides already resolved, not to re-run on itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slides, art, backendUrl]);

  useEffect(() => {
    /* Both spellings: heroSlug prefers the short one, but a slide that does
       carry a watchUrl already resolves under it, and asking for the raw slug
       too costs nothing and covers rows stored under the long name. */
    const slugs = [...new Set(
      slides.flatMap((m) => [heroSlug(m), m?.slug, shortSlug(m?.slug), shortSlug(heroSlug(m))])
            .filter(Boolean)
    )];
    if (!slugs.length) return;
    let alive = true;
    (async () => {
      const { data } = await supabase.from("watch_html")
        .select("slug,cover_poster,poster,title_logo,episodes,content_type,tmdb_id,genres").in("slug", slugs);
      if (alive && data) setArt(Object.fromEntries(data.map((r) => [r.slug, r])));
    })();
    return () => { alive = false; };
  }, [slides]);

  /* Auto-advance and the progress bar, off one clock.

     They used to be two: a setInterval that moved the slide, and a CSS
     animation that filled the bar. The interval was keyed on [slides.length,
     paused] — not on the slide — so it was never restarted when the slide
     changed, while the bar restarted every time. Click a dot to jump, or let
     a cycle complete, and the two were out of phase from then on: the bar
     would reach the end and sit there, apparently stuck, waiting on an
     interval that fired at some unrelated moment.

     One rAF loop now measures the elapsed time, paints the bar, and advances
     the slide at the moment the bar completes, so the bar cannot disagree with
     the carousel. Elapsed time lives in a ref and the width is written
     straight to the node: a state update per frame would re-render five slides
     of artwork sixty times a second to move a 3px bar. */
  const fillRefs = useRef([]);
  const elapsedRef = useRef(0);
  const reducedMotion = () => !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  // A new slide starts its bar from empty.
  useEffect(() => { elapsedRef.current = 0; }, [i]);

  useEffect(() => {
    const paint = (n, p) => {
      const el = fillRefs.current[n];
      if (el) el.style.transform = `scaleX(${p})`;
    };
    // Every bar but the current one is empty.
    fillRefs.current.forEach((el, n) => { if (n !== i) paint(n, 0); });

    if (slides.length < 2) return;
    // Reduced motion: no crawl, no auto-advance — just mark where you are.
    if (reducedMotion()) { paint(i, 1); return; }
    if (paused) return;

    let raf = 0;
    let last = performance.now();
    const step = (now) => {
      elapsedRef.current += now - last;
      last = now;
      const p = Math.min(1, elapsedRef.current / HERO_MS);
      paint(i, p);
      if (p >= 1) { setI((n) => (n + 1) % slides.length); return; }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [i, slides.length, paused]);

  useEffect(() => { setI(0); }, [slides.length]);

  /* Not every title has landscape art. Forcing a 2:3 poster into a 21:9 hero
     crops it to an unrecognisable detail — a face, a shoulder — which is what
     was happening to anything without a cover_poster. Measure the image and
     lay the slide out to suit it: wide art fills the frame, a portrait poster
     is shown at its own shape as a card against a blurred wash of itself. */
  useEffect(() => {
    slides.forEach((m) => {
      const a = pickArt(art, m);
      const src = pickFirstWorking(
        [a.cover_poster, m.cover_poster, a.poster, m.poster, m.poster_url],
        failedSrcs,
        ratio
      );
      if (!src || ratio[src] != null) return;
      const img = new Image();
      img.referrerPolicy = "no-referrer";
      img.onload = () => setRatio((r) => (r[src] != null ? r
        : { ...r, [src]: img.naturalHeight ? img.naturalWidth / img.naturalHeight : 0 }));
      img.onerror = () => markFailed(src);
      img.src = src;
    });
  }, [slides, art, ratio, failedSrcs, markFailed]);

  /* Scroll-linked parallax, the way the big streaming apps do it.

     The scroll position is published once, as a 0→1 custom property on the
     shell, and the layers inside read it at their own rate: the artwork holds
     still while the title logo, the metadata and the buttons rise up across it
     and fade out, so the copy travels over the poster instead of the whole
     hero sliding away as one slab. One listener, one write per frame, and the
     rates live in the markup next to the thing they move.

     Driven by transform and opacity only — animating those stays off the
     layout path, so the grid below never reflows while you scroll.

     Desktop only: on a phone the hero is most of the screen and moving it
     while you scroll past it just makes the top of the page look broken. */
  const frameRef = useRef(0);
  useEffect(() => {
    const el = shellRef.current;
    if (!el) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

    /* Published on the document element, not on the hero, because the
       catalogue band below is the hero's sibling and CSS variables inherit
       down rather than across. The band needs this value to fade its own
       leading edge in as the hero starts to move. */
    const root = document.documentElement;
    const apply = () => {
      frameRef.current = 0;
      if (window.innerWidth < 640) {
        el.style.cssText = "";
        root.style.removeProperty("--hero-p");
        return;
      }
      const h = el.offsetHeight || 1;
      const p = Math.min(1, Math.max(0, window.scrollY / (h * 0.85)));
      root.style.setProperty("--hero-p", String(p));
      /* The artwork holds at full strength while the copy travels over it, then
         fades the last of the way out so there is no hard cut when it is taken
         out of rendering below. No blur: it lives on the same element as the
         copy, so blurring the poster would smear the title logo along with it. */
      el.style.opacity = String(Math.min(1, (1 - p) / 0.3));
      // Once it is gone it should stop catching clicks meant for the grid, and
      // stop being painted at all — it is pinned, so it never leaves the DOM.
      el.style.pointerEvents = p > 0.95 ? "none" : "";
      el.style.visibility = p > 0.99 ? "hidden" : "";
    };
    /* Phones have no parallax: once cleared, a scroll there does nothing
       at all rather than clearing the same styles again every frame. */
    let phoneCleared = false;
    const onScroll = () => {
      if (window.innerWidth < 640) { if (phoneCleared) return; phoneCleared = true; }
      else phoneCleared = false;
      if (frameRef.current) return;
      frameRef.current = requestAnimationFrame(apply);
    };
    apply();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
      root.style.removeProperty("--hero-p");
    };
  }, [slides.length]);

  if (!slides.length) return null;

  return (
    /* Sticky on desktop, and edge to edge. The hero used to be a rounded,
       bordered panel inside the page's gutter — a card about a film rather
       than the film itself. Full-bleed it reads as the backdrop of the page,
       and pinning it means the catalogue below travels up over it instead of
       pushing it off: the hero recedes, dims and scales back while the rows
       slide across it. The phone deck stays in normal flow, where a pinned
       hero would eat most of the screen. */
    <section
      className="relative w-full sm:sticky sm:top-0 sm:z-0
                 sm:-ml-[72px] sm:w-[calc(100%+72px)]"
      /* Focus still pauses everywhere — it only ever lands on the buttons or
         the indicators. Hover does not: see pauseOnHover below. */
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
    >
      {/* Phone and desktop are two different objects here, not one layout with
          two crops: a swipe deck of cards versus a single wide crossfading
          band. Trying to serve both from one tree is what left the phone hero
          with no sign that four more titles sat behind it. */}
      <MobileHeroDeck slides={slides} art={art} extra={extra} heroSlug={heroSlug} onOpen={onOpen} />

      <div ref={shellRef} data-hero="1"
        className="hidden sm:block relative h-[74dvh] min-h-[460px] max-h-[780px] will-change-transform origin-top
                   overflow-hidden"
        aria-roledescription="carousel" aria-label="Newest releases">
        {slides.map((movie, n) => {
          const a = pickArt(art, movie);
          /* cover_poster first: this is the wide band, and a 2:3 portrait
             stretched across it crops to an unrecognisable detail. The deck
             on phones leads with the portrait poster instead. */
          /* The slide's own cover before any poster: a title from the latest
             releases has no upload row, only the TMDB backdrop it brought. */
          const desktopSrc = pickFirstWorking(
            [a.cover_poster, movie.cover_poster, a.poster, movie.poster, movie.poster_url],
            failedSrcs,
            ratio
          );
          /* The row's logo first, then whatever the slide brought — a
             telecast and the live channel each carry their own, having been
             read from watch_html directly rather than through this map. The
             phone deck already looked in both places; this one did not, so a
             slide with a logo of its own showed plain text on desktop. */
          const rawLogo = a.title_logo || movie.title_logo || null;
          const logo = rawLogo && !failedSrcs[rawLogo] ? rawLogo : null;
          const isLiveSlide    = !!movie.liveKind;
          const isCricketSlide = movie.liveKind === LIVE_CRICKET;
          /* The scoreboard cover exists because a board publishes no image for
             a match. The fixture feeds do — so where there is one, it is the
             backdrop, and the cover is what stands in when there is not.
             Gating on "is a match" rather than "has no picture" is why a
             fixture with perfectly good artwork drew two faded circles on an
             empty page. */
          const useCover = isCricketSlide && !desktopSrc;
          const x = extra[heroSlug(movie)] || {};
          const meta = heroMeta(movie, a, x);
          // Our own copy first, TMDB's only when we have none of our own.
          const blurb = isCricketSlide
            ? [movie.match.status, movie.match.venue].filter(Boolean).join(" · ")
            : shortDescription(movie.description || x.description);
          // watch_html's genres are the curated ones; TMDB's are the fallback.
          const genres = isCricketSlide
            ? [movie.match.series].filter(Boolean)
            : (a.genres || movie.categories || x.genres || []).filter(Boolean);
          const active = n === i;
          /* Not every title has landscape art. Where it doesn't, the desktop
             slide shows the poster at its own shape as a card rather than
             cropping it to an unrecognisable detail. Only true widescreen
             (16:9 and wider) fills the band: a 4:3 match poster stretched
             across 21:9 loses its top and bottom — the names and the faces —
             so it too is shown whole, as a landscape card. */
          const r = desktopSrc ? ratio[desktopSrc] : null;
          const deskWide = r != null && r >= 1.6;
          const deskLandscape = r != null && r >= 1;

          const rise = active ? "translate-y-0 opacity-100" : "translate-y-4 opacity-0";

          const copy = (
            <div className={`flex flex-col items-center sm:items-start text-center sm:text-left gap-3 sm:gap-4 min-w-0
                             transition-all duration-700 ease-out motion-reduce:transition-none ${rise}`}>
              {isLiveSlide ? (
                <LivePill />
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.2em]
                                 text-amber-300 bg-amber-400/10 border border-amber-400/25 px-3 py-1.5 rounded-full">
                  <Flame className="w-3 h-3" aria-hidden="true" /> Newest release
                </span>
              )}

              {logo
                ? <img src={logo} alt={movie.title} referrerPolicy="no-referrer" onError={() => markFailed(logo)}
                    className="h-10 sm:h-16 lg:h-20 2xl:h-24 w-auto max-w-full object-contain drop-shadow-2xl" />
                : <h1 className="text-xl sm:text-3xl lg:text-5xl 2xl:text-6xl font-black text-white uppercase italic tracking-tighter max-w-4xl leading-[1.05]">
                    {String(movie.title).split("(")[0].trim()}
                  </h1>}

              {/* Year · certification · seasons · languages. One dot-separated
                  line rather than the old mix of a star, an uppercase label and
                  a row of language pills — three visual treatments for what is
                  really one strip of facts. Anything the title does not have
                  simply drops out, dots and all. */}
              <div className="flex flex-wrap justify-center sm:justify-start items-center gap-x-2.5 gap-y-1 text-[13px] font-bold text-gray-200">
                {movie.imdb && (
                  <span className="inline-flex items-center gap-1 text-amber-300">
                    <Star className="w-3.5 h-3.5 fill-current" aria-hidden="true" /> {movie.imdb}
                  </span>
                )}
                {meta.map((bit, k) => (
                  <React.Fragment key={bit}>
                    {(k > 0 || movie.imdb) && <span className="text-gray-500" aria-hidden="true">•</span>}
                    <span>{bit}</span>
                  </React.Fragment>
                ))}
              </div>

              {blurb && (
                <p className="text-[13px] sm:text-sm text-gray-300 leading-relaxed max-w-xl line-clamp-3 drop-shadow">
                  {blurb}
                </p>
              )}

              {genres.length > 0 && (
                <div className="flex flex-wrap justify-center sm:justify-start items-center gap-2 text-[10px] font-black uppercase tracking-[0.18em]">
                  {genres.slice(0, 4).map((g) => (
                    <span key={g} className="px-2.5 py-1 rounded-md bg-white/10 text-gray-200 border border-white/10">{g}</span>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-2.5">
                {(movie.playSrc || (isCricketSlide && movie.match?.playSrc)) ? (
                  /* This one is watchable, not just readable: the feeds gave
                     us a stream for it, so the button plays it here rather
                     than sending anyone to a scorecard of a match they could
                     be watching. */
                  <button type="button" tabIndex={active ? 0 : -1}
                    onClick={() => onOpen(movie)}
                    className="inline-flex items-center gap-2 bg-white text-black px-6 sm:px-7 py-3 sm:py-3.5 rounded-xl font-black text-sm
                               hover:bg-gray-200 active:scale-[0.97] transition-all duration-200
                               focus:outline-none focus-visible:ring-2 focus-visible:ring-white">
                    <Play className="w-4 h-4 fill-current" aria-hidden="true" /> Watch live
                  </button>
                ) : isCricketSlide ? (
                  /* No direct match stream attached — send to live sports fixtures rather than Match Centre. */
                  <Link to="/sports" tabIndex={active ? 0 : -1}
                    className="inline-flex items-center gap-2 bg-white text-black px-6 sm:px-7 py-3 sm:py-3.5 rounded-xl font-black text-sm
                               hover:bg-gray-200 active:scale-[0.97] transition-all duration-200
                               focus:outline-none focus-visible:ring-2 focus-visible:ring-white">
                    <Play className="w-4 h-4 fill-current" aria-hidden="true" /> Watch live
                  </Link>
                ) : (
                <>
                <button type="button" onClick={() => onOpen(movie)} tabIndex={active ? 0 : -1}
                  className="inline-flex items-center gap-2 bg-white text-black px-6 sm:px-7 py-3 sm:py-3.5 rounded-xl font-black text-sm
                             hover:bg-gray-200 active:scale-[0.97] transition-all duration-200
                             focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-gray-950">
                  <Play className="w-4 h-4 fill-current" aria-hidden="true" /> Watch now
                </button>
                <Link to={`/search-torrent?q=${encodeURIComponent(movie.title || "")}`}
                  tabIndex={active ? 0 : -1}
                  aria-label={`Download links for ${movie.title}`}
                  title="Download links"
                  className="inline-flex items-center justify-center w-12 h-12 sm:w-[52px] sm:h-[52px] rounded-xl
                             bg-white/10 backdrop-blur-md text-white border border-white/20
                             hover:bg-white/20 active:scale-[0.97] transition-all duration-200
                             focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-gray-950">
                  <Download className="w-5 h-5" aria-hidden="true" />
                </Link>
                </>
                )}
              </div>
            </div>
          );

          const scrims = (
            <>
              <div className="absolute inset-0 bg-gradient-to-t from-gray-950 via-gray-950/40 to-transparent" />
              <div className="absolute inset-0 bg-gradient-to-r from-gray-950/80 via-gray-950/15 to-transparent" />
            </>
          );

          return (
            <div key={movie.id || movie.slug}
              className={`absolute inset-0 transition-opacity duration-700 ease-out motion-reduce:transition-none
                          ${active ? "opacity-100" : "opacity-0 pointer-events-none"}`}
              aria-hidden={!active}
              role="group"
              aria-roledescription="slide"
              aria-label={`${n + 1} of ${slides.length}`}
            >
              {/* ── Desktop: the wide cover art, or the poster as a card when
                     there is no wide art for this title ── */}
              <div className="absolute inset-0 hidden sm:block">
                {useCover ? (
                  /* Our own cover, for a match with no artwork of its own. */
                  <>
                    <div className="absolute inset-0 bg-[radial-gradient(ellipse_70%_60%_at_70%_40%,rgba(37,99,235,0.18),transparent_70%)]" />
                    <div className="absolute inset-y-0 right-0 w-[52%] flex items-center justify-center pb-10">
                      <CricketCover match={movie.match} />
                    </div>
                    <div className="absolute inset-0 bg-gradient-to-r from-gray-950 via-gray-950/70 to-transparent" />
                    <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-gray-950 to-transparent" />
                  </>
                ) : null}
                {!useCover && desktopSrc && (
                  <img src={desktopSrc} alt="" aria-hidden="true"
                    fetchPriority={n === 0 ? "high" : "auto"} decoding="async"
                    loading={n === 0 ? "eager" : "lazy"} referrerPolicy="no-referrer"
                    onError={() => markFailed(desktopSrc)}
                    className={`absolute inset-0 w-full h-full object-cover ${isCricketSlide && deskWide ? "object-top" : "object-center"}
                                ${deskWide ? "" : "blur-3xl scale-125 opacity-70 saturate-150"}`} />
                )}
                {useCover ? null : deskWide ? scrims : (
                  <>
                    <div className="absolute inset-0 bg-gradient-to-r from-gray-950/60 via-gray-950/30 to-gray-950/60" />
                    {/* Bottom scrim for the blurred-wash layout too. The wide
                        art already fades to gray-950 at its foot; without the
                        same here, the full-bleed hero met the catalogue on a
                        hard edge. */}
                    <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-gray-950 to-transparent" />
                  </>
                )}

                {(deskWide || useCover) ? (
                  <div className="absolute inset-x-0 bottom-0 p-8 lg:p-10 2xl:p-14 pb-16 sm:ml-[72px]"
                    style={heroCopyParallax} {...pauseOnHover}>{copy}</div>
                ) : (
                  <div className="absolute inset-0 flex flex-row items-center justify-start
                                  gap-8 lg:gap-12 px-8 lg:px-10 2xl:px-14 pb-12 sm:ml-[72px]"
                    style={heroCopyParallax} {...pauseOnHover}>
                    {desktopSrc && (
                      <img src={desktopSrc} alt=""
                        referrerPolicy="no-referrer" onError={() => markFailed(desktopSrc)}
                        style={deskLandscape ? { aspectRatio: String(r) } : undefined}
                        className={`${deskLandscape
                                      ? "w-[min(46%,620px)] max-h-[70%] h-auto object-contain"
                                      : "h-[70%] max-h-[400px] w-auto aspect-[2/3] object-cover"} shrink-0
                                    rounded-2xl ring-1 ring-white/15 shadow-2xl shadow-black/70
                                    transition-all duration-700 ease-out motion-reduce:transition-none ${rise}`} />
                    )}
                    {copy}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {/* Progress bars double as the control: which of five you are on, how
            far through, and a way to jump. Each is 44px of tap target with a
            slim visible bar inside it. */}
        {slides.length > 1 && (
          <div className="absolute bottom-0 inset-x-0 flex items-center justify-end gap-2 px-5 sm:px-8 lg:px-10 2xl:px-14 pb-6" {...pauseOnHover}>
            {slides.map((m, n) => (
              <button key={m.id || m.slug} type="button"
                onClick={() => setI(n)}
                aria-label={`Show ${m.title}`}
                aria-current={n === i}
                className="group/dot w-10 sm:w-12 shrink-0 h-11 flex items-center cursor-pointer
                           focus:outline-none focus-visible:ring-2 focus-visible:ring-white rounded">
                <span className="block w-full h-[3px] rounded-full bg-white/25 overflow-hidden">
                  <span ref={(el) => { fillRefs.current[n] = el; }}
                    className="block h-full w-full rounded-full bg-white origin-left"
                    style={{ transform: "scaleX(0)" }} />
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

/* ── Skeletons ───────────────────────────────────────────────────────────────
   The grid and the stories rail used to render nothing at all until their
   data landed, so the page arrived as an empty dark screen and then jumped a
   full viewport when the posters appeared. These hold the exact shape of what
   is coming, which both explains the wait and keeps the layout still. */
function PosterSkeleton() {
  return (
    <div className="rounded-2xl overflow-hidden border border-white/5 bg-white/[0.02]">
      <div className="aspect-[2/3] w-full shimmer" />
      <div className="p-3 flex justify-center">
        <div className="h-3 w-2/3 rounded-full shimmer" />
      </div>
    </div>
  );
}

function StorySkeleton() {
  return (
    <div className="flex-shrink-0 flex flex-col items-center gap-2">
      <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full shimmer" />
      <div className="h-2.5 w-12 rounded-full shimmer" />
    </div>
  );
}

/* Reading localStorage can throw outright in a private window or with site
   data blocked, and it was being parsed once per card inside the render loop.
   Read it once, defensively. */
function readViewedStories() {
  try {
    const raw = JSON.parse(localStorage.getItem("viewedStories") || "[]");
    return new Set(Array.isArray(raw) ? raw : []);
  } catch { return new Set(); }
}
function writeViewedStory(id) {
  try {
    const seen = [...readViewedStories()].filter((x) => x !== id);
    localStorage.setItem("viewedStories", JSON.stringify([id, ...seen].slice(0, 300)));
  } catch { /* a blocked store only loses the ring's colour */ }
}
// A release from the sites is a story for this long after it is posted.
const STORY_WINDOW = 48 * 3600e3;

// ─── HELPERS ──────────────────────────────────────────────────────────────────
const Header = () => {
  const { movies = [] } = useContext(AppContext);
  const { showStories, loaded: settingsLoaded } = useSiteSettings();
  const [copied, setCopied] = useState(false);

  const [stories, setStories] = useState([]);
  const [storiesLoading, setStoriesLoading] = useState(true);
  // The stories viewer: the list as it was when opened (the rail reorders as
  // stories are seen), and where in it to start.
  const [storyViewer, setStoryViewer] = useState(null);   // { list, at } | null
  const [seenTick, setSeenTick] = useState(0);
  const [progress, setProgress] = useState(0);

  const [showSharePopup, setShowSharePopup] = useState(false);
  const [showMemberPopup, setShowMemberPopup] = useState(false);
  const [showBettingPopup, setShowBettingPopup] = useState(false);

  const [sheetMovie, setSheetMovie] = useState(null);   // the title whose details are open

  /* An overlay is a place, even though it is drawn over another one. While it
     is open the address bar names the title, so a refresh — or coming back
     after logging in again — lands on that title's watch page instead of the
     home page with everything forgotten. Back closes it rather than leaving
     the site, and closing it by hand puts the address bar back where it was. */
  useEffect(() => {
    if (!sheetMovie) return;
    const slug = sheetMovie.watch_slug || sheetMovie.slug;
    if (!slug) return;
    const cameFrom = window.location.pathname + window.location.search;
    try { window.history.pushState({ anchorOverlay: slug }, "", `/watch/${slug}`); } catch { /* nothing to lose */ }
    const onPop = () => setSheetMovie(null);
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      try {
        if (window.history.state?.anchorOverlay === slug) window.history.replaceState({}, "", cameFrom);
      } catch { /* the address bar is not worth throwing over */ }
    };
  }, [sheetMovie]);
  // A live fixture the feeds gave us a stream for, playing over the page.
  const [heroPlaying, setHeroPlaying] = useState(null);
  const [isMuted, setIsMuted] = useState(true);         // desktop overlay's trailer

  /* Which detail surface to open. The hero handed every click to the mobile
     sheet regardless of viewport, so clicking "Watch now" on a desktop got a
     phone layout stretched across the window — a full-width button and a
     trailer the height of the screen. Tracked as state off matchMedia rather
     than read from innerWidth at click time, so the surface that opens and the
     one that renders can never disagree. */
  const [isDesktop, setIsDesktop] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(min-width: 640px)").matches
  );
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 640px)");
    const onChange = (e) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const movieGridRef = useRef(null);
  const navigate = useNavigate();

  /* The share button was copying 1anchormovies.live — a domain that no longer
     resolves — so every link a visitor shared was dead on arrival. */
  const siteUrl = SITE_ORIGIN;

  /* What has just come out, from the backend's hourly read of the latest
     releases, matched to TMDB (see routes/freshRoutes). Shaped like a
     homepage upload so every row takes it in by genre and language; a title
     we have uploaded ourselves wins over its fresh twin. */
  const [fresh, setFresh] = useState([]);
  useEffect(() => {
    let alive = true;
    fetch(`${API_BASE}/api/fresh`).then((r) => r.json())
      .then((d) => alive && setFresh(Array.isArray(d?.items) ? d.items : []))
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  // Every homepage title, in upload order.
  const homeMovies = useMemo(() => {
    const titleKey = (t) => String(t || "").toLowerCase().split("(")[0].replace(/[^a-z0-9]+/g, " ").trim();
    const freshByTitle = new Map(fresh.map((f) => [titleKey(f.title), f]));
    /* A title we hold as a PreDVD that the latest releases now carry as a
       WEB-DL is the same title, better: our card takes the new print and
       moves up to the front, rather than a second card appearing beside it.
       Only the display changes — our own file is what it was until the
       admin uploads the new one. */
    const CAM = /PRE-?DVD|PRE-?HD|HDTS|HDTC|HDCAM|\bCAM\b|\bTS\b/i;
    const CLEAN = /WEB|BLU-?RAY|BDRIP|HDRIP|HDTV|DVDRIP/i;
    const printOf = (m) => (Array.isArray(m.subCategory) ? m.subCategory : [m.subCategory]).filter(Boolean).join(" ") || m.title || "";
    /* The whole catalogue, not just the homepage-flagged few, so the rows mix
       from everything we hold. Recency still rules the order (the flagged and
       the newest lead; old titles sink), and the genre/language rows now draw
       on the full library instead of a curated slice. */
    const ours = movies.map((m) => {
      const f = freshByTitle.get(titleKey(m.title));
      if (!f || !CLEAN.test(f.print || "") || !CAM.test(printOf(m)) || CLEAN.test(printOf(m))) return m;
      const newer = new Date(f.first_seen || 0) > new Date(m.homepage_added_at || m.created_at || 0);
      return { ...m, subCategory: [f.print], note: f.print, _upgraded: true,
        ...(newer ? { homepage_added_at: f.first_seen } : {}) };
    });
    const have = new Set(ours.map((m) => titleKey(m.title)));
    const extra = fresh
      .filter((f) => !have.has(titleKey(f.title)))
      .map((f) => ({
        ...f,
        _fresh: true,
        source: "tmdb",
        showOnHomepage: true,
        homepage_added_at: f.first_seen,
        language: f.languages || [],
        subCategory: f.print ? [f.print] : [],
        note: f.print || "",                 // "TRUE WEB-DL", "HQ PreDVD" — as the release names it
        imdb: f.imdb_rating && Number(f.imdb_rating) > 0 ? f.imdb_rating : "",
        categories: [],
      }));
    return [...ours, ...extra]
      .sort((a,b) => new Date(b.homepage_added_at||b.created_at||0) - new Date(a.homepage_added_at||a.created_at||0));
  }, [movies, fresh]);
  const latestMovies = useMemo(() => homeMovies.slice(0, 100), [homeMovies]);

  const heroSlides = useMemo(() => latestMovies.slice(0, 5), [latestMovies]);
  /* The grid is the whole catalogue in upload order, the hero's five
     included. It used to skip them so the page would not repeat itself, which
     made the newest uploads look missing: the first card was the sixth. */

  /* The rows — "Latest uploads", "Best to watch", "Thrillers" … Genres and
     ratings are not on the movies table; they come from watch_html, read once
     here (see utils/homeShelves). Until they arrive the rows that need them
     simply are not there yet. */
  const [watchMeta, setWatchMeta] = useState([]);
  useEffect(() => {
    supabase.from("watch_html").select("slug,title,genres,imdb_rating,is_trending,hls_url").limit(3000)
      .then(({ data }) => setWatchMeta(data || []), () => {});
  }, []);
  // Homepage titles with their genres, rating and languages joined on.
  const richHome = useMemo(() => enrichMovies(homeMovies, watchMeta), [homeMovies, watchMeta]);
  const gridMovies = useMemo(() => richHome.slice(0, 100), [richHome]);
  /* A seed kept per browser, so the row names (The Crime Vault / Into the
     Underworld …) differ from one viewer to the next but never shuffle under
     the same person on a refresh. */
  const nameSeed = useMemo(() => {
    try {
      let v = localStorage.getItem("row_name_seed");
      if (!v) { v = Math.random().toString(36).slice(2, 10); localStorage.setItem("row_name_seed", v); }
      return v;
    } catch { return "anon"; }
  }, []);
  /* What this viewer actually watches, from continue-watching — the genres
     and languages of titles they have in progress or finished. Feeds the
     per-viewer row order so a thriller watcher's rows lead with thrillers. */
  const affinity = useMemo(() => {
    const genres = {}, langs = {};
    try {
      const bySlug = new Map(richHome.map((m) => [m.slug, m]));
      for (const w of readContinueList()) {
        const m = bySlug.get(w.slug);
        if (!m) continue;
        (m._genres || []).forEach((g) => { const k = String(g).toLowerCase(); genres[k] = (genres[k] || 0) + 1; });
        (m._langs || []).forEach((l) => { const k = String(l).toLowerCase(); langs[k] = (langs[k] || 0) + 1; });
      }
    } catch { /* no history */ }
    return { genres, langs };
  }, [richHome]);
  const shelves = useMemo(() => {
    if (!richHome.length) return [];
    let prefLang = "";
    try { prefLang = localStorage.getItem("preferred_audio_lang") || ""; } catch { /* private mode */ }
    return buildShelves(richHome, { prefLang, seed: nameSeed, affinity });
  }, [richHome, nameSeed, affinity]);

  /* The MX rows (K-drama / anime / new releases) sit just below the second
     genre row rather than at the very bottom. Find that row's index; if there
     aren't two genre rows, they fall back to the end of the list. */
  const secondGenreIdx = useMemo(() => {
    const GENRE_IDS = new Set(["thrillers", "action", "comedy", "romance", "horror", "scifi", "family", "drama"]);
    let count = 0;
    for (let i = 0; i < shelves.length; i++) {
      if (GENRE_IDS.has(shelves[i].id) && ++count === 2) return i;
    }
    return -1;
  }, [shelves]);

  /* Top 10 — ranked by what people are actually watching now (the backend
     decays each play over days), enriched there so this just renders it. */
  const [trending, setTrending] = useState([]);
  useEffect(() => {
    let alive = true;
    fetchTrending(10).then((list) => { if (alive) setTrending(list); });
    return () => { alive = false; };
  }, []);
  /* MX Player trending shelves — Korean dramas and anime, in Hindi, in MX's own
     on-page (trending) order. The backend reads the category pages residentially
     and hands back lightweight cards; clicking one opens /mx-watch. Each row's
     title is a seeded pick, so it reads differently per viewer like the rest. */
  const [mxShelves, setMxShelves] = useState([]);
  useEffect(() => {
    let alive = true;
    // No &lang filter: MX's browse SSR leaves per-item languages blank, so the
    // filter can't see Hindi and would (once MX tags some items) drop the
    // untagged ones. These MX-India collections are the Hindi-dubbed catalog
    // already, so the whole collection in MX's own order is what we want.
    const defs = [
      { id: "kdrama", path: "show-videos/korean-drama-shows", sub: "Korean dramas, dubbed in Hindi" },
      { id: "anime", path: "show-videos/anime-shows", sub: "Anime, dubbed in Hindi" },
      { id: "mxnew", path: "new-release", sub: "Newly added on MX Player" },
    ];
    Promise.all(defs.map((d) =>
      fetch(`${API_BASE}/api/mx/shelf?path=${encodeURIComponent(d.path)}&limit=50`)
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          const items = (j?.items || [])
            .filter((it) => it && it.title && it.webUrl && it.poster)
            .map((it) => ({
              id: `mx-${it.id}`,
              title: it.title,
              poster: it.poster,
              year: it.year || "",
              _genres: it.genres || [],
              source: "mxplayer",
              mxWebUrl: it.webUrl,
              mxType: it.type,
            }));
          return items.length ? { id: d.id, title: mxRowName(d.id, nameSeed, d.id), subtitle: d.sub, items } : null;
        })
        .catch(() => null)
    )).then((rows) => { if (alive) setMxShelves(rows.filter(Boolean)); });
    return () => { alive = false; };
  }, [nameSeed]);

  // Rows opened into a full grid with "View all".
  const [openRows, setOpenRows] = useState(() => new Set());
  const toggleRow = (id) => setOpenRows((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  // Pool for "More Like This" — the sheet scores it on shared genres (ours and
  // TMDB's) and tops it up with TMDB's own recommendations.
  const sheetRelated = useMemo(() => (sheetMovie ? movies : []), [sheetMovie, movies]);

  // Open the mobile sheet, then enrich it from watch_html (matched by slug, then
  // title) — that table holds the title logo, backdrop and trailer for our uploads,
  // which the plain movies row is missing.
  const openMobileSheet = async (movie) => {
    /* A live match is not a title: it has no detail sheet, no episodes and no
       file. Both the desktop button and the phone card land here, so the
       redirect belongs here rather than at each call site. */
    /* Anything the site can play opens here: a live fixture carries its
       address on the match, a channel carries it on the slide itself. */
    const playSrc = movie?.playSrc || movie?.match?.playSrc;
    if (playSrc) {
      setHeroPlaying({
        src: playSrc,
        title: movie.playTitle || movie.match?.playTitle || movie.title,
        sources: movie.sources || movie.match?.sources,
        poster: movie.cover_poster || movie.poster || movie.match?.cover_poster || movie.match?.poster,
        scorecardMatchId: movie.match?.gameId || "",
        scorecardSport: movie.match?.sport || "",
      });
      return;
    }

    if (movie?.liveKind === LIVE_CRICKET) {
      // Never route from the Home hero to Match Centre; fall back to /sports if unstreamed.
      navigate("/sports");
      return;
    }
    setSheetMovie(movie);   // show immediately with what we already have
    try {
      let data = null;
      /* A title from the fresh list is ours only if the admin has added our
         own link for it — found by its TMDB id, since an upload is often
         renamed to the full release name. */
      if (movie._fresh && movie.tmdb_id) {
        ({ data } = await supabase.from("watch_html").select("*").eq("tmdb_id", String(movie.tmdb_id)).limit(1));
      }
      if (!data || !data.length) ({ data } = await supabase.from("watch_html").select("*").eq("slug", movie.slug).limit(1));
      if ((!data || !data.length) && movie.title) {
        ({ data } = await supabase.from("watch_html").select("*").ilike("title", movie.title).limit(1));
      }
      const w = data && data[0];
      if (!w) return;
      const localEps = Array.isArray(w.episodes) ? w.episodes : [];
      setSheetMovie(prev => (prev && prev.slug === movie.slug) ? {
        ...prev,
        title_logo:   prev.title_logo  || w.title_logo || "",
        trailer_key:  prev.trailer_key || w.trailer_codes || null,   // watch_html stores the key in trailer_codes
        cover_poster: w.cover_poster || prev.cover_poster || prev.poster,
        poster:       prev.poster || w.poster,
        tmdb_id:      prev.tmdb_id || w.tmdb_id,
        imdb_id:      prev.imdb_id || w.imdb_id || null,
        // Episodes present means it's a series, whatever the row says.
        content_type: localEps.length ? "tv" : (prev.content_type || w.content_type),
        episodes:     localEps,
        // Our own streams — carried through so the watch page offers AnchorHD
        // and Multi Audio for a title we host, not just the third-party servers.
        html_code:    prev.html_code || w.html_code || null,
        hls_url:      prev.hls_url   || w.hls_url   || null,
        video_url:    prev.video_url || w.video_url || null,
        // The sheet plays through our own player whenever we have an upload row.
        has_watch_html: true,
        watch_slug:   w.slug || prev.slug,
      } : prev);
    } catch { /* enrichment is best-effort */ }
  };

  const handleCardClick = (movie, event) => {
    event.stopPropagation();
    event.preventDefault();
    // MX Player cards aren't in our DB — open the in-SPA MX watch page, which
    // resolves the real stream on the backend, exactly like an MX search result.
    if (movie.source === "mxplayer" && movie.mxWebUrl) {
      navigate("/mx-watch", { state: { webUrl: movie.mxWebUrl, mxType: movie.mxType, title: movie.title, image: movie.poster } });
      return;
    }
    openMobileSheet(movie);
  };

  /* The desktop overlay plays through its host rather than navigating itself,
     so the home page has to supply the same route the mobile sheet builds for
     itself: our own watch page when the title is resolvable, and the
     admin-supplied embed only when it is not. */
  const playFromDetail = (movie, opts = {}) => {
    const { autoPlay, episode, ...intent } = opts;
    const canPlayInternally = !!(movie.tmdb_id || movie.imdb_id || movie.has_watch_html);
    if (!canPlayInternally && movie.watchUrl) {
      window.location.href = ownUrl(movie.watchUrl);
      return;
    }
    /* Clicking Play or an episode from the detail overlay launches straight into
       the player; clicking Back inside the player reveals WatchPage. */
    const tmdbOnly = movie._fresh && !movie.has_watch_html;
    navigate(`/watch/${movie.watch_slug || movie.slug}`, {
      state: {
        autoPlay: autoPlay !== false,
        autoPlayEpisode: episode || null, ...intent,
        ...(tmdbOnly ? { movie: {
          tmdb_id: movie.tmdb_id, imdb_id: movie.imdb_id || null, title: movie.title, slug: movie.slug,
          poster: movie.poster, cover_poster: movie.cover_poster, description: movie.description,
          year: movie.year, imdb_rating: movie.imdb_rating, content_type: movie.content_type,
          genres: movie.genres || [], title_logo: movie.title_logo || null, episodes: [], cast: [],
          source: "tmdb",
        } } : {}),
      },
    });
    setSheetMovie(null);
  };

  useEffect(() => {
    if (settingsLoaded && !showStories) {
      setStoriesLoading(false);
      setStoryViewer(null);
      return;
    }
    supabase.from("stories").select("*")
      .order("created_at", { ascending: false }).limit(20)
      .then(({ data, error }) => { if (!error) setStories(data || []); })
      .then(() => setStoriesLoading(false), () => setStoriesLoading(false));
  }, [settingsLoaded, showStories]);

  // One read per render pass, not one per card.
  const viewedStories = useMemo(() => readViewedStories(), [stories, seenTick]);   // eslint-disable-line react-hooks/exhaustive-deps
  const markStorySeen = useCallback((id) => { writeViewedStory(id); setSeenTick((t) => t + 1); }, []);
  /* The rail: what the sites have just posted, as stories made on their own
     (newest first, from the latest releases), after the ones added by hand —
     those not yet seen ahead of those that have been. */
  const railStories = useMemo(() => {
    const now = Date.now();
    const auto = fresh
      .filter((f) => f.poster && f.slug && now - (Date.parse(f.first_seen) || 0) < STORY_WINDOW)
      .sort((a, b) => Date.parse(b.first_seen) - Date.parse(a.first_seen))
      .slice(0, 24)
      .map(storyFromFresh);
    const all = [...stories.filter((s) => s.poster_url).map(storyFromManual), ...auto];
    return [...all.filter((s) => !viewedStories.has(s.id)), ...all.filter((s) => viewedStories.has(s.id))];
  }, [fresh, stories, viewedStories]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(siteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) { console.error(err); }
  };

  const formatTimeAgo = (timestamp) => {
    const diff = new Date() - new Date(timestamp);
    const hours = Math.floor(diff / (1000 * 60 * 60));
    if (hours < 1) return "Just now";
    if (hours < 24) return `${hours}h ago`;
    return `${Math.floor(hours / 24)}d ago`;
  };

  const handleShareComplete = () => {
    setShowSharePopup(false);
  };

  /* One poster card — the rows and the grid share it. */
  /* The card's text, Hotstar's way: the title, a line of genres, and a
     line of what it is — year, language, and the print only when it is a
     theatre copy. How long ago it went up matters only where the order is
     upload order, so only those places pass showAge. */
  const cardFacts = (movie) => {
    const genres = (movie._genres || []).slice(0, 3).join(" | ");
    const year = (String(movie.title || "").match(/\((19|20)\d{2}\)/) || [])[0]?.slice(1, 5) || "";
    const langs = movie._langs || [];
    const lang = langs.length > 1 ? `${langs.length} Languages` : (langs[0] || "");
    const cam = /PRE-?DVD|PRE-?HD|HDTS|HDCAM/.test(movie._print || "") ? String(movie.subCategory || "").toUpperCase() : "";
    return { genres, meta: [year, lang, cam].filter(Boolean) };
  };

  const renderCard = (movie, i, eager = i < 6, showAge = false) => (
      <article key={movie.id}
        className="group relative rounded-xl overflow-hidden bg-white/[0.03] ring-1 ring-white/[0.06] card-cv
                   transition-all duration-300 hover:ring-white/25 hover:-translate-y-1
                   focus-within:ring-blue-400 motion-reduce:transform-none
                   hover:shadow-2xl hover:shadow-black/60">
        <button type="button"
          onClick={e => handleCardClick(movie, e)}
          aria-label={`${movie.title} — open details`}
          className="block w-full text-left cursor-pointer focus:outline-none">
          <span className="block aspect-[2/3] relative overflow-hidden">
            <ProgressiveImg src={movie.poster || movie.poster_url || "/default-poster.jpg"} alt=""
              eager={eager}
              fallback="/default-poster.jpg"
              className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110 motion-reduce:transform-none" />
  
            {/* Scrim carrying the title — always on, so the name is
                readable without hovering. */}
            <span className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black via-black/75 to-transparent" />
  
            {movie.note && (
              <span className="absolute top-2 left-2 text-[9px] font-black bg-red-600 text-white px-2 py-1 rounded-md uppercase tracking-wide">
                {movie.note}
              </span>
            )}
            {movie.imdb && (
              <span className="absolute top-2 right-2 inline-flex items-center gap-1 text-[10px] font-black
                               bg-black/70 backdrop-blur-md text-amber-300 px-2 py-1 rounded-md border border-white/10">
                <Star className="w-2.5 h-2.5 fill-current" aria-hidden="true" />{movie.imdb}
              </span>
            )}
  
            <span className="absolute inset-x-0 bottom-0 p-2.5 sm:p-3">
              <span className="block text-[12px] sm:text-[13px] font-bold text-white leading-snug line-clamp-2"
                style={{ color: movie.linkColor || "" }}>
                {String(movie.title).split("(")[0].trim()}
              </span>
              {(() => {
                const { genres, meta } = cardFacts(movie);
                if (showAge) meta.push(formatTimeAgo(movie.homepage_added_at || movie.created_at));
                return (
                  <>
                    {genres && (
                      <span className="block mt-1 text-[10px] sm:text-[11px] font-semibold text-white/80 truncate">{genres}</span>
                    )}
                    {meta.length > 0 && (
                      <span className="flex items-center gap-1.5 mt-0.5 text-[10px] font-medium text-gray-400 truncate">
                        {meta.map((t, k) => (
                          <React.Fragment key={k}>
                            {k > 0 && <span className="text-gray-600" aria-hidden="true">•</span>}
                            <span className={/^PRE|HDTS|HDCAM/.test(t) ? "text-amber-300 font-bold" : ""}>{t}</span>
                          </React.Fragment>
                        ))}
                      </span>
                    )}
                  </>
                );
              })()}
            </span>
          </span>
        </button>
  
        {/* Actions rise out of the bottom edge on hover, and on keyboard
            focus too — the old pair was reachable by mouse only. */}
        <div className="absolute inset-x-0 bottom-0 p-2.5 flex gap-2 translate-y-full opacity-0 pointer-events-none
                        bg-gradient-to-t from-black via-black/90 to-transparent
                        transition-all duration-300 motion-reduce:transition-none
                        group-hover:translate-y-0 group-hover:opacity-100 group-hover:pointer-events-auto
                        group-focus-within:translate-y-0 group-focus-within:opacity-100 group-focus-within:pointer-events-auto
                        hidden sm:flex">
          {movie.watchUrl && (
            <a href={ownUrl(movie.watchUrl)}
              className="flex-1 bg-white text-black text-[11px] font-black py-2.5 rounded-lg flex items-center justify-center gap-1.5
                         hover:bg-gray-200 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
              onClick={e => {
                e.stopPropagation();
              }}>
              <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" /> Play
            </a>
          )}
          {/* A title from the latest releases has no upload page to link to:
              Play opens its watch page with the TMDB details, as the sheet's
              Watch Now does. */}
          {!movie.watchUrl && movie._fresh && (
            <button type="button"
              className="flex-1 bg-white text-black text-[11px] font-black py-2.5 rounded-lg flex items-center justify-center gap-1.5
                         hover:bg-gray-200 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
              onClick={e => { e.stopPropagation(); playFromDetail(movie); }}>
              <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" /> Play
            </button>
          )}
          <Link to={`/search-torrent?q=${encodeURIComponent(movie.title || "")}`}
            aria-label={`Download links for ${movie.title}`}
            title="Download links"
            className="px-3 bg-white/15 backdrop-blur-md text-white border border-white/20 rounded-lg flex items-center justify-center
                       hover:bg-white/25 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
            onClick={e => e.stopPropagation()}>
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>
      </article>
  );

  /* An MX Player shelf (K-drama / anime / new releases). Same look as the main
     rows, with an "Explore more" toggle that opens the whole fetched collection
     into a grid in place — the MX list has no further page, so this shows all
     we pulled rather than linking off-site. */
  const renderMxRow = (row) => {
    const open = openRows.has(row.id);
    return (
      <div key={row.id} className="mb-7 sm:mb-9">
        <div className="flex items-center justify-between mb-2.5 sm:mb-3 px-0.5">
          <div className="min-w-0">
            <h2 className="text-[17px] sm:text-xl font-bold text-white tracking-[-0.01em]">{row.title}</h2>
            {row.subtitle && <p className="text-[11px] sm:text-xs text-gray-500 mt-0.5 truncate">{row.subtitle}</p>}
          </div>
          {row.items.length > 6 && (
            <button type="button" onClick={() => toggleRow(row.id)} aria-expanded={open}
              className="flex items-center gap-0.5 text-[13px] sm:text-sm font-semibold text-gray-400 hover:text-white transition-colors
                         focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 rounded">
              {open ? "Show less" : "Explore more"}
              <ChevronRight className={`w-4 h-4 transition-transform ${open ? "-rotate-90" : ""}`} aria-hidden="true" />
            </button>
          )}
        </div>
        {open ? (
          <div className={POSTER_GRID}>
            {row.items.map((movie, i) => (
              <React.Fragment key={movie.id}>{renderCard(movie, i, false, false)}</React.Fragment>
            ))}
          </div>
        ) : (
          <ScrollRow gap="gap-3 sm:gap-4" label={row.title}>
            {row.items.map((movie, i) => (
              <div key={movie.id} className="flex-shrink-0 w-[128px] sm:w-[160px] lg:w-[180px]">
                {renderCard(movie, i, false, false)}
              </div>
            ))}
          </ScrollRow>
        )}
      </div>
    );
  };

  /* The page gutter, applied per band rather than once on the shell — the hero
     has to reach both edges, so it cannot sit inside a padded parent. */
  const GUTTER = "px-4 sm:px-6 lg:px-8 2xl:px-12";

  return (
    <div className="w-full bg-gray-950 min-h-dvh">

      {/* ── ON-AIR TELECAST ─────────────────────────────────────────────── */}
      <div className={`flex flex-col items-center ${GUTTER}`}>
        <LiveShowBanner />
      </div>

      {/* ── HERO SPOTLIGHT — full bleed, pinned behind everything below ─── */}
      <HeroSpotlight movies={heroSlides} onOpen={openMobileSheet} />

      {/* Everything from here rides over the pinned hero — z-10 against the
          hero's z-0, so as the page scrolls the catalogue travels across it.

          It starts exactly at the hero's bottom edge and not a pixel higher.
          An earlier version pulled this band up 96px for a soft cross-fade,
          which looked right and broke the hero: a div hit-tests over its whole
          box whether or not anything is painted there, so that strip sat on
          top of Watch now, Download and the five progress bars and swallowed
          every click. The hero's own bottom scrim already fades to gray-950,
          so the seam needs no help. */}
      <div className="relative z-10">
        {/* Phone quick-play bar: instant one-tap access to Movies, Music, Sports, Live TV & Search right on phones. */}
        <div className="sm:hidden bg-gray-950 px-4 pt-4 pb-1">
          <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide">
            {[
              { to: "/watch", label: "Movies", icon: <Film size={14} className="text-sky-400 shrink-0" aria-hidden="true" /> },
              { to: "/music", label: "Music", icon: <Music size={14} className="text-sky-400 shrink-0" aria-hidden="true" /> },
              { to: "/sports", label: "Sports", icon: <Trophy size={14} className="text-sky-400 shrink-0" aria-hidden="true" /> },
              { to: "/live-stream", label: "Live TV", icon: <Tv size={14} className="text-sky-400 shrink-0" aria-hidden="true" /> },
              { to: "/latest", label: "Latest", icon: <Clock size={14} className="text-sky-400 shrink-0" aria-hidden="true" /> },
              { to: "/search", label: "Search", icon: <Search size={14} className="text-sky-400 shrink-0" aria-hidden="true" /> },
            ].map(({ to, label, icon }) => (
              <Link
                key={to}
                to={to}
                className="shrink-0 inline-flex items-center gap-1.5 min-h-11 px-3.5 rounded-full bg-white/[0.08] active:bg-white/20 border border-white/15 text-xs font-bold text-white whitespace-nowrap"
              >
                {icon}
                <span>{label}</span>
              </Link>
            ))}
          </div>
        </div>
        {/* The band's leading edge, softened. Pinned behind the hero, this band
            slides up across the artwork as you scroll and its top was cutting
            a hard horizontal line through the picture.

            Absolutely positioned and pointer-events-none, so unlike the earlier
            negative-margin version it paints over the hero without taking its
            clicks. Its opacity rides --hero-p: at rest there is no fade at all,
            which keeps the hero's own buttons and progress bars at full
            strength, and it ramps in (x3, so it is fully on early) the moment
            the page starts to move and the edge would otherwise show. */}
        <div aria-hidden="true"
          className="hidden sm:block absolute inset-x-0 -top-28 h-28 pointer-events-none
                     sm:-ml-[72px] bg-gradient-to-b from-transparent to-gray-950"
          style={{ opacity: "calc(var(--hero-p, 0) * 3)" }} />

        {/* The ground runs the full width of the window while the content on it
            stays clear of the rail. Without the break-out the band covered only
            the padded area, and since the hero now passes under the rail, a
            72px ribbon of artwork stayed visible down the left of the
            catalogue as the page scrolled. Pull the box left, push the padding
            back: same content position, wider background. */}
        <div className="bg-gray-950 sm:-ml-[72px] sm:pl-[72px]">
          <div className={`flex flex-col items-center ${GUTTER}`}>

      {/* The "Live Now" strip that used to sit here is gone: the hero leads
          with the same matches, and repeating them twenty pixels below it said
          the same thing twice. */}

      {/* ── STORIES ─────────────────────────────────────────────────────── */}
      {showStories && settingsLoaded && (storiesLoading || railStories.length > 0) && (
        <div className="w-full max-w-[1800px] mt-6">
          <div className="bg-white/[0.03] backdrop-blur-md rounded-2xl p-5 border border-white/[0.06]">
            <h2 className="text-xs font-black text-gray-300 mb-4 flex items-center gap-2 uppercase tracking-[0.2em]">
              <Sparkles className="w-4 h-4 text-amber-400" aria-hidden="true" /> Featured Stories
            </h2>
            <ScrollRow className="py-1" label="Featured stories">
              {storiesLoading
                ? Array.from({ length: 6 }, (_, i) => <StorySkeleton key={i} />)
                : railStories.map((story, idx) => (
                  <button key={story.id} type="button"
                    onClick={() => setStoryViewer({ list: railStories, at: idx })}
                    aria-label={`Open story: ${story.title || "untitled"}`}
                    className="flex-shrink-0 flex flex-col items-center group cursor-pointer rounded-xl
                               focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2 focus-visible:ring-offset-gray-950">
                    <span className={`block w-16 h-16 sm:w-20 sm:h-20 rounded-full p-[2px] transition-transform duration-200 group-hover:scale-105 motion-reduce:transform-none ${
                      viewedStories.has(story.id)
                        ? "bg-white/15" : "bg-gradient-to-tr from-amber-400 via-rose-500 to-fuchsia-600 shadow-[0_0_14px_rgba(244,63,94,.35)]"
                    }`}>
                      <span className="block bg-gray-950 rounded-full w-full h-full p-1 overflow-hidden">
                        <img src={story.poster} loading="lazy"
                          className="w-full h-full object-cover rounded-full"
                          alt={story.title ? `${story.title} poster` : ""} />
                      </span>
                    </span>
                    <span className="text-[11px] text-gray-300 mt-2 truncate w-16 text-center">{story.title}</span>
                  </button>
                ))}
            </ScrollRow>
          </div>
        </div>
      )}
      {showStories && storyViewer && (
        <StoriesViewer stories={storyViewer.list} startIndex={storyViewer.at}
          onClose={() => setStoryViewer(null)} onSeen={markStorySeen} />
      )}

      {/* ── CATALOGUE ───────────────────────────────────────────────────── */}
      {/* The catalogue no longer announces itself. "Fresh Releases", the
          language chips and the invite button were a heading, a filter bar and
          a button-only row standing between the hero and the posters — three
          bands of chrome before any artwork, and once the first two went the
          third was left holding an empty row on its own. The posters are the
          page, so they start immediately under the hero; language is still
          browsable from the rail, and inviting moved to the footer. */}
      <section className="w-full max-w-[1800px] mt-6 mb-10 sm:mb-12">
        <ContinueWatchingRow movies={movies} />

        {/* ── ROWS ── */}
        {/* Hotstar-style headings: one plain bold line, and "View all" on the
            right, which opens the row into a grid where it stands. The Top 10
            — live viewing + the source sites' hot releases — sits after the
            first two rows rather than on top of the page. */}
        {shelves.map((row, r) => {
          const open = openRows.has(row.id);
          return (
            <React.Fragment key={row.id}>
            <div className="mb-7 sm:mb-9">
              <div className="flex items-center justify-between mb-2.5 sm:mb-3 px-0.5">
                <div className="min-w-0">
                  <h2 className="text-[17px] sm:text-xl font-bold text-white tracking-[-0.01em]">{row.title}</h2>
                  {row.subtitle && <p className="text-[11px] sm:text-xs text-gray-500 mt-0.5 truncate">{row.subtitle}</p>}
                </div>
                {row.items.length > 6 && (
                  <button type="button" onClick={() => toggleRow(row.id)} aria-expanded={open}
                    className="flex items-center gap-0.5 text-[13px] sm:text-sm font-semibold text-gray-400 hover:text-white transition-colors
                               focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 rounded">
                    {open ? "Show less" : "View all"}
                    <ChevronRight className={`w-4 h-4 transition-transform ${open ? "-rotate-90" : ""}`} aria-hidden="true" />
                  </button>
                )}
              </div>
              {open ? (
                <div className={POSTER_GRID}>
                  {row.items.map((movie, i) => (
                    <React.Fragment key={movie.id}>{renderCard(movie, i, false, row.id === "latest")}</React.Fragment>
                  ))}
                </div>
              ) : (
                <ScrollRow gap="gap-3 sm:gap-4" label={row.title}>
                  {row.items.map((movie, i) => (
                    <div key={movie.id} className="flex-shrink-0 w-[128px] sm:w-[160px] lg:w-[180px]">
                      {renderCard(movie, i, r === 0 && i < 6, row.id === "latest")}
                    </div>
                  ))}
                </ScrollRow>
              )}
            </div>
            {r === 0 && (
              <UpcomingOttRow apiBase={API_BASE} onSelect={openMobileSheet} />
            )}
            {r === 1 && trending.length >= 4 && (
              <TrendingNumbersRow movies={trending} onSelect={openMobileSheet} title="Top 10 Today" />
            )}
            {/* Studios — right after the first two rows (Trending in India + the
                next); opens its TMDB shows + movies. The same tiles as the
                Categories page: JioHotstar's studio art where it has one
                (hotstar specials, Disney+, HBO Max, Peacock, Paramount+),
                else the brand's own logo. */}
            {r === 1 && (
              <div className="mb-7 sm:mb-9">
                <div className="mb-2.5 sm:mb-3 px-0.5">
                  <h2 className="text-[17px] sm:text-xl font-bold text-white tracking-[-0.01em]">Studios</h2>
                  <p className="text-[11px] sm:text-xs text-gray-500 mt-0.5">Browse by streaming brand</p>
                </div>
                <ScrollRow gap="gap-3 sm:gap-4" label="Studios">
                  {STUDIOS.map((s) => {
                    const art = CATEGORY_STUDIOS.find((c) => c.slug === s.slug)?.art;
                    return (
                    <Link key={s.slug} to={`/studio/${s.slug}`} title={s.name}
                      className={`relative overflow-hidden flex-shrink-0 w-[150px] sm:w-[190px] aspect-[16/9] rounded-2xl bg-white/[0.05] border border-white/10
                                 flex items-center justify-center hover:bg-white/[0.09] hover:border-white/25 transition-all
                                 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${art ? "" : "p-5 sm:p-6"}`}>
                      {art ? (
                        <img src={hsImg(art, 400)} alt={s.name} loading="lazy" className="absolute inset-0 w-full h-full object-cover" />
                      ) : (
                      <img src={s.logo} alt={s.name} loading="lazy"
                        className="max-h-full max-w-full object-contain drop-shadow"
                        style={s.invert ? { filter: "brightness(0) invert(1)" } : undefined}
                        onError={(e) => { e.currentTarget.replaceWith(Object.assign(document.createElement("span"), { textContent: s.name, className: "text-lg font-black", style: `color:${s.color}` })); }} />
                      )}
                    </Link>
                    );
                  })}
                </ScrollRow>
              </div>
            )}
            {/* MX Player shelves (K-drama / anime / new releases) ride in just
                below the second genre row. Cards open /mx-watch via handleCardClick. */}
            {r === secondGenreIdx && mxShelves.map(renderMxRow)}
            </React.Fragment>
          );
        })}

        {/* Fewer than two genre rows this pass — show the MX shelves at the end. */}
        {secondGenreIdx < 0 && mxShelves.map(renderMxRow)}

        {shelves.length > 0 && (
          <div className="flex items-center justify-between mb-2.5 sm:mb-3 px-0.5">
            <h2 className="text-[17px] sm:text-xl font-bold text-white tracking-[-0.01em]">All titles</h2>
          </div>
        )}

        {/* Poster grid. Cards are buttons — they were divs with onClick and
            entirely unreachable by keyboard — and the title now sits on the
            artwork under a scrim instead of in a separate strip below it, so
            a row of cards reads as one band of artwork rather than as
            alternating bars of poster and grey. */}
        <div ref={movieGridRef} className={POSTER_GRID}>
          {movies.length === 0
            ? Array.from({ length: 12 }, (_, i) => <PosterSkeleton key={i} />)
            : gridMovies.map((movie, i) => renderCard(movie, i, i < 6, true))}
        </div>

        {/* Loaded, but this filter has nothing behind it. */}
        {movies.length > 0 && gridMovies.length === 0 && (
          <div className="py-20 text-center">
            <ImageOff className="w-10 h-10 text-gray-700 mx-auto mb-4" aria-hidden="true" />
            <p className="text-gray-300 font-black uppercase tracking-widest text-xs">
              Nothing here in the catalogue
            </p>
            <p className="text-gray-500 text-[11px] mt-2">New titles appear as soon as they are published.</p>
          </div>
        )}

      </section>

          </div>
        </div>
      </div>
      {/* ── end of the band that rides over the hero ───────────────────── */}

      {/* ── LIVE FIXTURE — plays over the page, like the detail surface ─── */}
      <LiveViewer
        open={!!heroPlaying}
        title={heroPlaying?.title || ""}
        src={heroPlaying?.src || ""}
        sources={heroPlaying?.sources}
        poster={heroPlaying?.poster}
        scorecardMatchId={heroPlaying?.scorecardMatchId || ""}
        scorecardSport={heroPlaying?.scorecardSport || ""}
        onClose={() => setHeroPlaying(null)}
      />

      {/* ── DETAIL SURFACE — overlay on desktop, sheet on a phone ───────── */}
      {isDesktop ? (
        <DesktopDetailOverlay
          movie={sheetMovie}
          onClose={() => setSheetMovie(null)}
          onNavigate={playFromDetail}
          onSelectMovie={openMobileSheet}
          relatedMovies={sheetRelated}
          isMuted={isMuted}
          setIsMuted={setIsMuted}
        />
      ) : (
        <MobileDetailSheet
          movie={sheetMovie}
          onClose={() => setSheetMovie(null)}
          relatedMovies={sheetRelated}
          onSelectMovie={openMobileSheet}
        />
      )}

      {/* ── FOOTER ──────────────────────────────────────────────────────── */}
      <footer className="relative z-10 w-full py-12 text-center border-t border-gray-900 mt-12 bg-gray-950 sm:-ml-[72px] sm:pl-[72px]">
        <div className="flex flex-col items-center gap-4">
          <Link to="/"><img src="/logo_39.png" className="h-8 opacity-60 grayscale hover:grayscale-0 hover:opacity-100 transition-all duration-200" alt="AnchorMovies home"/></Link>
          <button onClick={handleCopy} type="button"
            className="inline-flex items-center gap-2 bg-white/[0.06] text-gray-200 border border-white/10 px-4 py-2.5 rounded-xl text-xs font-bold
                       hover:bg-white/[0.12] hover:text-white transition-colors duration-200
                       focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2 focus-visible:ring-offset-gray-950">
            {copied ? "Link copied" : "Invite friends"} <Copy className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <p className="text-gray-600 text-[10px] tracking-[0.3em] font-bold uppercase">© AnchorMovies 2026</p>
        </div>
      </footer>
    </div>
  );
};

export default Header;
