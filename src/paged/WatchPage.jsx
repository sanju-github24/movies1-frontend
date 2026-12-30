// src/pages/WatchHtmlPage.jsx
import React, { useEffect, useState, useContext, useCallback, useMemo, useRef } from "react";
import VideoPlayer from "./VideoPlayer";
import useWatchParty from "../hooks/useWatchParty";
import WatchTogetherModal from "../components/party/WatchTogetherModal";
import { buildLoginReturnUrl } from "../utils/partyAuth";
import { useParams, useNavigate, Link, useLocation } from "react-router-dom";
import { personLink } from "../utils/person";
import { supabase } from "../utils/supabaseClient";
import { getResumeTime, readOne, progressPercent, timeLeft, hasNextEpisode, isFinished } from "../utils/continueWatching";
import { useContinueWatching } from "../hooks/useContinueWatching";
import { usePlayerAudioSync } from "../hooks/usePlayerAudioSync";
import ContinueCardOverlay from "../components/ContinueCardOverlay";
import { inWatchlist, toggleWatchlist } from "../utils/watchlist";
import { AppContext } from "../context/AppContext";
import axios from "axios";
import MbidadmBanner from "../components/MbidadmBanner";
import { parseFileMeta, fileNameOf } from "../utils/fileMeta";
import { getLiveShow, isLiveNow, liveStatus, useLiveClock } from "../utils/liveShow";
import { watchTick, flushWatch } from "../utils/analytics";
import { toast } from "react-toastify";
import { Helmet } from "react-helmet-async";
import { sanitizeEmbed } from "../utils/sanitizeHtml";
import { tmdbStreams, moviboxStreams, tamilmvStreams, hdplay4uStreams, refreshProviderStream, warmAnchor, canPlayMkv, isMkvLink, mkvLanguages, isNoticeUrl, isMovieboxUrl, getCachedMovieboxSkipShort, verifyStreamDuration, signalAnchorProvider, isTamilOnlyTitle } from "../utils/anchorTmdb";
import { isDirectMediaUrl, isRedirectorDirectUrl, canRelayProbeMkv, resolveDirectMediaUrl, preconnectMediaOrigin, warmDirectMediaRange } from "../utils/directMkv";
import { pickFailoverCandidate, classifyProvider, canonicalLang, displayLangName, itemHasLang } from "../utils/streamFailover";
import { readProfileLangs } from "../utils/audioPref";
import { useRecommendations } from "../utils/recommendations";
import { recordTrendingHit } from "../utils/trending";
import { freshEntry } from "../utils/freshCatalog";
import { useMp4Trailer } from "../utils/useMp4Trailer";
import { isTvDevice, TV_MODE_EVENT } from "../utils/tvMode";
import BollyflixDownloads, { useBollyflix } from "../components/BollyflixDownloads";
import HdhubDownloads, { useHdhub } from "../components/HdhubDownloads";
import India4moviesDownloads, { useIndia4movies } from "../components/India4moviesDownloads";
import TamilmvDownloads, { useTamilmv, releaseLabel } from "../components/TamilmvDownloads";
import MoviesdaDownloads, { useMoviesda } from "../components/MoviesdaDownloads";
import CamScreenshotsModal from "../components/CamScreenshotsModal";
import { bundleCamScreenshots } from "../utils/camScreenshots";
import MoviboxFrame from "../components/MoviboxFrame";
import LiveViewer from "../components/LiveViewer";
import { absUrl, jsonLd, titleForSearch, downloadFacets, facetPhrase, languagesFrom, humanList } from "../utils/seo.js";
import {
  Loader2, Star, Play, ShieldCheck, ArrowLeft, List, MonitorPlay, Video, Zap, Database, Clock, Globe, AlertCircle, ChevronDown, Monitor, Cpu, Download, X, Languages, Settings, Eye, Film, Tv2, Shield, Signal, Users, VolumeX, Volume2, Pause,
  Search, LayoutList, LayoutGrid, ArrowDownNarrowWide, ArrowUpNarrowWide, ChevronUp, Plus, Check, GripVertical, Camera
} from "lucide-react";

/* ===== Safe URI ===== */
const safeURI = (uri) => {
  if (!uri) return "";
  try { return encodeURI(decodeURI(uri)); } catch { return uri; }
};

/* TMDB answers with an ISO code; these are the languages this catalogue
   actually carries, so an unlisted code simply shows nothing. */
const TMDB_LANG_NAMES = {
  ta: "Tamil", te: "Telugu", hi: "Hindi", ml: "Malayalam", kn: "Kannada",
  en: "English", ko: "Korean", bn: "Bengali", mr: "Marathi", pa: "Punjabi",
  ja: "Japanese", zh: "Chinese", es: "Spanish", fr: "French", de: "German",
};

/* ===== Slug ===== */
const generateSlug = (title) =>
  title?.toLowerCase().trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "";

/* ===== Detect content type robustly from a state/payload object ===== */
// Priority: explicit content_type field → TV-specific TMDB fields → fallback movie
const detectStateContentType = (s) => {
  if (s.content_type === "tv") return "tv";
  if (s.content_type === "movie") return "movie";
  // TMDB TV items carry first_air_date; movies carry release_date
  if (s.first_air_date) return "tv";
  // If episodes array is non-empty it must be a series
  if (Array.isArray(s.episodes) && s.episodes.length > 0) return "tv";
  return "movie";
};

/* ===== Downloads in season and episode order =====
   A series' blocks are "S01 · 720p", "S02 · …" and their links "E01", "E05"…
   as they were uploaded, which is not always in order. Blocks by season, then
   by their first episode; links by episode. Anything without a number keeps
   its place. */
const seasonOf = (s) => Number((String(s || "").match(/\bS(?:eason)?\s*0*(\d{1,3})\b/i) || [])[1] || 0);
const episodeOf = (s) => Number((String(s || "").match(/\bE(?:P|pisode)?\s*0*(\d{1,4})\b/i) || [])[1] || 0);
const linkText = (l) => `${l?.label || ""} ${l?.name || ""} ${l?.file_name || ""}`;
const sortEpisodeLinks = (links) => {
  if (!Array.isArray(links) || links.length < 2 || !links.every((l) => episodeOf(linkText(l)))) return links;
  return [...links].sort((a, b) => seasonOf(linkText(a)) - seasonOf(linkText(b)) || episodeOf(linkText(a)) - episodeOf(linkText(b)));
};
/* A clean print before a camera one: WEB-DL, HDRip, BluRay ahead of PreDVD. */
const CAM_BLOCK = /pre-?dvd|pre-?hd|hdtc|hdts|hdcam|dvdscr|\bcam\b/i;
const blockIsCam = (b) => CAM_BLOCK.test(`${b?.quality || ""} ${(b?.links || []).map(linkText).join(" ")}`);
const sortDownloadBlocks = (blocks) => {
  if (!Array.isArray(blocks)) return [];
  if (blocks.length < 2) return blocks;
  if (!blocks.some((b) => seasonOf(b.quality))) {
    return blocks.map((b, i) => ({ b, i }))
      .sort((x, y) => Number(blockIsCam(x.b)) - Number(blockIsCam(y.b)) || x.i - y.i)
      .map(({ b }) => b);
  }
  const firstEp = (b) => Math.min(...(b.links || []).map((l) => episodeOf(linkText(l)) || Infinity));
  return blocks.map((b, i) => ({ b, i }))
    .sort((x, y) => seasonOf(x.b.quality) - seasonOf(y.b.quality) || firstEp(x.b) - firstEp(y.b) || x.i - y.i)
    .map(({ b }) => b);
};

/* Servers that play in someone else's embedded player — what the corner
   switcher offers once our own player has handed over. */
const EMBED_IDS = new Set(["imdb_reader", "embed", "mirchi", "modiplay", "vidify", "videasy", "vidup", "tmdb", "2embed", "vidrift"]);

/* ===== Group episodes by season ===== */
const groupEpisodesBySeason = (episodes) => {
  if (!Array.isArray(episodes) || episodes.length === 0) return {};
  return episodes.reduce((acc, ep, globalIndex) => {
    const sNum = ep?.season ? Number(ep.season) : (ep.season_number || 1);
    const key = `S${sNum}`;
    if (!acc[key]) acc[key] = { name: `Season ${sNum}`, episodes: [], counter: 0 };
    acc[key].counter += 1;
    acc[key].episodes.push({
      ...ep,
      season: sNum,
      globalIndex,
      episodeNumberInSeason: ep.episodeNumberInSeason || ep.episode || ep.episode_number || acc[key].counter,
    });
    return acc;
  }, {});
};

/* ===== Toggle ===== */
const Toggle = ({ checked, onChange }) => (
  <button
    onClick={() => onChange(!checked)}
    aria-pressed={checked}
    className={`relative inline-flex h-7 w-12 sm:h-6 sm:w-11 items-center rounded-full transition-all duration-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 touch-manipulation
      ${checked ? "bg-blue-500 shadow-[0_0_12px_rgba(59,130,246,0.5)]" : "bg-gray-800 border border-white/10"}`}
  >
    <span className={`inline-block h-5 w-5 sm:h-4 sm:w-4 transform rounded-full shadow-md transition-all duration-300
      ${checked ? "translate-x-6 bg-white" : "translate-x-1 bg-gray-500"}`} />
  </button>
);

/* ===== Server Badge ===== */
const COLOR = {
  imdb_reader: { glow: "rgba(234,179,8,0.3)", bg: "from-yellow-500/10 to-yellow-600/5", border: "border-yellow-500/30", text: "text-yellow-400", dot: "bg-yellow-400" },
  embed: { glow: "rgba(99,102,241,0.3)", bg: "from-indigo-500/10 to-indigo-600/5", border: "border-indigo-500/30", text: "text-indigo-400", dot: "bg-indigo-400" },
  mirchi: { glow: "rgba(244,63,94,0.3)", bg: "from-rose-500/10 to-rose-600/5", border: "border-rose-500/30", text: "text-rose-400", dot: "bg-rose-400" },
  vidify: { glow: "rgba(168,85,247,0.3)", bg: "from-purple-500/10 to-purple-600/5", border: "border-purple-500/30", text: "text-purple-400", dot: "bg-purple-400" },
  videasy: { glow: "rgba(59,130,246,0.3)", bg: "from-blue-500/10 to-blue-600/5", border: "border-blue-500/30", text: "text-blue-400", dot: "bg-blue-400" },
  vidup: { glow: "rgba(6,182,212,0.3)", bg: "from-cyan-500/10 to-cyan-600/5", border: "border-cyan-500/30", text: "text-cyan-400", dot: "bg-cyan-400" },
  tmdb: { glow: "rgba(59,130,246,0.3)", bg: "from-blue-500/10 to-blue-600/5", border: "border-blue-500/30", text: "text-blue-400", dot: "bg-blue-400" },
  "2embed": { glow: "rgba(249,115,22,0.3)", bg: "from-orange-500/10 to-orange-600/5", border: "border-orange-500/30", text: "text-orange-400", dot: "bg-orange-400" },
  modiplay: { glow: "rgba(236,72,153,0.3)", bg: "from-pink-500/10 to-pink-600/5", border: "border-pink-500/30", text: "text-pink-400", dot: "bg-pink-400" },
  vidrift: { glow: "rgba(16,185,129,0.3)", bg: "from-emerald-500/10 to-emerald-600/5", border: "border-emerald-500/30", text: "text-emerald-400", dot: "bg-emerald-400" },
  hdplay4u: { glow: "rgba(245,158,11,0.3)", bg: "from-amber-500/10 to-amber-600/5", border: "border-amber-500/30", text: "text-amber-400", dot: "bg-amber-400" },
  hls: { glow: "rgba(34,197,94,0.3)", bg: "from-green-500/10 to-green-600/5", border: "border-green-500/30", text: "text-green-400", dot: "bg-green-400" },
};

const ServerBadge = ({ server, isActive, onClick, compact = false }) => {
  const c = COLOR[server.id] || COLOR.videasy;
  if (compact) return (
    <button onClick={onClick}
      className={`relative flex items-center gap-2 px-3.5 py-2.5 sm:px-3 sm:py-2 rounded-lg text-xs font-bold uppercase tracking-wider
        transition-all duration-200 border min-h-[44px] touch-manipulation active:scale-95
        ${isActive ? `bg-gradient-to-br ${c.bg} ${c.border} ${c.text}` : "bg-white/[0.03] border-white/5 text-gray-500 hover:text-gray-300 hover:border-white/10"}`}
      style={isActive ? { boxShadow: `0 0 20px ${c.glow}` } : {}}>
      <span className={`w-1.5 h-1.5 rounded-full ${isActive ? c.dot : "bg-gray-600"} ${isActive ? "animate-pulse" : ""}`} />
      {server.name}
      {isActive && <span className="text-[9px] opacity-60 ml-1 hidden sm:inline">{server.label}</span>}
    </button>
  );
  return (
    <button onClick={onClick}
      className={`w-full flex items-center gap-3 px-4 py-4 sm:py-3.5 rounded-xl text-left transition-all duration-200 border min-h-[44px] touch-manipulation active:scale-[0.98]
        ${isActive ? `bg-gradient-to-br ${c.bg} ${c.border}` : "bg-white/[0.02] border-white/5 hover:bg-white/5 hover:border-white/10"}`}
      style={isActive ? { boxShadow: `0 0 24px ${c.glow}` } : {}}>
      <div className={`shrink-0 p-2 rounded-lg ${isActive ? `bg-gradient-to-br ${c.bg}` : "bg-white/5"}`}>
        <div className={isActive ? c.text : "text-gray-600"}>{server.icon}</div>
      </div>
      <div className="flex-1 min-w-0">
        <div className={`text-sm font-bold truncate ${isActive ? "text-white" : "text-gray-400"}`}>{server.name}</div>
        <div className={`text-[10px] truncate ${isActive ? c.text : "text-gray-600"}`}>{server.label}</div>
      </div>
      {isActive && <span className={`shrink-0 w-2 h-2 rounded-full ${c.dot} animate-pulse`} />}
    </button>
  );
};

/* ===== Server color classes for grid ===== */
const SRV_COLOR = {
  mx: "text-green-400  bg-green-500/10  border-green-500/30  hover:border-green-500/60",
  imdb_reader: "text-yellow-400 bg-yellow-500/10 border-yellow-500/20 hover:border-yellow-500/50",
  embed: "text-indigo-400 bg-indigo-500/10 border-indigo-500/20 hover:border-indigo-500/50",
  mirchi: "text-rose-400   bg-rose-500/10   border-rose-500/20   hover:border-rose-500/50",
  vidify: "text-purple-400 bg-purple-500/10 border-purple-500/20 hover:border-purple-500/50",
  videasy: "text-blue-400   bg-blue-500/10   border-blue-500/20   hover:border-blue-500/50",
  vidup: "text-cyan-400   bg-cyan-500/10   border-cyan-500/20   hover:border-cyan-500/50",
  tmdb: "text-blue-400   bg-blue-500/10   border-blue-500/20   hover:border-blue-500/50",
  "2embed": "text-orange-400 bg-orange-500/10 border-orange-500/20 hover:border-orange-500/50",
  modiplay: "text-pink-400   bg-pink-500/10   border-pink-500/20   hover:border-pink-500/50",
  vidrift:  "text-emerald-400 bg-emerald-500/10 border-emerald-500/20 hover:border-emerald-500/50",
  hdplay4u: "text-amber-400  bg-amber-500/10  border-amber-500/20  hover:border-amber-500/50",
  hls: "text-green-400  bg-green-500/10  border-green-500/20  hover:border-green-500/50",
};

/* ===================================================================
   buildServers — derives available server list from meta
=================================================================== */
// MX Player content worker (search works from any IP). Used to detect whether a
// TMDB/library title also exists on MX so it can be offered as the top server.
const MX_WORKER = "https://silent-scene-b9bb.sanjusanjay0444.workers.dev";
const mxNorm = (s) => (s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const MX_STOP = new Set(["the", "a", "an", "of", "and", "in", "on", "to", "is", "hindi", "tamil", "telugu", "kannada", "malayalam", "season", "part"]);
const mxToks = (s) => (s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter((w) => w.length > 1 && !MX_STOP.has(w));
// Distinctive-token overlap ratio (0..1) between two titles.
const mxScore = (a, b) => {
  const A = new Set(mxToks(a)), B = new Set(mxToks(b));
  if (!A.size || !B.size) return 0;
  let shared = 0; A.forEach((t) => { if (B.has(t)) shared++; });
  return shared / Math.min(A.size, B.size);
};
// Find the MX match for a title → { webUrl, id, type }. Uses id (some items omit
// webUrl) and fuzzy token matching (MX often retitles, e.g. "Story" vs "Mystery").
const lookupMx = async (title, isTV) => {
  if (!title) return null;
  try {
    // Strip punctuation from the query — MX's search returns only trailers/junk for
    // titles with ":" etc. ("Bhay: The Gaurav Tiwari Story" → nothing; cleaned → the show).
    const query = title.replace(/[^a-zA-Z0-9\s]+/g, " ").replace(/\s+/g, " ").trim();
    const r = await fetch(`${MX_WORKER}/?search=${encodeURIComponent(query)}`);
    const d = await r.json();
    const items = (d?.sections || []).flatMap((s) => s.items || [])
      .filter((it) => it && it.title && it.id && (it.type === "movie" || it.type === "tvshow")); // no trailers/shorts
    const want = mxNorm(title);
    const wantToks = new Set(mxToks(title));
    // 1) Exact normalized title, preferring the right kind.
    let pick = items.find((it) => mxNorm(it.title) === want && (it.type === "tvshow") === !!isTV)
      || items.find((it) => mxNorm(it.title) === want);
    // 2) Fuzzy across ALL kinds (kind is only a tie-breaker, so a momentarily-wrong
    //    isTV can't hide the match). Needs ≥2 shared distinctive tokens + ≥0.6 ratio,
    //    so "Story"/"Mystery" match but unrelated titles don't.
    if (!pick) {
      const scored = items
        .map((it) => ({
          it,
          s: mxScore(title, it.title),
          shared: mxToks(it.title).filter((t) => wantToks.has(t)).length,
          kind: (it.type === "tvshow") === !!isTV ? 1 : 0,
        }))
        .filter((x) => x.s >= 0.6 && (x.shared >= 2 || (wantToks.size <= 1 && x.s === 1)))
        .sort((a, b) => b.kind - a.kind || b.s - a.s || b.shared - a.shared);
      if (scored[0]) pick = scored[0].it;
    }
    return pick ? { webUrl: pick.webUrl || null, id: pick.id, type: pick.type } : null;
  } catch (e) { return null; }
};

/* Server order is deliberate — the list is what the user sees AND what plays by
   default (index 0 becomes the active server):
     1. AnchorHD    — our own stream, when we host this title
     2. Multi Audio — our uploaded mirror, the next best thing we control
     3. VidRift     — first of the third-party servers (free, no key, TMDB id)
     4. everything else
   So a title we host never opens on a third-party embed, and a title we don't
   host opens on VidRift. */
const buildServers = (meta, eps = []) => {
  /* WHILE IT IS ON AIR, a nightly telecast goes out on our own feed and nowhere
     else — no third-party server carries it, so listing them would hand the
     viewer a row of dead ends. AnchorHD is then the whole menu.

     Outside the window it is an ordinary title again: the episodes already
     aired are on Drive and play from their download links, so the normal server
     list applies. Gating this on "is a live show" rather than "is live now"
     left the page showing a live-only player all day, with the episodes and
     downloads unreachable. */
  if (isLiveNow(meta)) {
    return [{ id: "ourhls", name: "AnchorHD", label: "Live · Our CDN", icon: <Video size={14} /> }];
  }
  const srv = [];
  // Our own R2 HLS — highest priority when present (multi-audio, our CDN).
  // A title we do not host still gets AnchorHD when it has a TMDB id: the
  // StreamX player resolves that id itself (our CDN first, then its own
  // sources), so the viewer stays in our player instead of someone's embed.
  if (meta.hls_url || isDirectMediaUrl(meta.video_url) || eps.some(e => e.direct_url || e.hls_url)) srv.push({ id: "ourhls", name: "AnchorHD", label: "Multi-Audio · Our CDN", icon: <Video size={14} /> });
  else if (meta.tmdb_id) srv.push({ id: "ourhls", name: "AnchorHD", label: "Our Player", icon: <Video size={14} /> });
  /* MoviBox's own player, framed, with our language row on top: the video
     comes from their CDN to the viewer and not through us (MoviboxFrame).
     Hidden: their page carries scam ads (a fake "not a robot" check, betting
     banners) drawn over the video, and the ad strip above their player
     changes height, so the crop to just the player drifts. Turn it back on
     with VITE_ANCHOR_MB=1. */
  if (meta.tmdb_id && import.meta.env.VITE_ANCHOR_MB === "1")
    srv.push({ id: "movibox", name: "AnchorMB", label: "Every Language", icon: <Languages size={14} /> });
  /* 1TamilMV's language posts, straight from its CDN in our player. MKV, so
     not offered where the browser cannot play one (Safari, iPhone). */
  if (meta.tmdb_id && canPlayMkv())
    srv.push({ id: "tamilmv", name: "AnchorTMV", label: "Language Posts", icon: <Languages size={14} /> });
  if (meta.tmdb_id || meta.imdb_id)
    srv.push({ id: "hdplay4u", name: "HDPlay4u", label: "Multi-Lang · 4K", icon: <Languages size={14} /> });
  // Our uploaded embed mirror — ahead of every third-party server.
  if (meta.html_code || eps.some(e => e.html))
    srv.push({ id: "embed", name: "Multi Audio", label: "Backup Node", icon: <Languages size={14} /> })

  if (meta.tmdb_id)
    srv.push({ id: "mirchi", name: "Mirchi", label: "Hindi Audio", icon: <Languages size={14} /> });
  // VidRift — free TMDB embed, no key needed; default fallback when AnchorHD finds nothing
  if (meta.tmdb_id)
    srv.push({ id: "vidrift", name: "VidRift", label: "Free · Multi-Server", icon: <Globe size={14} /> });
  // Always include Omega — at play-time we fall back to tmdb_id if imdb_id is absent
  srv.push({ id: "imdb_reader", name: "Omega", label: "Direct Stream", icon: <Cpu size={14} /> });
  if (meta.tmdb_id)
    srv.push({ id: "modiplay", name: "Nova", label: "HD Embed", icon: <MonitorPlay size={14} /> });
  // MX Player after ours — a real free HD stream, but still someone else's.
  if (meta.mx_web_url || meta.mx_id) srv.push({ id: "mx", name: "MX Player", label: "Free HD", icon: <Zap size={14} /> });
  if (meta.tmdb_id) {
    srv.push({ id: "vidify", name: "Vidify", label: "Premium", icon: <Zap size={14} /> });
    srv.push({ id: "videasy", name: "VidEasy", label: "Simple", icon: <Globe size={14} /> });
  }
  srv.push(
    { id: "vidup", name: "VidUp", label: "High Quality", icon: <Monitor size={14} /> },
    { id: "tmdb", name: "Alpha", label: "Auto Select", icon: <MonitorPlay size={14} /> },
    { id: "2embed", name: "Prime", label: "Global CDN", icon: <Globe size={14} /> }
  );
  if (meta.video_url || eps.some(e => e.direct_url))
    srv.push({ id: "hls", name: "Direct", label: "HLS Stream", icon: <Video size={14} /> });
  return srv;
};

/* The audio languages live on the `movies` table as a text[] of names — there
   is no such column on watch_html, so a row has to be looked up by slug, or by
   the title when the two tables slugged the same title differently. */
const fetchLangs = async (slug, title) => {
  const take = (r) => (Array.isArray(r?.language) ? r.language.filter(Boolean) : []);
  try {
    if (slug) {
      const { data } = await supabase.from("movies").select("language").eq("slug", slug).limit(1);
      const got = take(data && data[0]);
      if (got.length) return got;
    }
    if (title) {
      const { data } = await supabase.from("movies").select("language").eq("title", title).limit(1);
      return take(data && data[0]);
    }
  } catch { /* the languages are decoration — never fail the page over them */ }
  return [];
};

/* ===================================================================
   attachLocalHls — when we arrive with router state (a TMDB pick, a search
   result, the header's detail sheet), find whether we've ALSO uploaded this
   title, and return the row so OUR servers — AnchorHD and Multi Audio — show
   up alongside the third-party ones.
   Match order: exact slug → exact tmdb_id → fuzzy title (+ year).
=================================================================== */
const localNorm = (s) => (s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const LOCAL_COLS = "slug,title,tmdb_id,title_logo,hls_url,video_url,html_code,episodes,download_links";
/* Any of these makes a row worth attaching: our own HLS, a direct file, the
   uploaded embed (which is what "Multi Audio" plays), per-episode stream links —
   or downloads. An embed-only row used to be discarded here, which is why Multi
   Audio went missing for titles we had definitely uploaded; a DOWNLOAD-only row
   was discarded for the same reason, which is why a title opened from global
   search showed none of the downloads it plainly has. */
const localUsableRow = (r) => !!(r && (r.hls_url || r.video_url || r.html_code ||
  (Array.isArray(r.episodes) && r.episodes.length) ||
  (Array.isArray(r.download_links) && r.download_links.length)));

const attachLocalHls = async (m) => {
  /* A row tagged with a different TMDB id is a different title, however close
     its name — "Prince of Mollywood" (a series) is not "Prince" (a film), and
     attaching it gave the film that series' 16 episodes. */
  const otherTitle = (r) => !!(m.tmdb_id && r?.tmdb_id && String(r.tmdb_id) !== String(m.tmdb_id));
  const localUsable = (r) => localUsableRow(r) && !otherTitle(r);
  try {
    /* 1) exact slug — what our own rows arrive under, and the only match that
          works for an upload carrying no tmdb_id. */
    if (m.slug) {
      const { data } = await supabase.from("watch_html")
        .select(LOCAL_COLS).eq("slug", m.slug).limit(1);
      if (localUsable(data && data[0])) return data[0];
    }
    // 2) exact tmdb_id — reliable when the watch_html row is tagged with one.
    if (m.tmdb_id) {
      const { data } = await supabase.from("watch_html")
        .select(LOCAL_COLS).eq("tmdb_id", String(m.tmdb_id)).limit(1);
      if (localUsable(data && data[0])) return data[0];
    }
    /* 3) fuzzy title across every row that carries a stream of any kind.
          Note there is no `year` column on watch_html — selecting one made this
          query 400 and quietly return nothing, so this branch never actually
          ran. The year agreement boost below reads whatever the row carries and
          is simply skipped when it carries none. */
    const { data: rows } = await supabase.from("watch_html")
      .select(LOCAL_COLS)
      .or("hls_url.not.is.null,html_code.not.is.null,video_url.not.is.null,download_links.not.is.null")
      .limit(500);
    if (!rows || !rows.length) return null;
    const STOP = new Set(["the", "and", "of", "a", "an", "in", "on", "to", "is", "hindi", "tamil", "telugu", "kannada", "malayalam", "english", "season", "part", "movie", "full", "hd", "www"]);
    const toks = (t) => localNorm(t).split(" ").filter((w) => w.length > 2 && !STOP.has(w));
    const wantToks = new Set(toks(m.title));
    if (!wantToks.size) return null;
    const wantYear = m.year ? String(m.year) : null;
    let best = null, bestScore = 0, bestShared = 0;
    for (const r of rows) {
      if (otherTitle(r)) continue;
      const rToks = new Set(toks(r.title));
      if (!rToks.size) continue;
      let shared = 0; wantToks.forEach((t) => { if (rToks.has(t)) shared++; });
      if (!shared) continue;
      /* A one-word title must be the row's whole title, not one word of it. */
      if (wantToks.size === 1 && rToks.size !== 1) continue;
      let score = shared / Math.min(wantToks.size, rToks.size);
      if (wantYear && r.year && String(r.year) === wantYear) score += 0.15;   // year agreement boost
      if (score > bestScore) { bestScore = score; best = r; bestShared = shared; }
    }
    // Solid overlap AND ≥2 distinctive shared tokens (or a genuine single-word title)
    return (bestScore >= 0.6 && (bestShared >= 2 || wantToks.size === 1)) ? best : null;
  } catch { return null; }
};

/* ===== A /watch/<slug> we hold nothing for, found on TMDB =====
   The slug is the title ("prince", "the-family-man"), perhaps with its year
   ("prince-2022"). It is searched as a film and as a series, and only a
   title whose own slug is this one is taken — never merely the top hit.
   Several titles can share a name: the year in the slug decides; without
   one, an Indian-language title first (this site's audience), then one
   people have actually voted on, then the newest. Returns router-state for Branch A, or null. */
const INDIAN_LANGS = new Set(["ta", "te", "hi", "ml", "kn", "bn", "mr", "pa", "gu", "or", "ur"]);
const slugOf = (t) => String(t || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
  .replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const slugState = (h, routeSlug) => ({
  id: h.tmdb_id || h.id, tmdb_id: h.tmdb_id || h.id, source: "tmdb", isTmdbOnly: true,
  slug: routeSlug, title: h.title, content_type: h.content_type === "tv" ? "tv" : "movie",
  poster: h.poster_url || "", cover_poster: h.cover_poster_url || h.poster_url || "",
  year: h.year || "", release_date: h.release_date || "", description: h.description || "",
  genres: h.genres || [], imdb_rating: h.imdb_rating ?? null, title_logo: h.title_logo || null,
});
async function findSlugOnTmdb(backendUrl, routeSlug) {
  if (!backendUrl || !routeSlug) return null;
  /* The backend reads five pages deep (/api/tmdb-slug); a backend without
     that route yet is searched from here, three pages deep. */
  try {
    const r = await fetch(`${backendUrl}/api/tmdb-slug?slug=${encodeURIComponent(routeSlug)}`);
    if (r.ok) {
      const d = await r.json();
      if (d?.success) return d.result ? slugState(d.result, routeSlug) : null;
    }
  } catch { /* fall back to searching here */ }
  const want = routeSlug.toLowerCase().replace(/-{2,}/g, "-");   // older slugs have "---" for " - "
  const ym = want.match(/^(.+?)-((?:19|20)\d{2})$/);
  const base = ym ? ym[1] : routeSlug;
  const year = ym ? ym[2] : "";
  const query = base.replace(/-+/g, " ").trim();
  if (!query) return null;
  /* TMDB lists a search by popularity, not by how exact the name is: the
     Tamil "Prince" (2022) sits on page 2 behind The Little Prince and the
     rest. So three pages of each, not one. */
  const search = (type, page) => fetch(`${backendUrl}/api/tmdb-search?${new URLSearchParams({ query, type, page: String(page) })}`)
    .then((r) => r.json()).then((d) => (d?.success ? d.results || [] : [])).catch(() => []);
  const hits = (await Promise.all(["movie", "tv"].flatMap((t) => [1, 2, 3].map((pg) => search(t, pg))))).flat()
    .filter((h, i, a) => a.findIndex((x) => (x.tmdb_id || x.id) === (h.tmdb_id || h.id) && x.content_type === h.content_type) === i);
  const slugs = (h) => [slugOf(h.title), generateSlug(h.title), String(h.slug || "").replace(/-{2,}/g, "-")];
  const same = (h) => slugs(h).some((x) => x === base || x === want);
  let pool = hits.filter(same);
  /* Nothing named exactly so: a title holding every word of the slug, in
     order, and little else — "kantara-chapter-1" is TMDB's
     "Kantara - A Legend: Chapter 1". */
  if (!pool.length) {
    const words = base.split("-").filter(Boolean);
    const inOrder = (sl) => { let i = 0; for (const w of sl.split("-")) if (w === words[i]) i++; return i === words.length; };
    pool = hits.filter((h) => { const sl = slugOf(h.title); return inOrder(sl) && sl.split("-").length <= words.length + 3; });
  }
  if (year) {
    const ofYear = pool.filter((h) => String(h.year) === year);
    if (ofYear.length) pool = ofYear;
    else if (!pool.length) pool = hits.filter((h) => String(h.year) === year && slugs(h).some((x) => x.startsWith(base)));
  }
  if (!pool.length) return null;
  // A placeholder with no votes (a 2026 Spanish "Prince") never beats a title people have seen.
  const seen = (h) => ((h.vote_count || 0) >= 5 ? 1 : 0);
  pool.sort((a, b) =>
    (INDIAN_LANGS.has(b.original_language) - INDIAN_LANGS.has(a.original_language))
    || seen(b) - seen(a)
    || (Number(b.year) || 0) - (Number(a.year) || 0)
    || (b.vote_count || 0) - (a.vote_count || 0));
  return slugState(pool[0], routeSlug);
}

/* ===================================================================
   WatchHtmlPage
=================================================================== */
const WatchHtmlPage = () => {
  const { slug: routeSlug } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { backendUrl, movies, isAdmin: isSiteAdmin } = useContext(AppContext);
  /* The site has two sign-ins — its own and Supabase's (Google) — and the
     admin may be in with either, as the home page already allows. */
  const [supabaseEmail, setSupabaseEmail] = useState("");
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSupabaseEmail(data?.session?.user?.email || "")).catch(() => { });
  }, []);
  const isAdmin = isSiteAdmin || supabaseEmail.toLowerCase() === "sanjusanjay0444@gmail.com";

  const [loading, setLoading] = useState(true);
  const [movieMeta, setMovieMeta] = useState(null);
  const [showDownloads, setShowDownloads] = useState(false);
  const [showCamShots, setShowCamShots] = useState(false);
  // Opened from an episode's own button: { season, ep } — that episode's links only.
  const [downloadEp, setDownloadEp] = useState(null);
  // Hold the page still behind the downloads dialog, so only the dialog scrolls.
  useEffect(() => {
    if (!showDownloads) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [showDownloads]);
  const [heroMuted, setHeroMuted] = useState(true);
  const [heroTrailerOn, setHeroTrailerOn] = useState(true);
  const [heroTrailerReady, setHeroTrailerReady] = useState(false);
  const [heroTrailerFailed, setHeroTrailerFailed] = useState(false);
  const [heroHover, setHeroHover] = useState(false);
  const heroRef = useRef(null);
  const heroVideoRef = useRef(null);
  const [isTvUa, setIsTvUa] = useState(() => isTvDevice());
  useEffect(() => {
    const sync = () => setIsTvUa(isTvDevice());
    window.addEventListener(TV_MODE_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(TV_MODE_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  const blurFineClass = isTvUa ? "" : "pointer-fine:backdrop-blur-sm";
  const [isPhoneServerLayout, setIsPhoneServerLayout] = useState(() => {
    if (typeof window === "undefined" || !window.matchMedia) return true;
    return window.matchMedia("(max-width: 639px), (pointer: coarse) and (max-height: 500px)").matches;
  });
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(max-width: 639px), (pointer: coarse) and (max-height: 500px)");
    const sync = () => setIsPhoneServerLayout(mq.matches);
    sync();
    mq.addEventListener?.("change", sync);
    return () => mq.removeEventListener?.("change", sync);
  }, []);
  /* The top bar stays transparent over the full-bleed hero with only a soft top
     gradient, and fades in a dark surface once the page scrolls past 40px. */
  const [headerSolid, setHeaderSolid] = useState(false);
  useEffect(() => {
    const onScroll = () => setHeaderSolid(window.scrollY > 40);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  // A telecast on air plays its channel in the Live TV player: { title, src, poster }.
  const [liveChannel, setLiveChannel] = useState(null);
  /* The same chrome-free trailer every other surface plays — a bare MP4, so it
     sits behind the text with no player furniture of its own. It arrives a
     moment after the art does, and fades in rather than cutting. */
  const { trailerMp4: heroTrailer } = useMp4Trailer(movieMeta);

  // Respect prefers-reduced-motion and Data Saver (navigator.connection.saveData):
  // under either, keep only the static backdrop without autoplaying trailer video.
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() => {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });
  const [saveData, setSaveData] = useState(() => {
    if (typeof navigator === "undefined") return false;
    return Boolean(navigator.connection?.saveData);
  });
  const [heroInView, setHeroInView] = useState(true);
  const [tabVisible, setTabVisible] = useState(() => (typeof document === "undefined" ? true : !document.hidden));

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const syncMotion = () => setPrefersReducedMotion(mq.matches);
    syncMotion();
    mq.addEventListener?.("change", syncMotion);
    return () => mq.removeEventListener?.("change", syncMotion);
  }, []);

  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.connection) return;
    const conn = navigator.connection;
    const syncConn = () => setSaveData(Boolean(conn.saveData));
    syncConn();
    conn.addEventListener?.("change", syncConn);
    return () => conn.removeEventListener?.("change", syncConn);
  }, []);

  useEffect(() => {
    setHeroTrailerReady(false);
    setHeroTrailerFailed(false);
  }, [heroTrailer]);

  useEffect(() => {
    const el = heroRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]) setHeroInView(entries[0].isIntersecting);
      },
      { threshold: 0.1 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [movieMeta?.slug]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const onVis = () => setTabVisible(!document.hidden);
    onVis();
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  const allowTrailerAutoplay = !prefersReducedMotion && !saveData;

  /* Once the trailer is really running, the words step out of its way: the
     line of facts and the description fade down, the title stays, and the
     buttons stay. On desktop, hovering the title logo brings them back; on
     touch devices there is no hover transition when tapping Watch Now. */
  const heroPlaying = Boolean(heroTrailer && allowTrailerAutoplay && !heroTrailerFailed && heroTrailerOn && heroTrailerReady);
  const heroQuiet = heroPlaying && !heroHover;
  const [tmdbMeta, setTmdbMeta] = useState(null);
  /* Suggestions for the paused/desktop overlay: our library first (shared
     genres, same language), topped up with TMDB. Same source the mobile
     detail sheet uses, so the two stay consistent. */
  const recommendations = useRecommendations(movieMeta, movies, tmdbMeta, 12);
  const [episodes, setEpisodes] = useState([]);
  const [availableServers, setAvailableServers] = useState([]);
  /* The admin's order for this title's servers (ids), saved on the backend
     by page address. The page shows them in it, and Watch Now starts with the
     first the title has. Servers it does not name keep their place after. */
  const [serverOrder, setServerOrder] = useState([]);
  const pickedServerRef = useRef(false);   // the viewer chose one: the order no longer moves it
  const lastPlayedServerRef = useRef("");  // remembers which server played in this title for Resume
  useEffect(() => {
    setServerOrder([]); pickedServerRef.current = false;
    if (!routeSlug || !backendUrl) return;
    let alive = true;
    fetch(`${backendUrl}/api/server-order/${encodeURIComponent(routeSlug)}`)
      .then((r) => r.json()).then((d) => { if (alive && Array.isArray(d?.order)) setServerOrder(d.order); })
      .catch(() => { });
    return () => { alive = false; };
  }, [routeSlug, backendUrl]);
  const orderedServers = useMemo(() => {
    if (!serverOrder.length) return availableServers;
    const rank = (s) => { const i = serverOrder.indexOf(s.id); return i < 0 ? 1000 : i; };
    return availableServers.map((s, i) => ({ s, i })).sort((a, b) => rank(a.s) - rank(b.s) || a.i - b.i).map((x) => x.s);
  }, [availableServers, serverOrder]);
  // Until the viewer picks one, the active server is the first in the order.
  useEffect(() => {
    if (!serverOrder.length || pickedServerRef.current || !orderedServers.length) return;
    setActiveServer(orderedServers[0]);
  }, [orderedServers, serverOrder]);   // eslint-disable-line react-hooks/exhaustive-deps

  /* ── The admin's arranging: drag (or ◀ ▶ on a phone), then save. ── */
  const [arranging, setArranging] = useState(null);   // ids being arranged, or null
  const [touchDragId, setTouchDragId] = useState(null);
  const [orderNote, setOrderNote] = useState("");
  const dragIdRef = useRef(null);
  const moveServer = (id, toIndex) => setArranging((list) => {
    if (!list) return list;
    const from = list.indexOf(id);
    if (from < 0 || toIndex < 0 || toIndex >= list.length) return list;
    const next = list.slice(); next.splice(from, 1); next.splice(toIndex, 0, id);
    return next;
  });
  const saveServerOrder = async (reset = false) => {
    // Whichever sign-in the admin used: Supabase's session, else the site's own token.
    const { data: sess } = await supabase.auth.getSession().catch(() => ({ data: null }));
    const token = sess?.session?.access_token || (() => { try { return localStorage.getItem("token") || ""; } catch { return ""; } })();
    setOrderNote("Saving…");
    try {
      const r = await fetch(`${backendUrl}/api/server-order/${encodeURIComponent(routeSlug)}`, {
        // No cookies: the sign-in goes as the Bearer token, and the backend answers
        // this route with "*", which a request carrying credentials is refused.
        method: reset ? "DELETE" : "PUT",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: reset ? undefined : JSON.stringify({ order: arranging }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) throw new Error(d.message || `HTTP ${r.status}`);
      setServerOrder(d.order || []);
      pickedServerRef.current = false;
      setArranging(null);
      setOrderNote(reset ? "Back to the default order" : "Order saved for this title");
    } catch (e) { setOrderNote(`Not saved: ${e.message}`); }
    setTimeout(() => setOrderNote(""), 4000);
  };
  const [activeServer, setActiveServer] = useState(null);
  const [embedMenu, setEmbedMenu] = useState(false);
  /* This title's saved progress, for the Resume button. Read again whenever
     the player closes (it saves as it plays) and when the tab comes back, so
     coming back from watching shows Resume at once — not Watch Now. */
  const [progressRec, setProgressRec] = useState(null);
  const [listed, setListed] = useState(false);
  const [activeSeason, setActiveSeason] = useState("S1");
  const [openDropdown, setOpenDropdown] = useState(null);
  // Episode list tools: a search, oldest/newest first, and list or grid —
  // the view remembered per viewer.
  const [epQuery, setEpQuery] = useState("");
  const [epSortDesc, setEpSortDesc] = useState(false);
  const [epView, setEpViewState] = useState(() => { try { return localStorage.getItem("ep_view") === "grid" ? "grid" : "list"; } catch { return "list"; } });
  const setEpView = (v) => { setEpViewState(v); try { localStorage.setItem("ep_view", v); } catch { /* private window */ } };
  const [imgLoaded, setImgLoaded] = useState(false);

  const [showOverlay, setShowOverlay] = useState(false);
  const progressSlug = movieMeta?.slug || routeSlug;
  useEffect(() => {
    const read = () => { setProgressRec(readOne(progressSlug)); setListed(inWatchlist(progressSlug)); };
    read();
    const onVis = () => { if (!document.hidden) read(); };
    window.addEventListener("focus", read);
    window.addEventListener("watchlist-change", read);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("focus", read);
      window.removeEventListener("watchlist-change", read);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [progressSlug, showOverlay]);
  const [directEntered, setDirectEntered] = useState(() => Boolean(location.state?.autoPlay && !location.state?.fromParty));
  /* While the player is open, the floating In-Page Push ad (index.html) is
     hidden: it sat on the player's corner switcher and controls. */
  useEffect(() => {
    document.body.classList.toggle("player-open", !!showOverlay || directEntered);
    return () => document.body.classList.remove("player-open");
  }, [showOverlay, directEntered]);
  /* Same for the WatchPage hero bottom-right Mute/Pause buttons while the hero
     is on screen; scrolling below the hero restores the slot. */
  useEffect(() => {
    document.body.classList.toggle("hero-in-view", !!heroInView);
    return () => document.body.classList.remove("hero-in-view");
  }, [heroInView]);
  const heroShouldPlay = Boolean(
    heroTrailer && allowTrailerAutoplay && !heroTrailerFailed && heroTrailerOn && heroInView && tabVisible && !showOverlay && !directEntered
  );
  useEffect(() => {
    const vid = heroVideoRef.current;
    if (!vid) return;
    if (heroShouldPlay) {
      const playAttempt = vid.play?.();
      if (playAttempt && typeof playAttempt.catch === "function") {
        playAttempt.catch(() => {});
      }
    } else {
      vid.pause?.();
    }
  }, [heroShouldPlay, heroTrailer]);
  const [finalSource, setFinalSource] = useState(null);
  const [mxResolving, setMxResolving] = useState(false);
  const [resolvingLabel, setResolvingLabel] = useState("");
  const [sourceType, setSourceType] = useState(null);
  const [videoTitle, setVideoTitle] = useState(routeSlug);
  const [currentOverlayEp, setCurrentOverlayEp] = useState(null);
  const [resumeStart, setResumeStart] = useState(0);   // seconds to resume our-HLS playback
  const { items: continueList, save: saveContinueItem, remove: removeContinueItem, refresh: loadContinue } = useContinueWatching();
  const [sessionAudioLang, setSessionAudioLang] = useState("");
  const resumedRef = useRef(false);
  const autoPlayedRef = useRef(false);   // state.autoPlay → open the player once
  const loadedSlugRef = useRef("");
  const party = useWatchParty();
  const joinedPartyRef = useRef("");
  const startedNewPartyRef = useRef(false);
  const [showWatchTogether, setShowWatchTogether] = useState(false);
  const [openPartyInPlayer, setOpenPartyInPlayer] = useState(false);

  const [showSettingsPanel, setShowSettingsPanel] = useState(false);
  const [autoNextEpisode, setAutoNextEpisode] = useState(true);
  const [spoilerProtection, setSpoilerProtection] = useState(true);
  const [activeTab, setActiveTab] = useState("cast");

  const groupedEpisodes = useMemo(() => groupEpisodesBySeason(episodes), [episodes]);
  /* The same episodes, numbered the way the page lists them (season, number
     in season — by position when an upload carries only a label like "EP06"
     — and globalIndex), in their original order. The player gets this list,
     not the raw one: matched against raw rows that carry no number, the
     episode clicked on the page was never found, and the player fell back to
     the first one — S1 E1 whatever was playing. */
  const numberedEpisodes = useMemo(
    () => Object.values(groupedEpisodes).flatMap((g) => g.episodes).sort((a, b) => a.globalIndex - b.globalIndex),
    [groupedEpisodes]);

  // Ticks every 20s so the live pill and its CTA flip themselves at 9:30 and
  // again at 10:30 without the viewer reloading the page.
  const liveClock = useLiveClock();

  /* The server list is built once, when the title loads. A page left open
     across 9:30 would therefore keep the menu it started with — the live-only
     one before the telecast, or the ordinary one after it had begun. Rebuild it
     the moment the show goes on or off air, and only for a title that has a
     telecast at all, so nothing else pays for this. */
  const onAir = isLiveNow(movieMeta, liveClock);
  useEffect(() => {
    if (!movieMeta || !getLiveShow(movieMeta)) return;
    const srv = buildServers(movieMeta, episodes);
    setAvailableServers(srv);
    setActiveServer((prev) => (prev && srv.some((x) => x.id === prev.id)) ? prev : srv[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onAir]);

  // Index of the currently-playing episode within the flat episodes list (for the
  // in-player episode switcher + auto-next).
  const currentEpIndex = useMemo(() => {
    if (!currentOverlayEp || !numberedEpisodes.length) return 0;
    const g = currentOverlayEp.globalIndex;
    if (g != null && numberedEpisodes[g]) return g;
    const i = numberedEpisodes.findIndex((e) =>
    // As strings: uploaded rows carry "13" where TMDB carries 13.
    (String(e.season || 1) === String(currentOverlayEp.season || 1) &&
      String(e.episodeNumberInSeason || e.episode) === String(currentOverlayEp.episodeNumberInSeason || currentOverlayEp.episode)));
    return i >= 0 ? i : 0;
  }, [numberedEpisodes, currentOverlayEp]);

  // Profile languages (persisted by WatchListPage / ProfileSettings) → the player auto-picks in ranked order.
  const profileLangs = useMemo(() => readProfileLangs(), []);
  const preferredAudioLang = profileLangs[0] || "";
  const savedContinueItem = useMemo(
    () => continueList.find((x) => x.slug === progressSlug) || (progressSlug ? readOne(progressSlug) : null),
    [continueList, progressSlug]
  );
  const resumeAudioLang = sessionAudioLang
    || (savedContinueItem?.multiLang ? savedContinueItem?.audioLang : "")
    || location.state?.resumeAudioLang
    || location.state?.resume?.audioLang
    || "";

  /* Lock body scroll behind the overlay player on mobile so the iframe
     is the only scrollable/interactive surface and nothing shifts under touch */
  useEffect(() => {
    if (showOverlay) {
      const prevOverflow = document.body.style.overflow;
      const prevTouch = document.body.style.touchAction;
      document.body.style.overflow = "hidden";
      document.body.style.touchAction = "none";
      return () => {
        document.body.style.overflow = prevOverflow;
        document.body.style.touchAction = prevTouch;
      };
    }
  }, [showOverlay]);

  /* ── Fresh download links, signed on every visit ──────────────────────────
     A stored entry can carry a `path` instead of a URL: the file sits on R2 and
     Cloudflare serves it against a token that only lasts a day. Signing here,
     on load, means the page always hands out a live link and the bytes never
     touch our own bandwidth. Entries that already carry a plain `url` are left
     exactly as they are. */
  const [signedLinks, setSignedLinks] = useState({});   // path → signed url

  useEffect(() => {
    const paths = (movieMeta?.download_links || [])
      .flatMap(b => b?.links || [])
      .map(l => l?.path)
      .filter(Boolean);
    if (!paths.length || !backendUrl) return;

    let alive = true;
    (async () => {
      /* Signed a few at a time, and published as they arrive.
         A 64-episode season asked for 64 signatures at once and showed nothing
         until the last one landed — so every button on the page waited for the
         slowest request, and on a phone that is the difference between a usable
         page and a dead one. Six lanes keeps it quick without burying the
         backend, and each result enables its own button immediately. */
      const queue = [...new Set(paths)];
      const lane = async () => {
        for (; ;) {
          const path = queue.shift();
          if (!path || !alive) return;
          try {
            const { data } = await axios.get(`${backendUrl}/api/download-link`, {
              params: { path, hours: 24 }, timeout: 15000,
            });
            if (data?.success && alive) setSignedLinks((prev) => ({ ...prev, [path]: data.url }));
          } catch { /* that button falls back to the url it already had */ }
        }
      };
      await Promise.all(Array.from({ length: Math.min(6, queue.length) }, lane));
    })();
    return () => { alive = false; };
  }, [movieMeta?.download_links, backendUrl]);

  /* More download sources: the BollyFlix post for this title, Google Drive
     files only. Looked up with the page, so the download button can appear
     for a title we hold nothing for. Not for a live telecast. */
  const bollyTitle = movieMeta && !isLiveNow(movieMeta) ? (titleForSearch(movieMeta.title || "").name || movieMeta.title || "") : "";
  const bolly = useBollyflix(bollyTitle, movieMeta?.year || titleForSearch(movieMeta?.title || "").year || "");
  // And HDHub4u's, matched by IMDb id where we have it.
  const hdhub = useHdhub(bollyTitle, movieMeta?.year || titleForSearch(movieMeta?.title || "").year || "", bollyTitle ? (movieMeta?.imdb_id || "") : "");
  // And India4Movies', one post per language.
  const i4m = useIndia4movies(bollyTitle, movieMeta?.year || titleForSearch(movieMeta?.title || "").year || "", movieMeta?.content_type === "tv");
  // And 1TamilMV's own files: by TMDB id for a title in the latest releases,
  // by name and year for any other.
  const tmv = useTamilmv(bollyTitle ? movieMeta?.tmdb_id : null, movieMeta?.content_type,
    bollyTitle, movieMeta?.year || titleForSearch(movieMeta?.title || "").year || "");
  /* Collect every known audio language from metadata, downloads and sibling sources
     so Moviesda only triggers when the title strictly carries Tamil alone. */
  const detectedTitleLangs = useMemo(() => {
    const out = [];
    const pushLangs = (arr) => {
      for (const item of arr || []) {
        const clean = String(item || "").trim();
        if (clean && !out.includes(clean)) out.push(clean);
      }
    };
    const rowLangs = Array.isArray(movieMeta?.language)
      ? movieMeta.language
      : String(movieMeta?.language || "").split(/[,/|·+]+/);
    pushLangs(rowLangs);
    pushLangs(Array.isArray(movieMeta?.languages) ? movieMeta.languages : []);
    for (const f of tmv.files || []) pushLangs(releaseLabel(f.name).langs);
    for (const p of i4m.posts || []) pushLangs(String(p.lang || "").split(/[,/|·+&]+/));
    return out;
  }, [movieMeta?.language, movieMeta?.languages, tmv.files, i4m.posts]);
  const titleOrigLang = tmdbMeta?.original_language || movieMeta?.original_language || "";
  const isTamilOnly = isTamilOnlyTitle({ original: titleOrigLang, languages: detectedTitleLangs });
  const moviesdaDl = useMoviesda(bollyTitle, movieMeta?.year || titleForSearch(movieMeta?.title || "").year || "", {
    original: titleOrigLang,
    languages: detectedTitleLangs,
    tv: movieMeta?.content_type === "tv",
    season: downloadEp?.season || 1,
    episode: downloadEp?.ep || 1,
  });
  const hasOwnDownloads = movieMeta?.download_links?.length > 0;
  /* The button is there from the start for any title that is not on air: the
     dialog opens on our own files at once, and the rest load in beneath. */
  const hasDownloads = hasOwnDownloads || !!bollyTitle;
  /* Each outside source is "Server N" in the downloads dialog, numbered in
     the order they show — a source with nothing (for this episode) skipped. */
  const serverNos = (() => {
    let n = 1;
    const moviesdaNo = n; if (moviesdaDl.streams.length) n++;
    const tmvNo = n; if (tmv.files.length) n++;
    const bollyNo = n; if (bolly.files.length) n++;
    const hdhubNo = n;
    const hdEp = hdhub.files.some((f) => f.episode > 0);
    if (hdhub.files.some((f) => !hdEp || (f.episode > 0 && (!downloadEp?.ep || f.episode === downloadEp.ep)))) n++;
    return { moviesda: moviesdaNo, tmv: tmvNo, bolly: bollyNo, hdhub: hdhubNo, i4m: n };
  })();
  const camBundle = useMemo(
    () => bundleCamScreenshots({ tmv, i4m, hdhub, bolly, backendUrl }),
    [tmv, i4m, hdhub, bolly, backendUrl],
  );

  /* ── fetch full TMDB detail (cast + episodes + runtime etc.) ── */
  const fetchFullTmdb = useCallback(async (tmdbId, imdbId, contentType) => {
    if (!backendUrl) return null;
    // Build params — always send whatever identifiers we have
    // Backend now handles tmdbId+contentType directly (no search round-trip)
    const params = {};
    if (imdbId) params.imdbId = imdbId;
    if (tmdbId) params.tmdbId = String(tmdbId);
    if (contentType) params.contentType = contentType;
    if (!imdbId && !tmdbId) return null;
    try {
      const res = await axios.get(`${backendUrl}/api/tmdb-details`, { params });
      if (!res.data?.success) return null;
      const d = res.data.data;
      const cast = d?.cast ?? d?.credits?.cast ?? d?.aggregate_credits?.cast ?? [];

      // Normalize episodes: backend returns { season, episode, title, overview, still_path }
      // Frontend needs: { season, episodeNumberInSeason, title, description, thumbnail }
      const episodes = (d?.episodes || []).map(ep => ({
        season: ep.season || ep.season_number || 1,
        season_number: ep.season || ep.season_number || 1,
        episodeNumberInSeason: ep.episode || ep.episode_number || 1,
        episode: ep.episode || ep.episode_number || 1,
        title: ep.title || ep.name || `Episode ${ep.episode || 1}`,
        name: ep.title || ep.name || "",
        description: ep.overview || ep.description || "",
        thumbnail: ep.still_path
          ? (ep.still_path.startsWith("http")
            ? ep.still_path
            : `https://image.tmdb.org/t/p/w300${ep.still_path}`)
          : null,
        air_date: ep.air_date || null,
        runtime: ep.runtime || null,
      }));

      return { ...d, cast, episodes };
    } catch { return null; }
  }, [backendUrl]);

  /* ── no tmdb_id on the row? find one from the title ──────────────────
     A title added by hand has no ids — Bigg Boss Kannada S13 is one, and every
     TMDB call below is guarded on having an id, so the page showed episodes
     with no stills, no names and no air dates while the mobile sheet showed
     them perfectly. The sheet works because its hook falls back to searching
     TMDB by title; this is that same fallback.

     Searched as /tv when the row looks like a series: a multi-search happily
     returns a same-named film, whose id then has no seasons at all. */
  const resolveTmdbIdByTitle = useCallback(async (rawTitle, looksTV, year) => {
    if (!backendUrl) return null;
    const name = titleForSearch(rawTitle || "").name;
    if (!name) return null;
    try {
      if (looksTV) {
        const { data } = await axios.get(`${backendUrl}/api/tmdb-search`, {
          params: { query: name, type: "tv" }, timeout: 12000,
        });
        const hits = data?.success ? (data.results || []) : [];
        const pick = (year && hits.find((h) => String(h.year) === String(year))) || hits[0];
        if (pick) return String(pick.tmdb_id || pick.id);
      }
      const { data } = await axios.get(`${backendUrl}/api/tmdb-details`, {
        params: { title: name, ...(looksTV ? { contentType: "tv" } : {}) }, timeout: 12000,
      });
      return data?.success && data.data?.tmdb_id ? String(data.data.tmdb_id) : null;
    } catch { return null; }
  }, [backendUrl]);

  /* ── fetch episodes for a TV series via /api/tmdb-episodes ── */
  const fetchTmdbEpisodes = useCallback(async (tmdbId, imdbId) => {
    if (!backendUrl) return [];
    const params = {};
    if (tmdbId) params.tmdbId = String(tmdbId);
    else if (imdbId) params.imdbId = imdbId;
    else return [];
    try {
      const res = await axios.get(`${backendUrl}/api/tmdb-episodes`, { params });
      if (!res.data?.success) return [];
      return res.data.episodes || [];
    } catch { return []; }
  }, [backendUrl]);


  /* ── MX Player: resolve the real stream on the backend, then play it in the
     StreamX iframe. Series go to the dedicated /mx-watch page (all seasons). ── */
  // All MX playback (movies + series) goes through /mx-watch → the native
  // VideoPlayer (hls.js), for one consistent player everywhere.
  const playMx = useCallback(() => {
    if (!movieMeta?.mx_web_url && !movieMeta?.mx_id) return;
    navigate("/mx-watch", { state: { webUrl: movieMeta.mx_web_url, mxId: movieMeta.mx_id, mxType: movieMeta.mx_type, title: movieMeta.title } });
  }, [movieMeta, navigate]);

  /* ── Our own R2 HLS → plays INLINE in the same overlay as every other server
     (via the site's /player.html, which handles HLS + audio tracks), so it's
     one consistent, mobile-fit player — no separate page. ── */
  // Route THIRD-PARTY HLS through our backend CORS proxy (hls.js needs CORS on
  // the manifest + every segment). Our own R2/worker streams already send CORS
  // (and a token), and direct .mp4 plays natively without CORS — so skip those.
  const maybeProxy = useCallback((u) => {
    if (!u || !/^https?:/i.test(u)) return u;
    if (!/\.m3u8($|\?)/i.test(u)) return u;                         // only HLS needs the proxy
    try { if (/1anchormovies|r2\.dev|cloudflarestorage|workers\.dev/i.test(new URL(u).host)) return u; } catch { }
    return `${backendUrl}/api/hls-proxy?url=${encodeURIComponent(u)}`;
  }, [backendUrl]);

  /* ── Resolve a stream link to a playable URL. A full http(s) link plays
     as-is; an R2 path (movies/<slug>/master.m3u8) is signed via the backend. ── */
  /* Signed links are good for a day, so one asked for ahead of time — on page
     load, or for the next episode while this one plays — is reused when it is
     clicked, and asking twice at once shares one request. A failed answer is
     not kept, so the next click asks again. */
  const signedRef = useRef(new Map());   // link → { at, p }
  const resolveStreamLink = useCallback((link) => {
    if (!link) return Promise.resolve(null);
    if (/^https?:/i.test(link)) {
      preconnectMediaOrigin(link);
      if (!isRedirectorDirectUrl(link)) return Promise.resolve(link);
      const hit = signedRef.current.get(link);
      if (hit && Date.now() - hit.at < 30 * 60_000) return hit.p;
      const p = resolveDirectMediaUrl(link, backendUrl).then((resolved) => {
        if (!resolved || resolved === link) signedRef.current.delete(link);
        return resolved || link;
      });
      signedRef.current.set(link, { at: Date.now(), p });
      return p;
    }
    if (/^blob:/i.test(link)) return Promise.resolve(link);
    const hit = signedRef.current.get(link);
    if (hit && Date.now() - hit.at < 12 * 3600e3) return hit.p;
    const p = fetch(`${backendUrl}/api/movie-stream?path=${encodeURIComponent(link)}`)
      .then((r) => r.json())
      .then((j) => (j?.success && j.url ? j.url : null))
      .catch(() => null)
      .then((url) => { if (!url) signedRef.current.delete(link); return url; });
    signedRef.current.set(link, { at: Date.now(), p });
    return p;
  }, [backendUrl]);

  // Play a movie-level stream in our rich VideoPlayer. Accepts either our HLS
  // (m3u8) field or a Direct URL — both go through the same player (m3u8 via
  // hls.js, direct .mp4/.mkv natively). A full http(s)/blob link plays as-is;
  // an R2 path (movies/<slug>/master.m3u8) is signed via the backend.
  /* A direct MKV with several audio tracks: one choice per language in the
     player's menu, through the relay (see mkvLanguages), starting in the
     viewer's language. Returns the URL to play, or null for any other link. */
  const mkvChoices = useCallback(async (url) => {
    if (!isMkvLink(url) || !canPlayMkv()) return null;
    const langs = await mkvLanguages(url, "AnchorHD", "", { original: tmdbMeta?.original_language || movieMeta?.original_language || "" }).catch(() => null);
    if (!langs) return null;
    const prefs = [resumeAudioLang, preferredAudioLang].map((x) => String(x || "").toLowerCase()).filter(Boolean);
    let at = -1;
    for (const want of prefs) {
      at = langs.findIndex((l) => l.lang.toLowerCase().startsWith(want.slice(0, 3)));
      if (at >= 0) break;
    }
    if (at < 0) at = 0;
    tmdbIterRef.current = { key: `mkv:${url}`, items: langs, at };
    setTmdbSources(langs);
    return langs[at].url;
  }, [resumeAudioLang, preferredAudioLang, tmdbMeta?.original_language, movieMeta?.original_language]);

  const playOurHls = useCallback(async (preferLink = null) => {
    const link = preferLink || movieMeta?.hls_url || movieMeta?.video_url;
    if (!link) return;
    const seq = ++playSeqRef.current;
    const stRes = location.state?.resume;
    const stTime = stRes && !stRes.episode && typeof stRes.time === "number" ? (stRes.nextUp ? 0 : stRes.time) : 0;
    setMxResolving(false);
    setResolvingLabel("");
    setResumeStart(getResumeTime(movieMeta.slug || routeSlug) || stTime);   // resume movie
    setFinalSource("");
    setSourceType("hls");
    setVideoTitle(movieMeta.title || routeSlug);
    setShowOverlay(true);
    try {
      const url = await resolveStreamLink(link);   // usually already signed/resolved on page load
      if (seq !== playSeqRef.current) return;
      if (url) {
        preconnectMediaOrigin(url);
        setFinalSource(maybeProxy(url));   // signed m3u8 / direct URL / proxied 3rd-party HLS — start instantly
        if (isMkvLink(url) && canPlayMkv() && canRelayProbeMkv(url)) {
          mkvChoices(url).catch(() => null);
        }
      } else {
        setShowOverlay(false);
        setDirectEntered(false);
      }
    } catch {
      if (seq === playSeqRef.current) {
        setShowOverlay(false);
        setDirectEntered(false);
      }
    }
  }, [movieMeta, routeSlug, location.state?.resume, maybeProxy, resolveStreamLink, mkvChoices]);

  /* ── Play one episode's stream link in our rich VideoPlayer (episode-wise). ── */
  /* Every play request takes a number; an async one that finishes after a
     newer request has started is dropped instead of replacing it. */
  const playSeqRef = useRef(0);
  const playEpisodeStream = useCallback(async (ep) => {
    const link = ep?.direct_url || ep?.hls_url;
    if (!link) return false;
    const seq = ++playSeqRef.current;
    // Resume only if the saved position is for THIS episode; a different episode starts fresh.
    // Read before the wait: the episode on screen keeps saving progress until it is replaced.
    const saved = readOne(movieMeta?.slug || routeSlug);
    const epNo = ep.episodeNumberInSeason || ep.episode || null;
    const sameEp = saved && String(saved.season) === String(ep.season || 1) && String(saved.episode) === String(epNo);
    const stRes = location.state?.resume;
    const sameStateEp = stRes && String(stRes.season || 1) === String(ep.season || 1) && String(stRes.episode) === String(epNo);
    setMxResolving(false);
    setResolvingLabel("");
    setResumeStart(sameEp ? (saved.time || 0) : sameStateEp ? (stRes.nextUp ? 0 : (stRes.time || 0)) : 0);
    setCurrentOverlayEp(ep);
    setFinalSource("");
    setSourceType("hls");               // → the rich VideoPlayer (with episode switcher)
    setVideoTitle(`${movieMeta?.title || routeSlug} — S${ep.season || 1}E${epNo || 1}`);
    setShowOverlay(true);
    const url = await resolveStreamLink(link);
    if (seq !== playSeqRef.current) return false;   // another episode was picked meanwhile
    if (!url) {
      setShowOverlay(false);
      setDirectEntered(false);
      return false;
    }
    preconnectMediaOrigin(url);
    setFinalSource(maybeProxy(url));    // proxy 3rd-party HLS; start direct MKV/MP4 immediately
    if (isMkvLink(url) && canPlayMkv() && canRelayProbeMkv(url)) {
      mkvChoices(url).catch(() => null);
    }
    prefetchRef.current?.(nextEpisodeRef.current?.(ep));   // the next one, ready when it is wanted
    return true;
  }, [resolveStreamLink, movieMeta, routeSlug, maybeProxy, mkvChoices]);

  /* ── AnchorHD by TMDB id, for a title not on our CDN. The stream is found
     the way the StreamX player finds it (our CDN first, then FilmU's sources)
     and played here, so the audio languages, qualities and subtitles come
     straight from its master playlist into our own menus. The remaining
     sources are kept: if this one is refused mid-play, the next takes over. ── */
  /* One search per play: { it, items, at } — the resolver, every stream it
     has found so far, and which of them is on screen. Streams found after the
     first are the viewer's other choices (a source with one stream per
     language, like Bastion, has its languages there), and the fallback when
     one is refused. Per search, not per page: state shared by all of them
     made the search for a newly picked episode give up at once whenever the
     last one was still running. */
  const warmedManifestsRef = useRef(new Set());
  // Pre-warm .m3u8 manifests only (never full binaries/MKVs) so Hls starts from hot edge/backend cache.
  const warmPlaylist = useCallback((url) => {
    if (!url || typeof url !== "string" || warmedManifestsRef.current.has(url)) return;
    try { if (navigator.connection?.saveData) return; } catch { /* ignore */ }
    if (!/\.m3u8(?:[?#]|$)|\/api\/hdplay4u\/(?:proxy|master|playlist)/i.test(url)) return;
    warmedManifestsRef.current.add(url);
    fetch(url, { mode: "cors" }).then((r) => r.text()).catch(() => {});
  }, []);

  const tmdbIterRef = useRef(null);
  const [tmdbSources, setTmdbSources] = useState([]);
  // Pulls the next stream into the list. Callers asking at the same time —
  // the player can report one refusal more than once — share one answer.
  const pullTmdbStream = useCallback((search) => {
    if (!search || search.done) return Promise.resolve(null);
    if (!search.pulling) {
      search.pulling = search.it.next()
        .then(({ value, done }) => {
          if (done || !value) { search.done = true; return null; }
          search.items.push(value);
          if (search.items.length === 1 && value.url) warmPlaylist(value.url);
          return value;
        })
        .catch(() => { search.done = true; return null; })
        .finally(() => { search.pulling = null; });
    }
    return search.pulling;
  }, [warmPlaylist]);
  const nextTmdbStream = useCallback(async () => {
    const search = tmdbIterRef.current;
    if (!search) return null;
    // A search can be reused (see tmdbSearchFor), so streams refused earlier are skipped.
    for (let i = search.at + 1; ; i++) {
      if (!search.items[i]) await pullTmdbStream(search);
      const item = search.items[i];
      if (!item || tmdbIterRef.current !== search) return null;
      if (item.bad) continue;

      // Streams are already scored by manifestScore inside tmdbStreams (score ≥ 0 means valid).
      // Only do a lightweight notice-URL check here to avoid re-fetching the manifest
      // (which adds 15–35s and incorrectly blocks live/chunked HLS streams).
      const isMbItem = Boolean(item.isMoviebox || /^MoviBox\b/i.test(item.name || "") || isMovieboxUrl(item.url));
      if ((!isMbItem || getCachedMovieboxSkipShort()) && isNoticeUrl(item.url)) {
        console.warn('[WatchPage] Blocked notice URL:', item.url);
        item.bad = true;
        continue;
      }

      search.at = i;
      return item;
    }
  }, [pullTmdbStream]);

  /* Searches are kept, per title or episode, for half an hour: going back
     to an episode does not search FilmU again, and an episode fetched ahead
     of time — the next one, while this one plays — is ready when it is
     clicked. A search that found nothing is not kept. */
  const tmdbCacheRef = useRef(new Map());   // "tmdb:SxE" → search
  const tmdbSearchFor = useCallback((ep, kind = "anchor") => {
    const TV = movieMeta.content_type === "tv" || episodes.length > 0 || !!ep;
    const s = ep?.season || 1, e = ep?.episodeNumberInSeason || ep?.episode || 1;
    const key = `${kind}:${movieMeta.tmdb_id || movieMeta.imdb_id || routeSlug}:${TV ? `${s}x${e}` : "movie"}:${isTamilOnly ? "ta" : "all"}`;
    const hit = tmdbCacheRef.current.get(key);
    if (hit && Date.now() - hit.created < 8 * 60e3 && !(hit.done && !hit.items.some((x) => !x.bad))) return hit;
    const streamFns = { movibox: moviboxStreams, tamilmv: tamilmvStreams, hdplay4u: hdplay4uStreams };
    const streamFn = streamFns[kind] || tmdbStreams;
    const search = {
      key, items: [], at: -1, created: Date.now(),
      it: streamFn({
        tmdbId: movieMeta.tmdb_id, imdbId: movieMeta.imdb_id || "",
        type: TV ? "tv" : "movie", season: s, episode: e,
        // FilmU's scrapers match on the bare name and year, not our display title.
        title: titleForSearch(movieMeta.title || "").name || movieMeta.title || "",
        year: movieMeta.year || titleForSearch(movieMeta.title || "").year || "",
        // The title's own language: a multi-audio file names that track "(original)" and lists it first.
        original: titleOrigLang,
        languages: detectedTitleLangs,
        backendUrl,
      }),
    };
    tmdbCacheRef.current.set(key, search);
    return search;
  }, [movieMeta, episodes, backendUrl, titleOrigLang, detectedTitleLangs, isTamilOnly, routeSlug]);
  // The viewer picked one from the player's Sources menu.
  const selectTmdbSource = useCallback((src, atSeconds) => {
    const search = tmdbIterRef.current;
    const i = search ? search.items.findIndex(x => x.url === src?.url) : -1;
    if (i < 0) return;
    // Streams in the list were already scored ≥ 0 by tmdbStreams — just check notice URL
    const isMbSrc = Boolean(src?.isMoviebox || /^MoviBox\b/i.test(src?.name || "") || isMovieboxUrl(src?.url));
    if ((!isMbSrc || getCachedMovieboxSkipShort()) && isNoticeUrl(src?.url)) {
      search.items[i].bad = true;
      toast.warn("Selected source is invalid");
      return;
    }
    search.at = i;
    setResumeStart(atSeconds || 0);
    setFinalSource(search.items[i].url);
  }, []);

  const playAnchorTmdb = useCallback(async (ep, kind = "anchor") => {
    const who = kind === "movibox" ? "AnchorMB" : kind === "tamilmv" ? "AnchorTMV" : kind === "hdplay4u" ? "HDPlay4u" : "AnchorHD";
    const TV = movieMeta.content_type === "tv" || episodes.length > 0 || !!ep;
    const s = ep?.season || 1, e = ep?.episodeNumberInSeason || ep?.episode || 1;
    const seq = ++playSeqRef.current;
    /* The resume point is read now, and the episode only becomes "current"
       once its stream is in hand. The episode on screen keeps playing — and
       saving its progress — while this one is searched for; marking the new
       one current first filed the old one's position under it, and the new
       episode then opened at that time. */
    const slug = movieMeta.slug || routeSlug;
    const saved = readOne(slug);
    const stRes = location.state?.resume;
    const sameEp = !TV || (saved && String(saved.season) === String(s) && String(saved.episode) === String(e));
    const sameStateEp = stRes && String(stRes.season || 1) === String(s) && String(stRes.episode) === String(e);
    const resumeAt = TV
      ? (sameEp ? (saved?.time || 0) : sameStateEp ? (stRes.nextUp ? 0 : (stRes.time || 0)) : 0)
      : (getResumeTime(slug) || (stRes && !stRes.episode && typeof stRes.time === "number" ? (stRes.nextUp ? 0 : stRes.time) : 0));
    const search = tmdbSearchFor(ep, kind);   // often already searched — fetched ahead, or watched before
    search.at = -1;
    tmdbIterRef.current = search;
    const preloaded = search.items.filter((x) => !x.bad);
    setTmdbSources(preloaded);
    setMxResolving(false);
    setResolvingLabel("");
    // Launch the VideoPlayer immediately; if we already resolved streams (e.g. Back → Resume), start playing at once.
    const cachedIdx = search.items.findIndex((x) => !x.bad && (x.isMoviebox || !isNoticeUrl(x.url)));
    const cachedFirst = cachedIdx >= 0 ? search.items[cachedIdx] : null;
    if (cachedFirst) search.at = cachedIdx;
    if (ep) setCurrentOverlayEp(ep);
    setResumeStart(resumeAt);
    setFinalSource(cachedFirst ? cachedFirst.url : "");
    setSourceType("hls");
    setVideoTitle(TV ? `${movieMeta.title || routeSlug} — S${s}E${e}` : (movieMeta.title || routeSlug));
    setShowOverlay(true);
    const found = cachedFirst || (await nextTmdbStream());
    if (seq !== playSeqRef.current || tmdbIterRef.current !== search) return;   // another pick meanwhile
    if (!found) {
      tmdbIterRef.current = null;
      tmdbCacheRef.current.delete(search.key);   // ask again next time
      // Nobody has it — hand over to VidRift, the default embed server, rather
      // than leave a dead button. (Its corner switcher offers the others.)
      const next = availableServers.find(sv => sv.id === "vidrift") || availableServers.find(sv => sv.id === "imdb_reader");
      toast.info(next ? `${who} couldn't find this one — trying ${next.name}` : `${who} couldn't find this one`);
      if (next) {
        setActiveServer(next);
        handlePlayActionRef.current?.(ep, next.id);
      } else {
        setShowOverlay(false);
        setDirectEntered(false);
      }
      return;
    }
    setFinalSource(found.url);
    setTmdbSources(search.items.filter((x) => !x.bad));
    /* Keep collecting while it plays, so the language and quality choices
       fill in — as far as India4Movies, the last source, whose language
       posts each add a choice. */
    (async () => {
      while (tmdbIterRef.current === search && search.items.length < 64) {
        if (!(await pullTmdbStream(search))) break;
        if (tmdbIterRef.current === search) setTmdbSources(search.items.filter((x) => !x.bad));
      }
    })();
    if (TV) prefetchRef.current?.(nextEpisodeRef.current?.(ep));
  }, [movieMeta, episodes, availableServers, routeSlug, nextTmdbStream, pullTmdbStream, tmdbSearchFor]);

  /* ── Fetch ahead: the next episode while this one plays, and on page load
     whatever the play button will start. Uploaded episodes get their link
     signed; the rest get their FilmU search started. Either way the click
     finds the work done. ── */
  const prefetchRef = useRef(null);
  const nextEpisodeRef = useRef(null);
  nextEpisodeRef.current = (ep) => {
    if (!ep || !numberedEpisodes.length) return null;
    const i = ep.globalIndex != null && numberedEpisodes[ep.globalIndex] ? ep.globalIndex
      : numberedEpisodes.findIndex((x) => String(x.season || 1) === String(ep.season || 1)
        && String(x.episodeNumberInSeason || x.episode) === String(ep.episodeNumberInSeason || ep.episode));
    return i >= 0 ? numberedEpisodes[i + 1] || null : null;
  };
  prefetchRef.current = (ep) => {
    if (!ep) return;
    const link = ep.direct_url || ep.hls_url;
    if (link) {
      resolveStreamLink(link).then((u) => {
        if (!u) return;
        warmPlaylist(maybeProxy(u));
        warmDirectMediaRange(u);
      }).catch(() => {});
      return;
    }
    if (movieMeta?.tmdb_id) pullTmdbStream(tmdbSearchFor(ep));
  };
  const getNextEpisodeSource = useCallback(async (ep) => {
    if (!ep) return null;
    const link = ep.direct_url || ep.hls_url;
    if (link) {
      return await resolveStreamLink(link);
    }
    if (movieMeta?.tmdb_id) {
      const search = tmdbSearchFor(ep);
      const first = search.items.find((x) => !x.bad) || (await pullTmdbStream(search));
      if (first?.url) warmPlaylist(first.url);
      return first?.url || null;
    }
    return null;
  }, [resolveStreamLink, movieMeta?.tmdb_id, tmdbSearchFor, pullTmdbStream, warmPlaylist]);
  // On page load (and immediately on Watch Now hover/touch): preload what pressing Play will start,
  // plus warm any resolved .m3u8 manifest before the viewer taps Play.
  const prefetchedForRef = useRef("");
  const preloadTitleStream = useCallback(() => {
    if (loading || !movieMeta || isLiveNow(movieMeta)) return;
    const key = movieMeta.slug || routeSlug;
    if (!key || prefetchedForRef.current === key) return;
    prefetchedForRef.current = key;
    const targetEp = numberedEpisodes.length
      ? ((() => {
          const saved = readOne(key);
          return (saved && numberedEpisodes.find((x) => String(x.season || 1) === String(saved.season)
            && String(x.episodeNumberInSeason || x.episode) === String(saved.episode))) || numberedEpisodes[0];
        })())
      : null;
    if (movieMeta.tmdb_id || movieMeta.imdb_id || movieMeta.title) {
      warmAnchor({
        tmdbId: movieMeta.tmdb_id || "",
        imdbId: movieMeta.imdb_id || "",
        type: numberedEpisodes.length || movieMeta.content_type === "tv" ? "tv" : "movie",
        title: titleForSearch(movieMeta.title || "").name || movieMeta.title || "",
        year: movieMeta.year || "",
        season: targetEp?.season || 1,
        episode: targetEp?.episodeNumberInSeason || targetEp?.episode || 1,
        onlyIfCached: true,
        backendUrl,
      });
    }
    if (numberedEpisodes.length) {
      prefetchRef.current?.(targetEp);
      return;
    }
    const own = movieMeta.hls_url || movieMeta.video_url;
    if (own) {
      resolveStreamLink(own).then((u) => {
        if (!u) return;
        warmPlaylist(maybeProxy(u));
        warmDirectMediaRange(u);
      }).catch(() => {});
    }
    else if (movieMeta.tmdb_id) pullTmdbStream(tmdbSearchFor(null));
  }, [loading, movieMeta, numberedEpisodes, routeSlug, backendUrl, resolveStreamLink, pullTmdbStream, tmdbSearchFor, warmPlaylist, maybeProxy]);

  useEffect(() => {
    if (loading || !movieMeta) return;
    const raf = requestAnimationFrame(() => preloadTitleStream());
    return () => cancelAnimationFrame(raf);
  }, [loading, movieMeta, preloadTitleStream]);
  const handlePlayActionRef = useRef(null);

  /* ── Re-sign an expired stream URL and carry on from the same second.
     Our R2 links are signed for 24h; if one is rejected mid-playback the
     player asks for a fresh one instead of dying. ── */
  const lastProviderRefreshRef = useRef({ key: "", at: 0 });
  const refreshSource = useCallback(async (atSeconds) => {
    // AnchorHD by TMDB: if a working provider's signed URL expired mid-movie (>=60s played),
    // re-mint fresh URLs from that same provider first before dropping to the next fallback.
    if (tmdbIterRef.current) {
      const cur = tmdbIterRef.current;
      const failed = cur.items[cur.at];
      const playedSeconds = Number(atSeconds) || 0;
      if (failed && playedSeconds >= 60) {
        const refreshKey = failed.url || failed.name || "active";
        const recentlyRefreshed = lastProviderRefreshRef.current.key === refreshKey
          && Date.now() - lastProviderRefreshRef.current.at < 45_000;
        if (!recentlyRefreshed) {
          lastProviderRefreshRef.current = { key: refreshKey, at: Date.now() };
          const isTv = movieMeta?.content_type === "tv" || episodes.length > 0 || Boolean(currentOverlayEp);
          const fresh = await refreshProviderStream({
            tmdbId: movieMeta?.tmdb_id || "",
            imdbId: movieMeta?.imdb_id || "",
            type: isTv ? "tv" : "movie",
            season: currentOverlayEp?.season || 1,
            episode: currentOverlayEp?.episodeNumberInSeason || currentOverlayEp?.episode || 1,
            title: titleForSearch(movieMeta?.title || "").name || movieMeta?.title || "",
            year: movieMeta?.year || titleForSearch(movieMeta?.title || "").year || "",
            backendUrl,
          }, failed).catch(() => null);
          if (fresh?.url && tmdbIterRef.current === cur) {
            const nextUrl = fresh.url === failed.url
              ? `${fresh.url}${fresh.url.includes("?") ? "&" : "?"}_r=${Date.now()}`
              : fresh.url;
            const updated = { ...failed, ...fresh, url: nextUrl, bad: false };
            cur.items[cur.at] = updated;
            lastProviderRefreshRef.current = { key: nextUrl, at: Date.now() };
            setTmdbSources(cur.items.filter((x) => !x.bad));
            setResumeStart(playedSeconds);
            setFinalSource(nextUrl);
            return;
          }
        }
      }
      if (failed) {
        failed.bad = true;   // never offered again from this search
        const prov = /^Castle\b/i.test(failed.name || "") ? "castle"
          : /^HDPlay4u\b/i.test(failed.name || "") ? "hdplay4u"
          : (failed.isMoviebox || /^MoviBox\b/i.test(failed.name || "") || isMovieboxUrl(failed.url)) ? "moviebox" : "";
        if (prov && movieMeta?.tmdb_id) {
          signalAnchorProvider({
            tmdbId: movieMeta.tmdb_id,
            type: movieMeta.content_type === "tv" ? "tv" : "movie",
            title: titleForSearch(movieMeta.title || "").name || movieMeta.title || "",
            year: movieMeta.year || "",
            provider: prov,
            ok: false,
            reason: "player_refresh_fallback",
            backendUrl,
          });
        }
      }
      setTmdbSources(cur.items.filter((x) => !x.bad));
      const next = await nextTmdbStream();
      if (next) { setResumeStart(atSeconds || 0); setFinalSource(next.url); }
      return;
    }
    const link = currentOverlayEp?.direct_url || currentOverlayEp?.hls_url
      || movieMeta?.hls_url || movieMeta?.video_url;
    if (!link) return;
    const url = await resolveStreamLink(link);
    if (!url) return;
    setResumeStart(atSeconds || 0);
    setFinalSource(maybeProxy(url));
  }, [currentOverlayEp, movieMeta, episodes.length, backendUrl, resolveStreamLink, maybeProxy, nextTmdbStream]);

  // Silent failover when buffering >40s: shift HDPlay4u -> MoviBox -> Castle -> next,
  // preserving playback timestamp and matching current audio language when present.
  const handleBufferFailover = useCallback(async (atSeconds, activeLangHint = "") => {
    const cur = tmdbIterRef.current;
    if (!cur) return;
    const failed = cur.items[cur.at];
    if (failed) failed.bad = true;

    const preferredLang = activeLangHint || resumeAudioLang || preferredAudioLang || "";
    let candidate = pickFailoverCandidate(cur.items, {
      failedItem: failed,
      preferredLang,
      extraPrefLang: preferredAudioLang,
    });

    while ((!candidate || classifyProvider(candidate) === "other") && !cur.done) {
      const pulled = await pullTmdbStream(cur);
      if (!pulled || tmdbIterRef.current !== cur) break;
      candidate = pickFailoverCandidate(cur.items, {
        failedItem: failed,
        preferredLang,
        extraPrefLang: preferredAudioLang,
      });
      if (classifyProvider(candidate) === "moviebox") break;
    }

    if (!candidate || tmdbIterRef.current !== cur) return;
    const nextIdx = cur.items.indexOf(candidate);
    if (nextIdx >= 0) cur.at = nextIdx;

    const canonTarget = canonicalLang(preferredLang);
    if (canonTarget && itemHasLang(candidate, canonTarget)) {
      setSessionAudioLang(displayLangName(canonTarget));
    } else if (preferredAudioLang && itemHasLang(candidate, preferredAudioLang)) {
      setSessionAudioLang(displayLangName(preferredAudioLang));
    } else {
      setSessionAudioLang("");
    }

    setTmdbSources(cur.items.filter((x) => !x.bad));
    setResumeStart(atSeconds || 0);
    setFinalSource(candidate.url);
  }, [resumeAudioLang, preferredAudioLang, pullTmdbStream]);

  /* ── Continue Watching: throttled progress save (10s) + immediate on pause/unmount/hide/language change ── */
  const { handleAudioInfo, handleProgressWithAudio: handleProgress } = usePlayerAudioSync({
    initialAudioLang: resumeAudioLang,
    initialMultiLang: Boolean(savedContinueItem?.multiLang),
    onProgressTick: (time, duration, _opts, audioInfo) => {
      if (!movieMeta || !(duration > 0) || !(time >= 5)) return;
      const wep = currentOverlayEp;
      const rawLang = audioInfo?.audioLang || resumeAudioLang || tmdbMeta?.original_language || movieMeta.original_language || "";
      const audioLabel = displayLangName(audioInfo?.audioLabel || rawLang || "");
      const audioLang = canonicalLang(rawLang) || String(rawLang || "").slice(0, 24);
      watchTick({
        slug: movieMeta.slug || routeSlug, title: movieMeta.title,
        type: movieMeta.content_type === "tv" ? "tv" : "movie",
        season: wep ? Number(wep.season) || 1 : undefined,
        episode: wep ? Number(wep.episodeNumberInSeason || wep.episode) || undefined : undefined,
        epTitle: wep ? (wep.title || wep.name || "") : "",
        tmdbId: movieMeta.tmdb_id ? String(movieMeta.tmdb_id) : "",
        poster: movieMeta.poster || "", source: activeServer?.name || "AnchorHD",
        ...(audioLang ? { audioLang } : {}),
        ...(audioLabel ? { audioLabel } : {}),
      }, time, duration);
    },
    canSave: (time, duration) => {
      if (!movieMeta || !(duration > 0) || !(time >= 5)) return false;
      // Protect a guest's own local Continue Watching progress if they are far ahead of the party.
      if (party.active && !party.isHost) {
        const ep = currentOverlayEp;
        const existing = readOne(movieMeta.slug || routeSlug);
        const sameEp = existing && (ep
          ? (String(existing.season || 1) === String(ep.season || 1) && String(existing.episode) === String(ep.episodeNumberInSeason || ep.episode))
          : true);
        if (sameEp && existing?.time && time + 15 < Number(existing.time)) return false;
      }
      return true;
    },
    buildItem: (time, duration) => {
      if (!movieMeta) return null;
      const ep = currentOverlayEp;
      // Next episode (for the "Next up" card once this one finishes).
      let next = null;
      if (ep && numberedEpisodes.length) {
        const ci = ep.globalIndex != null && numberedEpisodes[ep.globalIndex] ? ep.globalIndex
          : numberedEpisodes.findIndex(e => String(e.season || 1) === String(ep.season || 1) &&
            String(e.episodeNumberInSeason || e.episode) === String(ep.episodeNumberInSeason || ep.episode));
        const ne = ci >= 0 && ci < numberedEpisodes.length - 1 ? numberedEpisodes[ci + 1] : null;
        if (ne) next = { season: ne.season || 1, episode: ne.episodeNumberInSeason || ne.episode, epTitle: ne.title || ne.name || null, still: ne.thumbnail || "" };
      }
      return {
        id: movieMeta.tmdb_id ? String(movieMeta.tmdb_id) : (movieMeta.slug || routeSlug),
        slug: movieMeta.slug || routeSlug,
        title: movieMeta.title,
        logo: movieMeta.title_logo || movieMeta.logo_url || tmdbMeta?.title_logo || "",
        poster: movieMeta.poster,
        backdrop: movieMeta.background || movieMeta.cover_poster,
        still: ep?.thumbnail || "",
        type: movieMeta.content_type === "tv" ? "tv" : "movie",
        content_type: movieMeta.content_type,
        tmdb_id: movieMeta.tmdb_id,
        imdb_id: movieMeta.imdb_id,
        source: "tmdb",
        season: ep?.season || (movieMeta.content_type === "tv" ? 1 : null),
        episode: ep?.episodeNumberInSeason || ep?.episode || null,
        episodeTitle: ep?.title || ep?.name || null,
        epTitle: ep?.title || ep?.name || null,
        next,
        time, duration,
      };
    },
    save: saveContinueItem,
  });

  const handlePlayerAudioInfo = useCallback((info) => {
    if (info?.multiLang && info?.audioLang) setSessionAudioLang(info.audioLang);
    handleAudioInfo(info);
  }, [handleAudioInfo]);

  // Resume a continue-watching card: rebuild a movie payload and play it.
  const resumeItem = useCallback(async (r) => {
    if (!r) return;
    if (r.slug === (movieMeta?.slug || routeSlug)) {
      // same title already open → just start playback (episode or movie)
      if ((r.type === "tv" || r.content_type === "tv") && episodes.length) {
        const ep = episodes.find(e => String(e.season || 1) === String(r.season) &&
          String(e.episodeNumberInSeason || e.episode) === String(r.episode)) || episodes[0];
        if (!(await playEpisodeStream(ep))) {
          handlePlayActionRef.current?.(ep, "ourhls");
        }
      } else if (movieMeta?.hls_url || movieMeta?.video_url) {
        playOurHls();
      } else {
        handlePlayActionRef.current?.(null, "ourhls");
      }
    } else {
      navigate(`/watch/${r.slug}`, { state: { movie: { ...r, source: r.source || "tmdb" }, autoPlay: true, autoPlayEpisode: r.episode ? { season: r.season || 1, episode: r.episode } : undefined, resume: r, resumeAudioLang: r.audioLang || "", fromContinue: true } });
    }
  }, [movieMeta, routeSlug, episodes, playEpisodeStream, playOurHls, navigate]);

  // Auto-resume when we arrived here from a Continue-Watching card without autoPlay.
  useEffect(() => {
    const r = location.state?.resume;
    if (!r || location.state?.autoPlay || resumedRef.current || !movieMeta) return;
    if ((movieMeta.content_type === "tv" || r.type === "tv") && episodes.length === 0) return;  // wait for episodes
    resumedRef.current = true;
    resumeItem(r);
  }, [location.state, movieMeta, episodes, resumeItem]);

  /* ── handlePlayAction ── */
  const handlePlayAction = useCallback((manualEp = null, forceServer = null) => {
    playSeqRef.current++;          // anything still resolving is now out of date
    tmdbIterRef.current = null;   // whatever plays next, it is not the last TMDB search
    setTmdbSources([]);
    if (!movieMeta) return;
    recordTrendingHit(movieMeta.slug || routeSlug);   // a play is a vote for the Top 10

    /* Live telecast, WHILE IT IS ON AIR: the channel it goes out on, from our
       Live TV list, in AnchorHD's live player (LiveViewer) — the one the Live
       TV page opens, which resolves the channel's token as it starts.

       Off air we fall through to the ordinary path. This used to announce the
       start time and return, which meant that for the rest of the day every
       play — the hero button, an episode, a chosen server — was swallowed here,
       and the episodes already aired could not be opened at all. The countdown
       still shows in the badge; it just no longer stands in for playback. */
    const live = getLiveShow(movieMeta);
    if (live) {
      const st = liveStatus(live);
      if (st.live) {
        setLiveChannel({
          title: `${movieMeta.title || live.name} — ${st.episodeLabel} · LIVE on ${live.channelName}`,
          src: live.channelLink,
          poster: movieMeta.background || movieMeta.poster || "",
        });
        return;
      }
    }

    let serverId = forceServer || activeServer?.id || availableServers[0]?.id;
    if (serverId) {
      lastPlayedServerRef.current = serverId;
      if (forceServer) {
        const picked = availableServers.find((x) => x.id === forceServer);
        if (picked) setActiveServer(picked);
      }
    }
    const ep = manualEp || currentOverlayEp;
    // AnchorHD / Direct → play OUR stream when available (episode-wise for series).
    // Only if there's no stream do we fall back to the embed mirror for this item,
    // so selecting AnchorHD never silently opens Multi Audio when a stream exists.
    if (serverId === "ourhls" || serverId === "hls") {
      if (ep) {
        // Series: play the episode's own stream link in our VideoPlayer.
        if (ep.direct_url || ep.hls_url) { playEpisodeStream(ep); return; }
      } else {
        // Movies: play OUR stream in the VideoPlayer. AnchorHD prefers the HLS
        // (m3u8) field; Direct prefers the direct URL — both handled by the same
        // player (m3u8 via hls.js, direct .mp4/.mkv natively).
        const movieLink = serverId === "hls"
          ? (movieMeta.video_url || movieMeta.hls_url)
          : (movieMeta.hls_url || movieMeta.video_url);
        if (movieLink) { playOurHls(movieLink); return; }
      }
      // Not on our CDN: AnchorHD still plays it in our VideoPlayer, by TMDB id.
      if (serverId === "ourhls" && movieMeta.tmdb_id) { playAnchorTmdb(ep); return; }
      if (ep ? (ep.html || ep.html_code) : movieMeta.html_code) serverId = "embed";  // else the embed mirror
    }
    if (serverId === "mx") { playMx(ep); return; } // MX has its own async resolve path
    if (serverId === "movibox" && movieMeta.tmdb_id) { playAnchorTmdb(ep, "movibox"); return; }
    if (serverId === "tamilmv" && movieMeta.tmdb_id) { playAnchorTmdb(ep, "tamilmv"); return; }
    if (serverId === "hdplay4u" && (movieMeta.tmdb_id || movieMeta.imdb_id || movieMeta.title)) { playAnchorTmdb(ep, "hdplay4u"); return; }

    const imdb = (movieMeta.imdb_id || "").trim();
    const tmdb = String(movieMeta.tmdb_id || movieMeta.id || "");
    const id = tmdb || imdb;
    const isTV = movieMeta.content_type === "tv" || episodes.length > 0;

    const s = ep?.season || 1;
    const e = ep?.episodeNumberInSeason || 1;

    let src = null;
    let type = "url";
    let label = movieMeta.title || routeSlug;
    if (ep) {
      label = `${movieMeta.title || routeSlug} — S${s}E${e}`;
      setCurrentOverlayEp(ep);
    }

    const TV = isTV || !!ep;
    const p_vidify = "autoplay=false&poster=true&chromecast=true&servericon=true&setting=true&pip=true&logourl=https%3A%2F%2Fi.postimg.cc%2Fd05hg4kT%2Flogo-39.png&font=Roboto&fontcolor=6f63ff&fontsize=20&opacity=0.5&primarycolor=3b82f6&secondarycolor=1f2937&iconcolor=ffffff";
    const p_videasy = "nextEpisode=true&autoplayNextEpisode=true&episodeSelector=true&overlay=true&color=3B82F6";

    switch (serverId) {
      case "imdb_reader": { const omegaId = imdb || tmdb; if (omegaId) src = `https://geffe448mik.com//play/${omegaId}`; break; }
      case "mirchi": if (tmdb) src = TV
        ? `https://nxsha.space/embed/tv/${tmdb}/${s}/${e}`
        : `https://nxsha.space/embed/movie/${tmdb}`;
        break;
      case "vidify": if (tmdb) src = TV ? `https://player.vidify.top/embed/tv/${tmdb}/${s}/${e}?${p_vidify}` : `https://player.vidify.top/embed/movie/${tmdb}?${p_vidify}`; break;
      case "videasy": if (tmdb) src = TV ? `https://player.videasy.net/tv/${tmdb}/${s}/${e}?${p_videasy}` : `https://player.videasy.net/movie/${tmdb}?${p_videasy}`; break;
      case "vidup": if (id) src = TV ? `https://vidup.to/tv/${id}/${s}/${e}?autoPlay=true` : `https://vidup.to/movie/${id}?autoPlay=true`; break;
      case "tmdb": if (tmdb) src = TV ? `https://vidlink.pro/tv/${tmdb}/${s}/${e}` : `https://vidlink.pro/movie/${tmdb}`; break;
      case "2embed": if (id) src = TV ? `https://www.2embed.cc/embedtv/${id}&s=${s}&e=${e}` : `https://www.2embed.cc/embed/${id}`; break;
      case "modiplay": if (tmdb) src = TV ? `https://rozgarlelo.modiplay.xyz/embed/tmdb/tv?id=${tmdb}&s=${s}&e=${e}` : `https://rozgarlelo.modiplay.xyz/embed/tmdb/movie?id=${tmdb}`; break;
      case "vidrift": if (tmdb) src = TV ? `https://embed.vidrift.net/embed/tv/${tmdb}/${s}/${e}` : `https://embed.vidrift.net/embed/movie/${tmdb}`; break;
      case "hls":
        // Direct server → our VideoPlayer, so ANY HLS (.m3u8) or direct URL plays.
        src = ep ? (ep.direct_url || ep.hls_url) : (movieMeta.video_url || movieMeta.hls_url);
        type = "hls"; break;
      case "embed":
        src = ep ? (ep.html || ep.html_code) : movieMeta.html_code;
        type = src ? "html" : null; break;
      default: break;
    }

    // Ultimate fallback — VidRift works for both movies and TV with just tmdb_id, no key needed
    if (!src && tmdb) {
      src = TV
        ? `https://embed.vidrift.net/embed/tv/${tmdb}/${s}/${e}`
        : `https://embed.vidrift.net/embed/movie/${tmdb}`;
    }

    if (src) {
      setFinalSource(type === "hls" ? maybeProxy(src) : src);   // proxy 3rd-party HLS for CORS
      setSourceType(type);
      setVideoTitle(label);
      setShowOverlay(true);
    }
  }, [movieMeta, activeServer, availableServers, currentOverlayEp, episodes, routeSlug, playMx, playOurHls, playEpisodeStream, playAnchorTmdb, maybeProxy]);
  handlePlayActionRef.current = handlePlayAction;

  /* Closing the player reveals WatchPage underneath so pressing Back inside
     the player always opens WatchPage (servers, episodes, downloads). */
  const closeOverlay = useCallback(() => {
    flushWatch();   // the seconds just watched, before the player goes
    playSeqRef.current++;
    setMxResolving(false);
    setResolvingLabel("");
    setTmdbSources([]);
    tmdbIterRef.current = null;
    setShowOverlay(false);
    setDirectEntered(false);
    setOpenPartyInPlayer(false);
    setCurrentOverlayEp(null);
    setShowSettingsPanel(false);
    loadContinue();
    const slugKey = movieMeta?.slug || routeSlug;
    if (slugKey) {
      setProgressRec(readOne(slugKey));
      setTimeout(() => setProgressRec(readOne(slugKey)), 60);
    }
  }, [loadContinue, movieMeta?.slug, routeSlug]);

  // Reset per-title auto-play / party refs when navigating between /watch/:slug titles
  useEffect(() => {
    loadedSlugRef.current = "";
    autoPlayedRef.current = false;
    resumedRef.current = false;
    lastPlayedServerRef.current = "";
    joinedPartyRef.current = "";
    startedNewPartyRef.current = false;
    setDirectEntered(Boolean(location.state?.autoPlay && !location.state?.fromParty));
    setSessionAudioLang("");
    setShowOverlay(false);
    setFinalSource("");
    setShowWatchTogether(false);
    setOpenPartyInPlayer(false);
  }, [routeSlug]);

  // Connect to Watch Party room when arriving from /party/:code invite link
  const connectParty = party.connect;
  useEffect(() => {
    const pCode = location.state?.partyCode;
    if (!pCode || joinedPartyRef.current === pCode) return;
    joinedPartyRef.current = pCode;
    connectParty(pCode, { ready: false });
  }, [location.state?.partyCode, connectParty]);

  // Auto-start a fresh Watch Party room if requested from expired /party/:code ("Start your own")
  const createPartyRoom = party.createRoom;
  useEffect(() => {
    if (!location.state?.startNewParty || startedNewPartyRef.current || !movieMeta) return;
    startedNewPartyRef.current = true;
    const ep = currentOverlayEp;
    createPartyRoom({
      title: {
        id: String(movieMeta.tmdb_id || movieMeta.slug || routeSlug),
        slug: movieMeta.slug || routeSlug,
        name: movieMeta.title,
        title: movieMeta.title,
        poster: movieMeta.poster,
        type: movieMeta.content_type === "tv" ? "tv" : "movie",
        season: ep ? Number(ep.season || 1) : null,
        episode: ep ? Number(ep.episodeNumberInSeason || ep.episode || 1) : null,
      },
      position: 0,
    });
  }, [location.state?.startNewParty, movieMeta, routeSlug, currentOverlayEp, createPartyRoom]);

  const handlePartyEpisodeSync = useCallback((partyTitle) => {
    if (!partyTitle || partyTitle.episode == null) return;
    const wantS = String(partyTitle.season || 1);
    const wantE = String(partyTitle.episode);
    const hit = numberedEpisodes.find((e) =>
      String(e.season || 1) === wantS && String(e.episodeNumberInSeason || e.episode) === wantE)
      || { season: Number(wantS) || 1, episodeNumberInSeason: Number(wantE) || 1, episode: Number(wantE) || 1, title: `Episode ${wantE}` };
    if (hit.direct_url || hit.hls_url) playEpisodeStream(hit);
    else handlePlayActionRef.current?.(hit, "ourhls");
  }, [numberedEpisodes, playEpisodeStream]);

  /* ── autoPlay: the mobile detail sheet sends users straight into the player,
       so the watch page itself is never shown. state.autoPlayEpisode picks the
       episode; without it a series starts on its first episode. ── */
  useEffect(() => {
    if (!location.state?.autoPlay || autoPlayedRef.current) return;
    if (loading || !movieMeta || !availableServers.length) return;
    if (loadedSlugRef.current !== routeSlug) return;
    const want = location.state?.autoPlayEpisode;
    const isTV = episodes.length > 0 || !!want;

    let ep = null;
    if (isTV) {
      /* Uploaded rows often carry only a season ("13") and a label ("EP06") —
         no episode number. The detail sheets number those by position before
         showing them, so the episode the viewer picked is numbered while the
         row here is not, and a plain field match misses every time: the click
         then fell through to the server list instead of playing. Number the
         same way (explicit number, else label, else position in its season)
         so both sides agree. */
      const fromLabel = (e) => {
        const m = String(e?.title || "").match(/(?:^|[^0-9])e(?:p|pisode)?\s*[-. ]?(\d{1,3})(?!\d)/i);
        return m ? Number(m[1]) : null;
      };
      const pos = {};
      const numbered = episodes.map((e, gi) => {
        const s = String(e.season || 1);
        pos[s] = (pos[s] || 0) + 1;
        const n = Number(e.episodeNumberInSeason ?? e.episode) || fromLabel(e) || pos[s];
        return { e, s, n, gi };
      });
      const hit = want
        ? numbered.find(({ s, n }) =>
          s === String(want.season) && String(n) === String(want.episode))
        : null;
      // Carry the resolved number onto the row so the player title, the resume
      // key and the dropdown all name the right episode.
      ep = hit ? { ...hit.e, season: Number(hit.s), episodeNumberInSeason: hit.n, episode: hit.n, globalIndex: hit.gi } : null;
      // The sheet lists every season/episode TMDB knows about, so the pick may be
      // one we haven't uploaded — play it on a server using its numbers.
      if (!ep && want) {
        ep = {
          season: Number(want.season) || 1, episodeNumberInSeason: Number(want.episode) || 1,
          episode: Number(want.episode) || 1, title: `Episode ${want.episode}`
        };
      }
      ep = ep || episodes[0];
    }

    autoPlayedRef.current = true;

    /* Only hand play straight to the live feed while it is actually on air —
       and only when the viewer did not ask for a specific episode. The detail
       sheets now offer "Watch Live" and "Watch Latest Episode" side by side,
       and without this check the second one would silently play the live
       broadcast during the window: the wrong content, with no hint why. */
    if (isLiveNow(movieMeta) && !location.state?.preferEpisode) {
      handlePlayAction(null, "ourhls");
      return;
    }

    /* AnchorHD (our own R2 stream) plays immediately — that's the whole point of
       coming straight from the detail overlay. Anything else needs a choice, so
       we stay on this page and open its server list for exactly this item. */
    const anchorHd = ep
      ? (ep.direct_url || ep.hls_url)
      : (movieMeta.hls_url || movieMeta.video_url);

    // The admin has ordered this title's servers: start with the first of them.
    if (serverOrder.length && orderedServers[0]) {
      setActiveServer(orderedServers[0]);
      handlePlayAction(ep, orderedServers[0].id);
      return;
    }

    // No copy of ours, but a TMDB id (or embed stream): play directly in overlay.
    if (anchorHd || movieMeta.tmdb_id || (ep ? (ep.html || ep.html_code) : movieMeta.html_code)) {
      const srv = availableServers.find(s => s.id === "ourhls") ||
        availableServers.find(s => s.id === "hls") ||
        availableServers[0];
      if (srv) setActiveServer(srv);
      handlePlayAction(ep, srv?.id);
      return;
    }

    setDirectEntered(false);
    setCurrentOverlayEp(ep);
    setActiveTab("cast");
    if (ep) {
      // Open this episode's own server menu, like tapping it on this page does.
      const key = `S${ep.season || 1}`;
      setActiveSeason(key);
      const idx = (groupedEpisodes[key]?.episodes || []).findIndex(e =>
        String(e.episodeNumberInSeason || e.episode) === String(ep.episodeNumberInSeason || ep.episode));
      setOpenDropdown(idx >= 0 ? idx : null);
    }
    setTimeout(() => {
      document.getElementById(ep ? "episodes-section" : "servers-section")
        ?.scrollIntoView({ behavior: "smooth", block: ep ? "start" : "center" });
    }, 120);
  }, [location.state, loading, movieMeta, episodes, availableServers, handlePlayAction, groupedEpisodes]);

  const handleServerSwitch = (server) => {
    pickedServerRef.current = true;
    setActiveServer(server);
    handlePlayAction(currentOverlayEp, server.id);
  };

  /* ── Main data fetch ── */
  useEffect(() => {
    let alive = true;

    const run = async () => {
      setLoading(true);
      try {
        let meta = null;
        let tData = null;
        let eps = [];

        /* ══ BRANCH A: TMDB content passed via router state ══
           Handles both buildTmdbMovie().tmdbPayload objects
           AND raw TMDB search-result objects from SearchResults page.
           content_type is now reliable — set by detectContentType() in WatchListPage.  */
        let stateMovie = location.state?.movie;
        /* A link with nothing passed along — the Top 10, a story, a shared
           or refreshed address — to a title that is not ours: if the latest
           releases have it by this slug, it opens from them, as it would
           have from the home page, instead of "Content Not Found". */
        if (!stateMovie) {
          const [w, m] = await Promise.all([
            supabase.from("watch_html").select("slug").eq("slug", routeSlug).limit(1),
            supabase.from("movies").select("slug").eq("slug", routeSlug).limit(1),
          ]);
          if (!w.data?.length && !m.data?.length) {
            const d = await fetch(`${backendUrl}/api/fresh`).then((r) => r.json()).catch(() => null);
            const f = (d?.items || []).find((x) => x.slug === routeSlug);
            if (f) stateMovie = freshEntry(f).linkState.movie;
            /* Not ours and not just out: any title TMDB knows, found from the
               address itself — typed, shared or bookmarked — rather than
               "Content Not Found". */
            if (!stateMovie) stateMovie = await findSlugOnTmdb(backendUrl, routeSlug);
          }
        }
        if (stateMovie) {
          const tmdbId = stateMovie.tmdb_id || stateMovie.id || null;
          const imdbId = stateMovie.imdb_id || null;

          if (!tmdbId && !imdbId) {
            console.warn("[WatchHtmlPage] stateMovie has no tmdb_id/imdb_id:", stateMovie);
          }

          // Use the robust helper — handles all payload shapes
          const contentType = detectStateContentType(stateMovie);

          meta = {
            source: "tmdb",
            slug: stateMovie.slug || generateSlug(stateMovie.title || stateMovie.name || "") || routeSlug,
            title: stateMovie.title || stateMovie.name || routeSlug,
            tmdb_id: tmdbId ? String(tmdbId) : null,
            imdb_id: imdbId,
            content_type: contentType,
            poster: safeURI(stateMovie.poster
              || (stateMovie.poster_path ? `https://image.tmdb.org/t/p/w780${stateMovie.poster_path}` : "/default-poster.jpg")),
            background: safeURI(stateMovie.cover_poster
              || (stateMovie.backdrop_path ? `https://image.tmdb.org/t/p/original${stateMovie.backdrop_path}` : null)
              || stateMovie.poster || "/default-cover.jpg"),
            imdbRating: stateMovie.imdb_rating != null
              ? String(stateMovie.imdb_rating)
              : (stateMovie.vote_average != null ? Number(stateMovie.vote_average).toFixed(1) : "0.0"),
            year: stateMovie.year
              || stateMovie.release_date?.split("-")[0]
              || stateMovie.first_air_date?.split("-")[0]
              || null,
            description: stateMovie.description || stateMovie.overview || "No description available.",
            genres: (stateMovie.genres || []).map(g => typeof g === "object" ? g.name : g),
            certification: stateMovie.certification || null,
            runtime: stateMovie.runtime || null,
            title_logo: stateMovie.title_logo || stateMovie.title_logo_english || null,
            download_links: stateMovie.download_links || [],
            video_url: stateMovie.video_url || null,
            hls_url: stateMovie.hls_url || null,
            html_code: stateMovie.html_code || null,
            mx_web_url: stateMovie.mxWebUrl || stateMovie.mx_web_url || null,
          };

          eps = Array.isArray(stateMovie.episodes) ? stateMovie.episodes : [];

          // Enrich with full TMDB detail (cast, episodes, runtime, genres, imdb_id …)
          // Pass the detected contentType so the backend fetches the right endpoint
          if (tmdbId || imdbId) {
            const full = await fetchFullTmdb(tmdbId, imdbId, contentType);
            if (full) {
              tData = full;
              // The full TMDB response may reveal TV status we didn't know before
              const enrichedContentType =
                full.content_type === "tv" ? "tv"
                  : full.content_type === "movie" ? "movie"
                    : contentType;

              // A TMDB-search pick already carries correct, properly-typed data — trust
              // it. Only rewrite the DISPLAY fields for OUR DB entries (messy upload
              // titles), whose tmdb_id points at the right entity. This stops a
              // same-named film's details (e.g. a 1982 movie) from overwriting a series.
              const isTmdbPick = stateMovie.source === "tmdb" || stateMovie.isTmdbOnly === true;
              const fullGenres = (full.genres || []).map(g => typeof g === "object" ? g.name : g);
              meta = {
                ...meta,
                imdb_id: meta.imdb_id || full.imdb_id || null,
                tmdb_id: meta.tmdb_id || String(full.tmdb_id || full.id || ""),
                runtime: full.runtime || meta.runtime,
                certification: full.certification || meta.certification,
                content_type: enrichedContentType,       // always trust enriched type
                title_logo: meta.title_logo || full.title_logo_english || full.title_logo || null,
                title: isTmdbPick ? meta.title : (full.title || full.name || meta.title),
                poster: isTmdbPick ? meta.poster : safeURI(full.poster_url || full.poster || meta.poster),
                background: isTmdbPick ? meta.background : safeURI(full.cover_poster_url || full.backdrop || meta.background),
                collection: full.collection || meta.collection || null,
                year: isTmdbPick ? meta.year : (full.year || meta.year),
                description: isTmdbPick ? meta.description : (full.overview || full.description || meta.description),
                imdbRating: (full.imdb_rating != null && full.imdb_rating !== "0.0") ? String(full.imdb_rating) : meta.imdbRating,
                genres: isTmdbPick ? meta.genres : (fullGenres.length > 0 ? fullGenres : meta.genres),
              };
              if (Array.isArray(full.episodes) && full.episodes.length > 0) eps = full.episodes;
            }
          }

          // ── If we've also uploaded this title (a watch_html row with an hls_url
          //    OR episode stream links), attach it so AnchorHD appears from a TMDB
          //    search — for movies AND series. ──
          const localHls = await attachLocalHls(meta);
          if (localHls) {
            meta = {
              ...meta,
              title_logo: localHls.title_logo || meta.title_logo || null,
              hls_url: meta.hls_url || localHls.hls_url || null,
              video_url: meta.video_url || localHls.video_url || null,
              html_code: meta.html_code || localHls.html_code || null,
              /* A title picked from global search carries no downloads of its
                 own — TMDB has none. The row we just matched does, and it is the
                 same film, so the Downloads section appears from a global result
                 exactly as it does from a local one. */
              download_links: (meta.download_links && meta.download_links.length)
                ? meta.download_links
                : (Array.isArray(localHls.download_links) ? localHls.download_links : []),
            };
            // Series: use OUR episodes (with per-episode stream links) as the merge
            // source below, so AnchorHD shows and each episode plays from our stream.
            if (Array.isArray(localHls.episodes) && localHls.episodes.length) eps = localHls.episodes;
            /* The row's OWN title, not the clean TMDB one: `movies` stores the
               long release name, which is what the two tables share. */
            const langs = await fetchLangs(localHls.slug, localHls.title || meta.title);
            if (langs.length) meta = { ...meta, language: langs };
          }
        }

        /* ══ BRANCH B: local Supabase lookup (no router state) ══ */
        if (!meta) {
          const [watchRes, movieRes] = await Promise.all([
            supabase.from("watch_html").select("*").eq("slug", routeSlug).maybeSingle(),
            supabase.from("movies").select("*").eq("slug", routeSlug).maybeSingle(),
          ]);
          let watchData = watchRes.data;
          let movieData = movieRes.data;

          if (!movieData?.description && watchData?.title) {
            const { data: tm } = await supabase.from("movies").select("*").eq("title", watchData.title).maybeSingle();
            if (tm) movieData = tm;
          }

          if (watchData) {
            const localEps = Array.isArray(watchData.episodes) ? watchData.episodes : [];
            // If the upload has episodes it's a SERIES — force TMDB to resolve as
            // /tv/{id}. Movie and TV ids are separate namespaces, so querying a
            // series' id as a movie returns a completely unrelated film (wrong
            // poster / year / runtime / episode names). Episodes present overrides
            // any stale content_type stored on the row.
            const ctype = localEps.length ? "tv" : (watchData.content_type || null);
            /* A hand-added row has no ids, so look one up from the title before
               giving up — otherwise every TMDB call below is skipped and the
               episodes render bare. */
            let resolvedTmdbId = watchData.tmdb_id || null;
            if (!resolvedTmdbId && !watchData.imdb_id) {
              resolvedTmdbId = await resolveTmdbIdByTitle(
                watchData.title, ctype === "tv" || localEps.length > 0, watchData.year);
            }
            // Enrich by tmdb_id OR imdb_id so direct visits also get TMDB metadata.
            tData = (resolvedTmdbId || watchData.imdb_id)
              ? await fetchFullTmdb(resolvedTmdbId, watchData.imdb_id, ctype)
              : null;
            eps = localEps;
            if (eps.length === 0 && Array.isArray(tData?.episodes)) eps = tData.episodes;

            meta = {
              source: "local",
              ...watchData,
              // Prefer TMDB's clean title/poster over the messy upload title.
              title: tData?.title || tData?.name || watchData.title || watchData.slug,
              tmdb_id: watchData.tmdb_id || resolvedTmdbId || tData?.tmdb_id || null,
              imdb_id: watchData.imdb_id || tData?.imdb_id || null,   // TMDB's, when the upload has none
              content_type: (eps.length > 0 || ctype === "tv") ? "tv" : (watchData.content_type || tData?.content_type || "movie"),
              poster: safeURI(tData?.poster_url || watchData.poster || "/default-poster.jpg"),
              background: safeURI(tData?.cover_poster_url || watchData.cover_poster || watchData.poster),
              /* TMDB names the series of films a title belongs to; the page
                 offers the rest of them. Null for anything that is not part
                 of one, which is most titles and every TV show. */
              collection: tData?.collection || null,
              imdbRating: (tData?.imdb_rating && tData.imdb_rating !== "0.0") ? String(tData.imdb_rating) : (watchData.imdb_rating || "0.0"),
              year: watchData.year || tData?.year || null,
              title_logo: watchData.title_logo || movieData?.title_logo || tData?.title_logo || null,
              description: movieData?.description || tData?.overview || watchData?.description || "No description available.",
              genres: watchData.genres
                || (tData?.genres || []).map(g => typeof g === "object" ? g.name : g) || [],
              download_links: Array.isArray(watchData.download_links) ? watchData.download_links : [],
              // watch_html carries no language; the matching `movies` row does.
              language: Array.isArray(movieData?.language) ? movieData.language.filter(Boolean) : [],
            };
          }
        }

        if (!alive) return;

        if (meta) {
          const isTV = meta.content_type === "tv" || eps.length > 0;

          // Safety net for every path: if it's a series but the TMDB metadata was
          // resolved as a MOVIE (wrong namespace → unrelated film's poster/year),
          // re-fetch as /tv and replace the poster/backdrop/year/rating/genres.
          if (isTV && (meta.tmdb_id || meta.imdb_id) && meta.content_type !== "tv") {
            const tv = await fetchFullTmdb(meta.tmdb_id, meta.imdb_id, "tv");
            if (tv) {
              tData = tv;
              meta = {
                ...meta,
                content_type: "tv",
                title_logo: meta.title_logo || tv.title_logo || null,
                title: tv.title || tv.name || meta.title,
                poster: safeURI(tv.poster_url || meta.poster),
                background: safeURI(tv.cover_poster_url || meta.background),
                year: tv.year || meta.year,
                imdbRating: (tv.imdb_rating && String(tv.imdb_rating) !== "0.0") ? String(tv.imdb_rating) : meta.imdbRating,
                genres: (tv.genres || []).map(g => typeof g === "object" ? g.name : g) || meta.genres,
              };
            } else {
              meta = { ...meta, content_type: "tv" };
            }
          }

          if (isTV && (meta.tmdb_id || meta.imdb_id)) {
            const tmdbEps = await fetchTmdbEpisodes(meta.tmdb_id, meta.imdb_id);

            if (tmdbEps.length > 0) {
              // ── Figure out exactly which seasons+episode-counts DB has ──
              // e.g. DB has Season 1 × 12 eps → only show S1E1–S1E12 from TMDB
              const dbGrouped = {};
              eps.forEach(dbEp => {
                const s = String(dbEp.season || 1);
                if (!dbGrouped[s]) dbGrouped[s] = [];
                dbGrouped[s].push(dbEp);
              });

              // ── Build position-based lookup: S1E1 → db episode at index 0 ──
              const dbBySeasonEp = {};
              Object.entries(dbGrouped).forEach(([s, list]) => {
                list.forEach((dbEp, idx) => {
                  dbBySeasonEp[`${s}__${idx + 1}`] = dbEp;
                });
              });

              // ── Exact episode-number lookup, for rows that carry one (the R2
              //    uploader stamps `episode`). This beats position mapping when
              //    episodes are uploaded out of order or with gaps — E01 then E03
              //    must land on S×E1 and S×E3, not S×E1 and S×E2. Legacy rows
              //    with no number fall through to the position/title lookups. ──
              const dbEpNo = (dbEp) => {
                const n = Number(dbEp?.episode ?? dbEp?.episode_number ?? dbEp?.episodeNumberInSeason);
                if (Number.isFinite(n) && n > 0) return n;
                // An upload titled "EP07" / "Episode 7" carries its number in the title.
                const t = Number((String(dbEp?.title || "").match(/^\s*(?:EP|E|Episode)\s*0*(\d{1,4})\s*$/i) || [])[1]);
                return t > 0 ? t : null;
              };
              const dbByExactEp = {};
              const dbEpNumsBySeason = {};   // season → Set of explicit episode numbers
              eps.forEach(dbEp => {
                const n = dbEpNo(dbEp);
                if (n == null) return;
                const s = String(dbEp.season || 1);
                dbByExactEp[`${s}__${n}`] = dbEp;
                (dbEpNumsBySeason[s] || (dbEpNumsBySeason[s] = new Set())).add(n);
              });

              // ── Normalized title lookup as secondary match ──
              const normalize = (str) =>
                (str || "").toLowerCase().trim()
                  .replace(/[^a-z0-9\s]/g, "")
                  .replace(/\s+/g, " ");
              const dbByTitle = {};
              eps.forEach(dbEp => {
                const key = `${dbEp.season || 1}__${normalize(dbEp.title)}`;
                dbByTitle[key] = dbEp;
              });

              /* ── Every episode that has aired, not only the uploaded ones ──
                 An upload is often a few episodes behind the show: 5 of 9 used
                 to list 5. Now all 9 are listed — the 5 uploaded play from our
                 links, the other 4 in our player by TMDB id like any title we
                 do not host. An episode yet to air is left off; one without a
                 date is kept. */
              const today = new Date().toISOString().slice(0, 10);
              /* Only the seasons we hold. A title matched to TMDB by its name
                 can land on a different entry of the same show — Bigg Boss
                 Kannada 13 found one listing Seasons 9 and 10, which then came
                 first, beside our Season 13. Our seasons are the show here. */
              const ourSeasons = new Set(Object.keys(dbGrouped));
              const filteredTmdbEps = tmdbEps.filter((tmdbEp) => (!tmdbEp.air_date || String(tmdbEp.air_date).slice(0, 10) <= today)
                && (!eps.length || ourSeasons.has(String(tmdbEp.season || 1))));

              // ── Merge: attach DB html/direct_url onto matching TMDB episode ──
              const usedDb = new Set();
              eps = filteredTmdbEps.map(tmdbEp => {
                const exactKey = `${tmdbEp.season}__${tmdbEp.episodeNumberInSeason}`;
                const posKey = `${tmdbEp.season}__${tmdbEp.episodeNumberInSeason}`;
                const titleKey = `${tmdbEp.season}__${normalize(tmdbEp.title)}`;
                const dbMatch = dbByExactEp[exactKey] || dbBySeasonEp[posKey] || dbByTitle[titleKey] || null;
                if (dbMatch) usedDb.add(dbMatch);

                return {
                  ...tmdbEp,
                  html: dbMatch?.html || null,
                  html_code: dbMatch?.html || null,
                  direct_url: dbMatch?.direct_url || dbMatch?.hls_url || null,
                  hasEmbed: !!(dbMatch?.html),
                  hasDirect: !!(dbMatch?.direct_url || dbMatch?.hls_url),
                };
              });

              /* An uploaded episode TMDB does not list (a special, a season it
                 has not added yet) is kept rather than lost. */
              const extra = Object.values(dbBySeasonEp).filter((dbEp) => !usedDb.has(dbEp) && (dbEp.html || dbEp.direct_url || dbEp.hls_url));
              extra.forEach((dbEp) => eps.push({
                ...dbEp,
                season: Number(dbEp.season || 1),
                episodeNumberInSeason: dbEpNo(dbEp) || undefined,
                html: dbEp.html || null, html_code: dbEp.html || null,
                direct_url: dbEp.direct_url || dbEp.hls_url || null,
                hasEmbed: !!dbEp.html, hasDirect: !!(dbEp.direct_url || dbEp.hls_url),
              }));

              meta = { ...meta, content_type: "tv" };
            }
          }

          if (eps.length > 0 && meta.content_type !== "tv") {
            meta = { ...meta, content_type: "tv" };
          }

          loadedSlugRef.current = routeSlug;
          setMovieMeta(meta);
          setTmdbMeta(tData);
          setEpisodes(eps);
          const srv = buildServers(meta, eps);
          setAvailableServers(srv);
          setActiveServer(srv[0] || null);
          // Open on the newest season — the one still airing, for a running show.
          if (eps.length > 0) setActiveSeason(`S${Math.max(...eps.map((e) => Number(e.season) || 1))}`);
        }
      } catch (err) {
        console.error("[WatchHtmlPage]", err);
      } finally {
        if (alive) setLoading(false);
      }
    };

    run();
    return () => { alive = false; };
  }, [routeSlug, backendUrl, fetchFullTmdb, fetchTmdbEpisodes, resolveTmdbIdByTitle, location.state]);

  /* ── MX "no miss" — once a title loads (any path), check MX and, if found,
       add MX Player to the list. It slots in at its normal priority (after
       AnchorHD / Multi Audio / Omega), and only becomes the active server when
       nothing better is already selected. ── */
  useEffect(() => {
    if (!movieMeta || movieMeta.mx_web_url || movieMeta.mx_id) return;
    let alive = true;
    (async () => {
      const isTV = movieMeta.content_type === "tv" || episodes.length > 0;
      const mx = await lookupMx(movieMeta.title, isTV);
      if (!alive || !mx) return;
      const meta2 = { ...movieMeta, mx_web_url: mx.webUrl, mx_id: mx.id, mx_type: mx.type };
      setMovieMeta(meta2);
      const srv2 = buildServers(meta2, episodes);
      setAvailableServers(srv2);
      // Keep whatever is already active (AnchorHD / Multi Audio) — only adopt the
      // new top server when nothing was selected yet.
      setActiveServer(prev => (prev && srv2.some(s => s.id === prev.id)) ? prev : srv2[0]);
    })();
    return () => { alive = false; };
  }, [movieMeta?.title, movieMeta?.content_type, movieMeta?.mx_web_url, movieMeta?.mx_id, episodes.length]);

  useEffect(() => {
    if (!loading && !movieMeta && location.state?.fromContinue) {
      toast.error("This title is unavailable or was removed.");
    }
  }, [loading, movieMeta, location.state?.fromContinue]);

  /* ── Loading ── */
  if (loading) return (
    <div className="min-h-screen bg-[#070709] sm:pointer-fine:pl-[72px] animate-pulse">
      <div className="relative min-h-[62svh] sm:min-h-[76vh] bg-gradient-to-b from-white/[0.05] via-white/[0.02] to-[#070709] flex items-end">
        <div className="w-full px-4 sm:px-12 pb-10 space-y-5 max-w-2xl">
          <div className="h-14 sm:h-20 w-56 sm:w-72 rounded-xl bg-white/[0.07]" />
          <div className="h-4 w-48 rounded bg-white/[0.05]" />
          <div className="space-y-2">
            <div className="h-3.5 w-full rounded bg-white/[0.04]" />
            <div className="h-3.5 w-4/5 rounded bg-white/[0.04]" />
          </div>
          <div className="flex gap-3 pt-2">
            <div className="h-12 w-40 rounded-full bg-white/[0.12]" />
            <div className="h-12 w-32 rounded-full bg-white/[0.06]" />
          </div>
        </div>
      </div>
      <div className="px-4 sm:px-12 py-6 space-y-4">
        <div className="h-5 w-36 rounded bg-white/[0.06]" />
        <div className="flex gap-3 overflow-hidden">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="w-36 sm:w-44 shrink-0 aspect-[2/3] rounded-xl bg-white/[0.04]" />
          ))}
        </div>
      </div>
    </div>
  );

  /* ── Not Found ── */
  if (!movieMeta) return (
    <div className="min-h-screen bg-[#070709] sm:pointer-fine:pl-[72px] flex flex-col items-center justify-center gap-4 text-center px-4">
      <AlertCircle className="w-12 h-12 text-red-500" />
      <h2 className="text-white font-black text-xl uppercase tracking-widest">Content Not Found</h2>
      <p className="text-gray-500 text-sm">This title is unavailable or was removed.</p>
      <button onClick={() => navigate(location.state?.fromContinue ? "/" : "/watch")}
        className="mt-4 px-6 py-3 bg-blue-600 text-white font-black rounded-xl text-xs uppercase tracking-widest">
        Back to Home
      </button>
    </div>
  );

  const isTVShow = movieMeta.content_type === "tv" || episodes.length > 0;
  const liveShow = getLiveShow(movieMeta);
  const live = liveShow ? liveStatus(liveShow, liveClock) : null;

  /* ── What a search engine sees ──────────────────────────────────────
     Stored titles are release names — "Bigg Boss Kannada (2026) S13 - TRUE
     WEB-DL - 1080p - Kannada" — and nobody types that into Google. The show's
     own name is what gets searched, so the meta carries that while the page
     keeps showing the full release name. */
  const { name: seoName, year: seoYear, season: seoSeason } = titleForSearch(movieMeta.title || "");
  const seoTitle = `${seoName}${seoSeason ? ` Season ${Number(seoSeason)}` : ""}`;
  const seoFull = `${seoTitle}${seoYear ? ` (${seoYear})` : ""}`;
  /* What this page can actually give someone, named the way they would search
     for it. The download blocks carry the resolution, the source and — through
     the file names behind each button — the audio languages, so a query like
     "our universe 720p tamil download" has something here to match. */
  const dlBlocks = Array.isArray(movieMeta.download_links) ? movieMeta.download_links : [];
  const dlLabels = dlBlocks.flatMap((b) => [b?.quality || "", ...(b?.links || []).map((l) => l?.name || l?.path || "")]);
  const dlQuality = facetPhrase(downloadFacets([...dlLabels, movieMeta.title || ""]));
  /* The audio languages, from the most reliable source down to the loosest.
     The `movies` row's language column is filled in for almost every title, so
     it wins; the file names behind the download buttons are the next best thing;
     and a TMDB-only title (nothing uploaded, no labels to read) still has its
     original language, which beats showing none at all. */
  const metaLangs = (Array.isArray(movieMeta.language) ? movieMeta.language
    : String(movieMeta.language || "").split(/[,/|·]+/)).map((l) => String(l).trim()).filter(Boolean);
  const labelLangs = languagesFrom([...dlLabels, movieMeta.title || ""]);
  const tmdbLang = TMDB_LANG_NAMES[(tmdbMeta?.original_language || "").toLowerCase()];
  const dlLangs = metaLangs.length ? metaLangs
    : labelLangs.length ? labelLangs
      : tmdbLang ? [tmdbLang] : [];
  /* The largest block, not the sum of them: a season offered in 480p and 720p
     is twelve episodes in two qualities, not twenty-four episodes. */
  const epCount = Math.max(0, ...dlBlocks.map((b) => ((b?.links || []).length > 1 ? b.links.length : 0)));

  const overview = (movieMeta.overview || tmdbMeta?.overview || "").trim();
  const offer = [
    dlQuality ? `Download in ${dlQuality}` : "Download",
    dlLangs.length ? ` — ${humanList(dlLangs.slice(0, 5))} audio` : "",
    epCount > 1 ? `, all ${epCount} episodes` : "",
    ".",
  ].join("");
  const seoDesc = (`Watch ${seoFull} online in HD on AnchorMovies. ${offer}`
    + (overview ? ` ${overview}` : "")).slice(0, 300);
  const canonical = absUrl(`/watch/${movieMeta.slug || routeSlug}`);

  /* Quick server select — admin only, never rendered for viewers.
     On phones it sits as a compact card inside the hero stack; on desktop
     and tablet it renders directly below the hero over #070709 with only a
     subtle border (no solid card over the video). */
  const adminServersSection = (isAdmin && availableServers.length > 0) ? (
    <div
      className="w-full mt-1 sm:mt-0 sm:max-w-3xl scroll-mt-24 rounded-2xl border border-white/10 bg-white/[0.03] p-3 sm:rounded-xl sm:border sm:border-white/[0.08] sm:bg-transparent sm:p-4 touch-land:max-w-none touch-land:rounded-2xl touch-land:border touch-land:border-white/10 touch-land:bg-white/[0.03] touch-land:p-3"
      id="servers-section"
    >
      <div className="flex items-center justify-between sm:justify-start touch-land:justify-between gap-2 sm:gap-3 touch-land:gap-2 mb-2.5 sm:mb-2 touch-land:mb-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <p className="text-[10px] sm:text-[9px] touch-land:text-[10px] font-black text-gray-400 uppercase tracking-[0.2em] truncate">
            Available Servers
          </p>
          <span className="sm:hidden touch-land:inline-block shrink-0 rounded-md border border-amber-400/25 bg-amber-400/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-300">
            Admin
          </span>
        </div>
        {isAdmin && !arranging && (
          <button
            onClick={() => setArranging(orderedServers.map((x) => x.id))}
            className="ml-auto sm:ml-0 touch-land:ml-auto shrink-0 min-h-11 min-w-11 sm:min-h-0 sm:min-w-0 touch-land:min-h-11 touch-land:min-w-11 inline-flex items-center justify-center text-[11px] sm:text-[9px] touch-land:text-[11px] font-black uppercase tracking-wider text-amber-400/90 hover:text-amber-300 border border-amber-400/30 rounded-lg sm:rounded-md touch-land:rounded-lg px-3 sm:px-2 touch-land:px-3 py-2 sm:py-1 touch-land:py-2 touch-manipulation"
          >
            ⇅ Arrange{serverOrder.length ? " · saved" : ""}
          </button>
        )}
        {orderNote && <span className="hidden sm:inline touch-land:hidden text-[10px] text-amber-300/90">{orderNote}</span>}
      </div>
      {orderNote && <p className="sm:hidden touch-land:block text-[11px] text-amber-300/90 mb-2 text-left">{orderNote}</p>}
      {isAdmin && arranging ? (
        <div className="rounded-xl border border-amber-400/30 bg-amber-400/[0.04] p-3">
          <p className="text-[11px] text-amber-200/80 mb-2">
            <span className="sm:hidden touch-land:inline">Drag by the handle or use the arrows to reorder — the first plays on Watch Now.</span>
            <span className="hidden sm:inline touch-land:hidden">Drag the servers into the order to try them for this title — the first one plays on Watch Now. (On a phone, use ◀ ▶.)</span>
          </p>
          <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
            {arranging.map((id, i) => {
              const sv = availableServers.find((x) => x.id === id);
              if (!sv) return null;
              return (
                <div
                  key={id}
                  data-arrange-id={id}
                  data-arrange-idx={i}
                  draggable
                  onDragStart={() => { dragIdRef.current = id; }}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => { e.preventDefault(); if (dragIdRef.current) moveServer(dragIdRef.current, i); dragIdRef.current = null; }}
                  className={`flex items-center justify-between sm:justify-start touch-land:justify-between gap-1 sm:pl-1 sm:pr-2 sm:py-1.5 touch-land:px-1.5 touch-land:py-1 px-1.5 py-1 rounded-xl sm:rounded-lg touch-land:rounded-xl border cursor-grab active:cursor-grabbing select-none transition-colors ${
                    touchDragId === id ? "border-amber-400/70 bg-amber-400/15" : "border-white/15 bg-white/[0.06]"
                  }`}
                >
                  <div className="flex items-center gap-1 min-w-0">
                    <button
                      type="button"
                      aria-label={`Drag ${sv.name} to reorder`}
                      onPointerDown={(e) => {
                        if (e.pointerType === "mouse") return;
                        e.preventDefault();
                        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* pointer capture optional */ }
                        dragIdRef.current = id;
                        setTouchDragId(id);
                      }}
                      onPointerMove={(e) => {
                        if (dragIdRef.current !== id || e.pointerType === "mouse") return;
                        const target = document.elementFromPoint(e.clientX, e.clientY)?.closest?.("[data-arrange-idx]");
                        if (!target) return;
                        const toIdx = Number(target.getAttribute("data-arrange-idx"));
                        if (Number.isFinite(toIdx) && toIdx !== i) moveServer(id, toIdx);
                      }}
                      onPointerUp={() => { dragIdRef.current = null; setTouchDragId(null); }}
                      onPointerCancel={() => { dragIdRef.current = null; setTouchDragId(null); }}
                      className="sm:hidden touch-land:flex min-h-11 min-w-11 flex items-center justify-center rounded-lg text-gray-400 active:text-amber-300 touch-none shrink-0"
                    >
                      <GripVertical size={18} />
                    </button>
                    <button
                      onClick={() => moveServer(id, i - 1)}
                      disabled={i === 0}
                      aria-label={`Move ${sv.name} earlier`}
                      className="hidden sm:inline-flex touch-land:hidden px-1 text-gray-400 hover:text-white disabled:opacity-20"
                    >◀</button>
                    <span className="text-xs sm:text-[10px] touch-land:text-xs font-black text-amber-300 w-5 sm:w-4 touch-land:w-5 text-center shrink-0">{i + 1}</span>
                    <span className="text-xs sm:text-[10px] touch-land:text-xs font-black uppercase tracking-wider text-white truncate">{sv.name}</span>
                    <button
                      onClick={() => moveServer(id, i + 1)}
                      disabled={i === arranging.length - 1}
                      aria-label={`Move ${sv.name} later`}
                      className="hidden sm:inline-flex touch-land:hidden px-1 text-gray-400 hover:text-white disabled:opacity-20"
                    >▶</button>
                  </div>
                  <div className="flex items-center sm:hidden touch-land:flex shrink-0">
                    <button
                      type="button"
                      onClick={() => moveServer(id, i - 1)}
                      disabled={i === 0}
                      aria-label={`Move ${sv.name} up`}
                      className="min-h-11 min-w-11 flex items-center justify-center rounded-lg text-gray-300 hover:text-white active:bg-white/10 disabled:opacity-20 touch-manipulation"
                    >
                      <ChevronUp size={18} />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveServer(id, i + 1)}
                      disabled={i === arranging.length - 1}
                      aria-label={`Move ${sv.name} down`}
                      className="min-h-11 min-w-11 flex items-center justify-center rounded-lg text-gray-300 hover:text-white active:bg-white/10 disabled:opacity-20 touch-manipulation"
                    >
                      <ChevronDown size={18} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-2 mt-3">
            <button
              onClick={() => saveServerOrder(false)}
              className="min-h-11 sm:min-h-0 touch-land:min-h-11 px-4 sm:px-3 touch-land:px-4 py-2 sm:py-1.5 touch-land:py-2 rounded-lg bg-amber-400 text-black text-xs sm:text-[11px] touch-land:text-xs font-black uppercase tracking-wider touch-manipulation"
            >
              <span className="sm:hidden touch-land:inline">Done</span>
              <span className="hidden sm:inline touch-land:hidden">Save order</span>
            </button>
            <button
              onClick={() => { dragIdRef.current = null; setTouchDragId(null); setArranging(null); }}
              className="min-h-11 sm:min-h-0 touch-land:min-h-11 px-4 sm:px-3 touch-land:px-4 py-2 sm:py-1.5 touch-land:py-2 rounded-lg border border-white/15 text-gray-300 text-xs sm:text-[11px] touch-land:text-xs font-bold uppercase tracking-wider touch-manipulation"
            >
              Cancel
            </button>
            {serverOrder.length > 0 && (
              <button
                onClick={() => saveServerOrder(true)}
                className="min-h-11 sm:min-h-0 touch-land:min-h-11 px-4 sm:px-3 touch-land:px-4 py-2 sm:py-1.5 touch-land:py-2 rounded-lg border border-white/15 text-gray-400 text-xs sm:text-[11px] touch-land:text-xs font-bold uppercase tracking-wider touch-manipulation"
              >
                Reset to default
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2 justify-start">
          {orderedServers.map(sv => (
            <button key={sv.id}
              onClick={() => { pickedServerRef.current = true; setActiveServer(sv); handlePlayAction(currentOverlayEp, sv.id); }}
              className={`shrink-0 flex items-center gap-1.5 px-4 py-2 min-h-11 sm:px-3.5 sm:py-2.5 sm:min-h-[40px] touch-land:px-4 touch-land:py-2 touch-land:min-h-11 rounded-lg text-xs sm:text-[9px] touch-land:text-xs font-black uppercase tracking-wider border transition-[transform,opacity,background-color] active:scale-95 touch-manipulation
              ${activeServer?.id === sv.id ? (SRV_COLOR[sv.id] || "text-blue-400 bg-blue-500/10 border-blue-500/30") : "text-gray-400 sm:text-gray-500 bg-white/[0.02] border-white/10 hover:text-gray-200 hover:border-white/20"}`}>
              <span className={`w-1.5 h-1.5 sm:w-1 sm:h-1 touch-land:w-1.5 touch-land:h-1.5 rounded-full ${activeServer?.id === sv.id ? "bg-current" : "bg-gray-600"}`} />
              {sv.name}
            </button>
          ))}
        </div>
      )}
    </div>
  ) : null;

  /* ══════════════════════════════════════════════════════════════════ */
  // overflow-x is CLIP, not hidden: `hidden` would turn this into a scroll
  // container, which changes how fixed children behave; `clip` trims the same
  // horizontal overflow without that.
  return (
    <div className="min-h-screen bg-[#070709] text-white pb-[calc(var(--mobile-nav-height)_+_24px_+_env(safe-area-inset-bottom,0px))] sm:pb-24 font-sans [overflow-x:clip]">
      <Helmet>
        <title>{`${seoFull} — Watch Online${dlQuality ? ` & Download ${dlQuality}` : ""}`
          + `${dlLangs.length ? ` (${dlLangs.slice(0, 3).join(", ")})` : ""} | AnchorMovies`}</title>
        <meta name="description" content={seoDesc.slice(0, 300)} />
        <link rel="canonical" href={canonical} />
        <meta property="og:type" content={isTVShow ? "video.tv_show" : "video.movie"} />
        <meta property="og:title" content={`${seoFull} — Watch Online`} />
        <meta property="og:description" content={seoDesc.slice(0, 300)} />
        <meta property="og:url" content={canonical} />
        {movieMeta.poster && <meta property="og:image" content={movieMeta.poster} />}
        <meta name="twitter:card" content="summary_large_image" />
        {/* Tells Google this is a title page rather than an article, and gives
            it the name to match a query against — the release name would not. */}
        <script type="application/ld+json">{jsonLd({
          "@context": "https://schema.org",
          "@type": isTVShow ? "TVSeries" : "Movie",
          "@id": canonical,
          name: seoTitle,
          ...(seoSeason ? { seasonNumber: Number(seoSeason) } : {}),
          url: canonical,
          ...(seoYear ? { datePublished: seoYear } : {}),
          ...(movieMeta.poster ? { image: movieMeta.poster } : {}),
          ...(seoDesc ? { description: seoDesc.slice(0, 300) } : {}),
          ...((movieMeta.genres || []).length ? { genre: movieMeta.genres.slice(0, 4) } : {}),
          ...(metaLangs.length ? { inLanguage: metaLangs } : {}),
          ...(isTVShow && numberedEpisodes.length ? { numberOfEpisodes: numberedEpisodes.length } : {}),
          ...(movieMeta.imdbRating && movieMeta.imdbRating !== "0.0"
            ? { aggregateRating: { "@type": "AggregateRating", ratingValue: String(movieMeta.imdbRating), bestRating: "10", ratingCount: Math.max(1, Number(tmdbMeta?.vote_count) || 100) } } : {}),
          ...((tmdbMeta?.cast || []).length ? { actor: tmdbMeta.cast.slice(0, 8).filter((c) => c?.name).map((c) => ({ "@type": "Person", name: c.name })) } : {}),
          potentialAction: { "@type": "WatchAction", target: canonical },
        })}</script>
      </Helmet>

      {mxResolving && (
        <div className="fixed inset-0 z-[9999] bg-black/85 backdrop-blur-sm flex flex-col items-center justify-center gap-4">
          <Loader2 className="animate-spin text-blue-500" size={40} />
          <p className="text-sm text-white/70">{resolvingLabel || "Preparing MX Player stream…"}</p>
        </div>
      )}

      {directEntered && !showOverlay && !liveChannel && !mxResolving && (
        <div className="fixed inset-0 z-[990] bg-[#070709] flex flex-col items-center justify-center gap-4">
          <Loader2 className="w-9 h-9 animate-spin text-blue-500" />
          <p className="text-xs font-bold uppercase tracking-[0.25em] text-white/60">Starting player…</p>
        </div>
      )}

      {/* ── OVERLAY PLAYER ── */}
      {showOverlay && (
        <div
          className="fixed inset-0 z-[1000] bg-[#070709] flex flex-col"
          style={{
            paddingTop: "env(safe-area-inset-top)",
            paddingBottom: "env(safe-area-inset-bottom)",
            height: "100dvh",
          }}
        >

          {/* Top bar — only over an embed server, floating, so the picture fills
              the whole screen. Our player has its own back button and title. */}
          {sourceType !== "hls" && (
            <div className="absolute top-0 inset-x-0 flex items-center justify-between gap-2 px-3 sm:px-4 py-2.5 sm:py-3 bg-gradient-to-b from-black/70 to-transparent z-20 pointer-events-none [&>*]:pointer-events-auto"
              style={{ paddingTop: "calc(env(safe-area-inset-top) + 10px)" }}>
              <button onClick={closeOverlay}
                aria-label="Close player and go back"
                className="flex items-center gap-2 px-3 py-2.5 min-h-[44px] min-w-[44px] justify-center rounded-xl bg-white/5 hover:bg-white/10 active:bg-white/15 text-gray-400 hover:text-white transition-all border border-white/5 touch-manipulation">
                <ArrowLeft size={17} />
                <span className="text-xs font-bold hidden sm:inline tracking-wide">Back</span>
              </button>
              <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1 justify-center">
                <div className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse shrink-0" />
                <h2 className="text-white font-black text-[10px] sm:text-xs uppercase tracking-[0.1em] sm:tracking-[0.15em] truncate max-w-[40vw] sm:max-w-[35vw]">{movieMeta?.title || videoTitle}</h2>
              </div>
              <button onClick={() => setShowSettingsPanel(v => !v)}
                aria-label="Toggle player settings"
                className={`flex items-center gap-2 px-3 py-2.5 min-h-[44px] min-w-[44px] justify-center rounded-xl border transition-all text-xs font-bold tracking-wide touch-manipulation
                ${showSettingsPanel ? "bg-blue-600/20 border-blue-500/40 text-blue-300" : "bg-white/5 border-white/5 text-gray-400 hover:text-white hover:border-white/20"}`}>
                <Settings size={16} />
                <span className="hidden sm:inline">Settings</span>
              </button>
            </div>

          )}

          {/* The server bar is gone: our player starts on its own, and an embed
              server, when one is playing, has the switcher in its corner. */}

          {/* Player + settings */}
          <div className="flex flex-1 overflow-hidden relative min-h-0">
            <div className="flex-1 bg-black relative">
              {sourceType === "hls" ? (
                <VideoPlayer
                  inline
                  src={finalSource}
                  title={movieMeta?.title || videoTitle}
                  genres={movieMeta?.genres || []}
                  logoUrl={movieMeta?.title_logo || tmdbMeta?.title_logo || ""}
                  year={movieMeta?.year || ""}
                  imdbRating={movieMeta?.imdbRating || "0.0"}
                  poster={movieMeta?.poster || ""}
                  backdrop={movieMeta?.background || movieMeta?.cover_poster || ""}
                  description={movieMeta?.description || ""}
                  recommendations={recommendations}
                  onSelectRecommendation={(m) => { setShowOverlay(false); navigate(`/movie/${m.slug}`); }}
                  maturityRating={movieMeta?.certification || tmdbMeta?.certification || ""}
                  tmdbId={movieMeta?.tmdb_id || tmdbMeta?.tmdb_id || ""}
                  imdbId={movieMeta?.imdb_id || tmdbMeta?.imdb_id || ""}
                  episodes={movieMeta?.content_type === "tv" ? numberedEpisodes : []}
                  currentEpisodeIndex={currentEpIndex}
                  onEpisodeClick={(ep) => (ep.direct_url || ep.hls_url)
                    ? playEpisodeStream(ep)
                    : handlePlayAction(ep, "ourhls")}  /* not uploaded → AnchorHD by TMDB */
                  getNextSource={getNextEpisodeSource}
                  watchParty={party}
                  partyTitleInfo={{
                    id: String(movieMeta?.tmdb_id || movieMeta?.slug || routeSlug),
                    slug: movieMeta?.slug || routeSlug,
                    name: movieMeta?.title || videoTitle,
                    title: movieMeta?.title || videoTitle,
                    poster: movieMeta?.poster || "",
                    type: movieMeta?.content_type === "tv" ? "tv" : "movie",
                    season: currentOverlayEp ? Number(currentOverlayEp.season || 1) : null,
                    episode: currentOverlayEp ? Number(currentOverlayEp.episodeNumberInSeason || currentOverlayEp.episode || 1) : null,
                  }}
                  onPartyEpisodeSync={handlePartyEpisodeSync}
                  onRequireLogin={(ret) => navigate(buildLoginReturnUrl(ret))}
                  openPartyOnMount={Boolean(location.state?.openPartyPanel || openPartyInPlayer)}
                  startTime={resumeStart}
                  onProgress={handleProgress}
                  preferredAudioLang={preferredAudioLang}
                  profileLangs={profileLangs}
                  originalLanguage={tmdbMeta?.original_language || movieMeta?.original_language || ""}
                  resumeAudioLang={resumeAudioLang}
                  onAudioInfo={handlePlayerAudioInfo}
                  onRefreshSource={refreshSource}
                  onBufferFailover={handleBufferFailover}
                  sources={tmdbSources}
                  onSourceSelect={selectTmdbSource}
                  onBackClick={closeOverlay}
                />
              ) :
                sourceType === "movibox" ? (
                  <MoviboxFrame
                    tmdbId={movieMeta.tmdb_id}
                    tv={finalSource?.tv}
                    season={finalSource?.season}
                    episode={finalSource?.episode}
                    title={videoTitle}
                    preferredLang={preferredAudioLang}
                    onEpisode={(se, epn) => setVideoTitle(`${movieMeta.title || routeSlug} — S${se}E${epn}`)}
                    onUnavailable={() => {
                      // MoviBox doesn't have it — hand over to Mirchi rather than leave a dead screen.
                      const next = availableServers.find(sv => sv.id === "mirchi");
                      toast.info(next ? "AnchorMB couldn't find this one — trying Mirchi" : "AnchorMB couldn't find this one");
                      if (next) { setActiveServer(next); handlePlayActionRef.current?.(currentOverlayEp, "mirchi"); }
                    }}
                  />
                ) :
                  sourceType === "html" ? <div className="w-full h-full" dangerouslySetInnerHTML={{ __html: sanitizeEmbed(finalSource) }} /> :
                    sourceType === "video" ? (
                      <video
                        src={finalSource}
                        controls
                        autoPlay
                        playsInline
                        webkit-playsinline="true"
                        preload="metadata"
                        className="w-full h-full bg-black"
                      />
                    ) : (
                      <iframe
                        src={finalSource}
                        title={videoTitle}
                        className="w-full h-full border-none"
                        allowFullScreen
                        webkitallowfullscreen="true"
                        mozallowfullscreen="true"
                        allow="autoplay; encrypted-media; fullscreen; picture-in-picture; clipboard-write"
                        referrerPolicy="no-referrer-when-downgrade"
                      />
                    )}
            </div>

            {/* Corner switcher, only while an embed server is playing (never in
                our own player): the server's name, opening a list of the other
                embed servers, and Direct | Embed — Direct goes back to ours. */}
            {sourceType !== "hls" && activeServer && EMBED_IDS.has(activeServer.id) && (() => {
              const embeds = availableServers.filter((x) => EMBED_IDS.has(x.id));
              const ours = availableServers.find((x) => x.id === "ourhls");
              return (
                <div className="absolute right-3 sm:right-5 bottom-20 sm:bottom-24 z-30 flex flex-col items-end gap-2">
                  <div className="relative">
                    <button type="button" onClick={() => setEmbedMenu((o) => !o)} aria-expanded={embedMenu}
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-black/70 border border-white/15 text-white text-[11px] font-bold uppercase tracking-wider backdrop-blur-md hover:bg-black/85">
                      {activeServer.name}
                      <ChevronUp size={14} className={`transition-transform ${embedMenu ? "" : "rotate-180"}`} />
                    </button>
                    {embedMenu && (
                      <div className="absolute right-0 bottom-full mb-2 w-44 max-h-72 overflow-y-auto rounded-xl bg-[#16181f]/95 border border-white/10 shadow-2xl backdrop-blur-xl py-1">
                        {embeds.map((x) => (
                          <button key={x.id} type="button"
                            onClick={() => { setEmbedMenu(false); handleServerSwitch(x); }}
                            className={`w-full text-left px-4 py-2.5 text-sm transition-colors ${x.id === activeServer.id ? "text-blue-400 bg-blue-500/10" : "text-white/85 hover:bg-white/5"}`}>
                            {x.name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex p-1 rounded-full bg-black/70 border border-white/15 backdrop-blur-md text-[11px] font-bold uppercase tracking-wider">
                    <button type="button" disabled={!ours} onClick={() => { setEmbedMenu(false); if (ours) handleServerSwitch(ours); }}
                      className="px-3.5 py-1.5 rounded-full text-white/70 hover:text-white disabled:opacity-40">Direct</button>
                    <span className="px-3.5 py-1.5 rounded-full bg-white text-black">Embed</span>
                  </div>
                </div>
              );
            })()}

            {/* Settings panel */}
            <div
              className={`absolute top-0 right-0 h-full w-full sm:w-[340px] lg:w-[320px]
              bg-[#0a0a0c] border-l border-white/[0.04] flex flex-col overflow-hidden
              transition-transform duration-300 ease-in-out z-20
              ${showSettingsPanel ? "translate-x-0" : "translate-x-full lg:translate-x-full"}`}
              style={{ paddingBottom: showSettingsPanel ? "env(safe-area-inset-bottom)" : undefined }}
            >

              <div className="shrink-0 border-b border-white/[0.04]">
                <div className="flex items-center justify-between px-4 sm:px-5 py-4">
                  <div className="flex items-center gap-2">
                    <div className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse" />
                    <h3 className="text-white font-black text-xs uppercase tracking-[0.15em]">Player Settings</h3>
                  </div>
                  <button onClick={() => setShowSettingsPanel(false)}
                    aria-label="Close settings panel"
                    className="p-2.5 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-white/5 active:bg-white/10 text-gray-600 hover:text-white transition-all touch-manipulation">
                    <X size={16} />
                  </button>
                </div>
                <div className="flex px-3 sm:px-5 gap-1 pb-3">
                  {["cast", "settings"].map(tab => (
                    <button key={tab} onClick={() => setActiveTab(tab)}
                      className={`flex-1 py-2.5 min-h-[40px] rounded-lg text-[10px] font-black uppercase tracking-widest transition-all touch-manipulation
                        ${activeTab === tab ? "bg-white/10 text-white border border-white/10" : "text-gray-600 hover:text-gray-400"}`}>
                      {tab}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto" style={{ WebkitOverflowScrolling: "touch" }}>

                {activeTab === "cast" && (
                  <div className="p-4 space-y-4">
                    <p className="text-[9px] font-black text-gray-600 uppercase tracking-[0.2em] px-1">Starring Cast</p>
                    {(tmdbMeta?.cast || []).length > 0 ? (
                      <div className="grid grid-cols-3 gap-3">
                        {tmdbMeta.cast.slice(0, 18).map((actor, i) => (
                          <Link key={i} to={personLink(actor) || "#"} className="group flex flex-col items-center gap-2 text-center">
                            <div className="w-full aspect-square rounded-xl overflow-hidden border border-white/5 group-hover:border-blue-500/30 transition-all bg-white/5">
                              <img
                                src={actor.profile_path ? `https://image.tmdb.org/t/p/w185${actor.profile_path}` : "/default-avatar.jpg"}
                                className="w-full h-full object-cover grayscale group-hover:grayscale-0 transition-all duration-500"
                                alt={actor.name}
                                onError={e => { e.target.onerror = null; e.target.src = "/default-avatar.jpg"; }}
                              />
                            </div>
                            <span className="text-[9px] font-bold text-gray-500 group-hover:text-blue-400 transition-colors leading-tight line-clamp-2 uppercase tracking-tight">{actor.name}</span>
                            {actor.character && <span className="text-[8px] text-gray-700 line-clamp-1 w-full">{actor.character}</span>}
                          </Link>
                        ))}
                      </div>
                    ) : (
                      <div className="grid grid-cols-3 gap-3">
                        {[...Array(9)].map((_, i) => (
                          <div key={i} className="flex flex-col items-center gap-2 animate-pulse">
                            <div className="w-full aspect-square rounded-xl bg-white/5 border border-white/5" />
                            <div className="h-1.5 w-3/4 bg-white/5 rounded" />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {activeTab === "settings" && (
                  <div className="p-4 space-y-4">
                    <p className="text-[9px] font-black text-gray-600 uppercase tracking-[0.2em] px-1">Preferences</p>
                    <div className="p-4 rounded-xl bg-blue-600/5 border border-blue-500/10">
                      <div className="flex items-center gap-3">
                        <div className="p-2 rounded-lg bg-blue-600/10"><Eye size={14} className="text-blue-400" /></div>
                        <div>
                          <p className="text-[9px] text-gray-500 uppercase tracking-widest mb-0.5">Now Playing</p>
                          <p className="text-xs font-bold text-white truncate max-w-[180px]">{videoTitle}</p>
                        </div>
                      </div>
                    </div>
                    {episodes.length > 0 && (
                      <div className="rounded-xl border border-white/[0.04] overflow-hidden divide-y divide-white/[0.04]">
                        <div className="flex items-start justify-between gap-4 px-4 py-4 bg-white/[0.01]">
                          <div>
                            <p className="text-xs font-bold text-white mb-1">Spoiler Protection</p>
                            <p className="text-[10px] text-gray-600 leading-relaxed">Blur upcoming episodes</p>
                          </div>
                          <Toggle checked={spoilerProtection} onChange={setSpoilerProtection} />
                        </div>
                        <div className="flex items-start justify-between gap-4 px-4 py-4 bg-white/[0.01]">
                          <div>
                            <p className="text-xs font-bold text-white mb-1">Auto Next Episode</p>
                            <p className="text-[10px] text-gray-600 leading-relaxed">Play next automatically</p>
                          </div>
                          <Toggle checked={autoNextEpisode} onChange={setAutoNextEpisode} />
                        </div>
                      </div>
                    )}
                    <div className="space-y-2">
                      <p className="text-[9px] font-black text-gray-600 uppercase tracking-[0.2em] px-1">Stream Status</p>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="p-3 rounded-xl bg-white/[0.02] border border-white/[0.04] flex items-center gap-2">
                          <Signal size={12} className="text-green-400" /><span className="text-[10px] text-gray-400 font-bold">Connected</span>
                        </div>
                        <div className="p-3 rounded-xl bg-white/[0.02] border border-white/[0.04] flex items-center gap-2">
                          <Shield size={12} className="text-blue-400" /><span className="text-[10px] text-gray-400 font-bold">Secured</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {showSettingsPanel && (
              <div className="absolute inset-0 bg-black/70 z-10 lg:hidden backdrop-blur-sm touch-manipulation" onClick={() => setShowSettingsPanel(false)} />
            )}
          </div>
        </div>
      )}

      {/* ── NAVBAR ── */}
      {/* Clear of the site's rail on desktop, which carries the logo there.
          Transparent over top:0 hero with a soft 120px top gradient at rest,
          and fades in a dark backdrop once scrolled past 40px. */}
      <header className="fixed top-0 left-0 right-0 sm:left-[72px] z-[110] flex items-center px-4"
        style={{ paddingTop: "env(safe-area-inset-top, 0px)", height: "calc(4rem + env(safe-area-inset-top, 0px))" }}>
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute top-0 inset-x-0 h-[120px] bg-gradient-to-b from-black/60 to-transparent transition-opacity duration-300 ease-out ${headerSolid ? "opacity-0" : "opacity-100"}`}
        />
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 bg-[#070709]/95 border-b border-white/[0.06] shadow-[0_8px_24px_rgba(0,0,0,0.35)] transition-opacity duration-300 ease-out ${headerSolid ? "opacity-100" : "opacity-0"}`}
        />
        <div className="relative max-w-[1800px] mx-auto w-full flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button onClick={() => navigate(-1)}
              aria-label="Go back"
              className="p-2.5 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-black/30 hover:bg-black/50 active:bg-black/60 border border-white/15 transition-[transform,opacity] group touch-manipulation">
              <ArrowLeft size={18} className="text-gray-100 group-hover:text-white" />
            </button>
            {/* Fixed size and place, so the mark does not shift as it loads. */}
            <Link to="/" aria-label="Home" className="sm:hidden flex items-center h-11 shrink-0">
              <img src="/logo_39.png" width="112" height="28" className="h-7 w-auto object-contain drop-shadow-[0_1px_4px_rgba(0,0,0,0.7)]" alt="AnchorMovies" />
            </Link>
          </div>
        </div>
      </header>

      {/* ── HERO ── */}
      <div
        ref={heroRef}
        data-watch-hero="1"
        className="relative w-full overflow-hidden min-h-[62svh] sm:min-h-[80vh] lg:min-h-[86vh] touch-land:min-h-[78svh] sm:pointer-fine:pl-[72px] flex flex-col justify-end bg-[#070709]"
      >
        <div className="absolute inset-0 z-0 overflow-hidden">
          {movieMeta.background && (
            <img
              src={movieMeta.background}
              alt=""
              className={`w-full h-full object-cover transition-opacity duration-700 ${imgLoaded ? "opacity-100" : "opacity-90"}`}
              onLoad={() => setImgLoaded(true)}
            />
          )}
          {/* Full-bleed trailer starts at top:0 behind the transparent header
              and crossfades over the backdrop once playable frames arrive. */}
          {heroTrailer && allowTrailerAutoplay && !heroTrailerFailed && (
            <video
              ref={heroVideoRef}
              src={heroTrailer}
              autoPlay={heroShouldPlay}
              muted={heroMuted}
              loop
              playsInline
              preload="metadata"
              onCanPlay={() => setHeroTrailerReady(true)}
              onPlaying={() => setHeroTrailerReady(true)}
              onError={() => { setHeroTrailerFailed(true); setHeroTrailerReady(false); }}
              className={`absolute inset-0 w-full h-full object-cover scale-[1.16] sm:scale-[1.35] origin-center transition-opacity duration-700 ${heroPlaying ? "opacity-100" : "opacity-0 pointer-events-none"}`}
            />
          )}
          {/* Three directional readability gradients (right/top stay clear):
              1) Desktop left gradient covering ~55% width
              2) Phone bottom-weighted gradient covering ~65% height
              3) Bottom edge melt into #070709 over ~40% height */}
          <div
            aria-hidden="true"
            className="pointer-events-none hidden sm:block touch-land:block absolute inset-y-0 left-0 w-[55%] bg-gradient-to-r from-black/55 via-black/25 to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none sm:hidden touch-land:hidden absolute inset-x-0 bottom-0 h-[65%] bg-gradient-to-t from-[#070709] via-black/60 to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[40%] bg-gradient-to-t from-[#070709] via-[#070709]/65 to-transparent"
          />
        </div>

        {/* Where a streaming service puts them, and the only chrome the
            trailer gets. Smaller on a phone, and on the trailer strip there,
            clear of the server buttons. */}
        {heroTrailer && allowTrailerAutoplay && !heroTrailerFailed && (
          <div className="max-sm:top-[calc(4rem_+_env(safe-area-inset-top,0px)_+_8px)] max-sm:right-4 touch-land:top-[calc(4rem_+_env(safe-area-inset-top,0px)_+_8px)] touch-land:right-4 touch-land:bottom-auto absolute z-20 flex items-center gap-2 sm:top-auto sm:bottom-10 sm:right-8 sm:gap-3">
            <button onClick={() => setHeroMuted((m) => !m)} aria-label={heroMuted ? "Unmute trailer" : "Mute trailer"}
              className="group flex h-11 w-11 items-center justify-center touch-manipulation">
              <span className="flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-white/15 text-white transition-[transform,opacity,background-color] group-hover:bg-white/25 sm:h-11 sm:w-11">
                {heroMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
              </span>
            </button>
            <button onClick={() => setHeroTrailerOn((t) => !t)} aria-label={heroTrailerOn ? "Pause trailer" : "Play trailer"}
              className="group flex h-11 w-11 items-center justify-center touch-manipulation">
              <span className="flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-white/15 text-white transition-[transform,opacity,background-color] group-hover:bg-white/25 sm:h-11 sm:w-11">
                {heroTrailerOn ? <Pause size={16} /> : <Play size={16} />}
              </span>
            </button>
          </div>
        )}

        <div className="relative z-10 w-full max-w-[1800px] mx-auto px-4 sm:px-8 lg:px-12 pt-24 sm:pt-32 pb-8 sm:pb-14 touch-land:pt-20 touch-land:pb-6">

          {/* Meta */}
          <div
            onMouseLeave={() => setHeroHover(false)}
            className="w-full max-w-3xl space-y-4 sm:space-y-5 text-center lg:text-left mx-auto lg:mx-0"
          >

            {/* Title — desktop mouse hover on the logo/title reveals facts & description */}
            <div
              onMouseEnter={() => {
                if (typeof window !== "undefined" && window.matchMedia?.("(hover: hover) and (pointer: fine)").matches) {
                  setHeroHover(true);
                }
              }}
              className="inline-block max-w-full mt-6 sm:mt-10"
            >
              {movieMeta.title_logo ? (
                <img
                  src={movieMeta.title_logo}
                  alt={movieMeta.title || movieMeta.slug}
                  className="mx-auto lg:mx-0 max-h-[110px] sm:max-h-24 lg:max-h-32 touch-land:max-h-16 w-auto max-w-[70vw] sm:max-w-[380px] lg:max-w-[460px] touch-land:max-w-[260px] object-contain drop-shadow-2xl"
                  onError={(e) => { e.currentTarget.style.display = "none"; }}
                />
              ) : (
                <h1
                  style={{ textShadow: "0 1px 4px rgba(0,0,0,0.7)" }}
                  className="text-[28px] leading-[1.05] sm:text-4xl lg:text-5xl xl:text-6xl font-black uppercase tracking-tighter italic text-white"
                >
                  {movieMeta.title || movieMeta.slug}
                </h1>
              )}
            </div>

            {/* Facts, genres/languages, and description sit directly over the
                video with text-shadow readability and no card behind them.
                Collapse grid track height when quiet so no empty gap remains
                between the title logo and Watch Now. */}
            <div
              style={{ textShadow: "0 1px 4px rgba(0,0,0,0.7)" }}
              className={`grid transition-[grid-template-rows,opacity] duration-500 ease-out ${heroQuiet ? "!mt-0 grid-rows-[0fr] opacity-0 pointer-events-none" : "grid-rows-[1fr] opacity-100"}`}>
              <div className="min-h-0 overflow-hidden space-y-4 sm:space-y-5">
              {/* One line, not a wall of pills: the things a person checks before
              pressing play, in the order they check them. */}
              <div className="flex flex-wrap items-center justify-center lg:justify-start gap-x-3 gap-y-2 text-sm text-gray-200">
                {movieMeta.imdbRating && movieMeta.imdbRating !== "0.0" && (
                  <span className="flex items-center gap-1.5 font-bold text-white">
                    <Star size={14} className="text-white" fill="currentColor" />{movieMeta.imdbRating}
                  </span>
                )}
                {movieMeta.year && <><span className="text-white/50">•</span><span>{movieMeta.year}</span></>}
                {movieMeta.certification && (
                  <><span className="text-white/50">•</span>
                    <span className="rounded border border-white/25 px-1.5 py-0.5 text-xs">{movieMeta.certification}</span></>
                )}
                {(movieMeta.runtime || tmdbMeta?.runtime) && (
                  <><span className="text-white/50">•</span>
                    <span>{(() => {
                      const m = movieMeta.runtime || tmdbMeta.runtime;
                      return `${Math.floor(m / 60) ? `${Math.floor(m / 60)}h ` : ""}${m % 60}m`;
                    })()}</span></>
                )}
                {live && (
                  <span className={`ml-1 flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[9px] font-black uppercase tracking-wider
                ${live.live ? "border-red-500 bg-red-600 text-white" : "border-red-500/30 bg-red-500/10 text-red-300"}`}>
                    <span className={`h-1.5 w-1.5 rounded-full bg-current ${live.live ? "animate-pulse" : ""}`} />
                    {live.badge}
                  </span>
                )}
              </div>

              {/* Genres, and the audio languages as links */}
              <div className="flex flex-wrap items-center justify-center lg:justify-start gap-x-3 gap-y-2 text-sm text-gray-200/90">
                {movieMeta.genres.slice(0, 3).map((g, i) => (
                  <React.Fragment key={i}>
                    {i > 0 && <span className="text-white/40">|</span>}
                    <span>{typeof g === "object" ? g.name : g}</span>
                  </React.Fragment>
                ))}
                {dlLangs.slice(0, 4).map((lang) => (
                  <Link key={lang} to={`/category/${encodeURIComponent(lang)}`}
                    className="text-xs text-blue-200 transition hover:text-white">{lang}</Link>
                ))}
              </div>

              {/* Description: max 2 lines on phones, 3 on desktop */}
              <p className="mx-auto lg:mx-0 max-w-xl text-left text-[13px] sm:text-sm leading-relaxed text-gray-100/95 line-clamp-2 sm:line-clamp-3 touch-land:line-clamp-2">
                {movieMeta.description}
              </p>
              </div>
            </div>

            {/* What to do with the film, in the order a person wants it: play
                it, keep it, take it. The circles are deliberately quiet — one
                thing on this page is the action, and it is not the download. */}
            {(() => {
              const isLive = !!(live && live.live);
              /* Our player first; Omega only when it cannot find the title. */
              const playFrom = (ep) => {
                if (isLive) { handlePlayAction(ep); return; }
                const remembered = lastPlayedServerRef.current
                  ? availableServers.find((x) => x.id === lastPlayedServerRef.current)
                  : null;
                const preferred = (pickedServerRef.current && activeServer) ? activeServer : remembered;
                const ours = orderedServers.find((x) => x.id === "ourhls") || availableServers.find((x) => x.id === "ourhls");
                const start = preferred || ours || orderedServers[0] || availableServers.find((x) => x.id === "imdb_reader");
                if (start) setActiveServer(start);
                handlePlayAction(ep, start?.id);
              };
              const rec = progressRec;
              /* The saved episode in this page's list — or, if the list no longer
                 has it, the bare season/episode, which the player still resolves. */
              const findEp = (se, en) => numberedEpisodes.find((x) => String(x.season || 1) === String(se)
                && String(x.episodeNumberInSeason || x.episode) === String(en))
                || { season: Number(se) || 1, episodeNumberInSeason: Number(en) || 1, episode: Number(en) || 1 };
              const latestEp = isTVShow && numberedEpisodes.length ? numberedEpisodes[numberedEpisodes.length - 1] : null;
              // Where to pick up: a half-watched title; for a series, a finished
              // episode with the next one queued counts too.
              let resume = null;
              if (!isLive && rec && (rec.time || 0) > 10 && !isFinished(rec)) {
                const ep = isTVShow && rec.season ? findEp(rec.season, rec.episode) : null;
                if (!isTVShow || ep) resume = {
                  ep, pct: progressPercent(rec),
                  label: isTVShow ? `Resume S${rec.season} E${rec.episode}` : "Resume"
                };
              } else if (!isLive && isTVShow && rec && hasNextEpisode(rec)) {
                const ep = findEp(rec.next.season, rec.next.episode);
                if (ep) resume = { ep, pct: 0, label: `Watch S${rec.next.season} E${rec.next.episode}` };
              }
              const showLatest = !!(resume && latestEp && resume.ep !== latestEp);
              const latestDate = latestEp?.air_date
                ? new Date(latestEp.air_date).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "";
              const primaryLabel = isLive ? live.cta : resume ? resume.label : "Watch Now";
              return (
                <div className="w-full flex flex-col gap-[10px] sm:gap-3 pt-2 items-stretch sm:items-center lg:items-start">
                  <div className="w-full grid grid-cols-2 gap-[10px] sm:flex sm:w-auto sm:flex-nowrap sm:items-center sm:justify-center lg:justify-start sm:gap-4 touch-land:flex touch-land:w-full touch-land:flex-nowrap touch-land:items-center touch-land:gap-2.5">
                    <button
                      onMouseEnter={() => preloadTitleStream()}
                      onTouchStart={() => preloadTitleStream()}
                      onClick={() => playFrom(resume ? resume.ep : (isTVShow && episodes.length > 0 ? episodes[0] : null))}
                      className={`group relative overflow-hidden order-1 col-span-2 w-full h-14 sm:w-auto sm:h-auto sm:flex-none touch-land:w-auto touch-land:flex-1 touch-land:h-11 flex items-center rounded-full pl-2 pr-4 py-1 sm:py-1.5 sm:pl-1.5 sm:pr-7 touch-land:pl-1.5 touch-land:pr-4 gap-3 sm:gap-4 touch-land:gap-2.5 transition active:scale-[0.98] touch-manipulation
                        ${isLive ? "bg-red-600 text-white hover:bg-red-500" : "bg-white text-black hover:bg-gray-200"}`}>
                      <span className={`flex h-10 w-10 sm:h-12 sm:w-12 touch-land:h-8 touch-land:w-8 shrink-0 items-center justify-center rounded-full ${isLive ? "bg-black/30" : "bg-black"}`}>
                        <Play size={16} fill="currentColor" className="ml-0.5 text-white" />
                      </span>
                      <span className="text-left leading-tight min-w-0">
                        <span className="block text-base sm:text-sm touch-land:text-sm font-bold sm:font-black tracking-tight whitespace-nowrap truncate">{primaryLabel}</span>
                        <span className={`block text-[10px] font-bold uppercase tracking-widest sm:tracking-[0.18em] whitespace-nowrap truncate ${isLive ? "text-white/70" : "text-gray-600"}`}>
                          {resume && rec?.duration ? `${Math.max(1, Math.round(timeLeft(rec) / 60))} min left` : isTVShow ? "Series" : "Movie"}
                        </span>
                      </span>
                      {/* How much is watched: the bar runs exactly that far. */}
                      {resume && resume.pct > 0 && (
                        <span className="absolute left-0 right-0 bottom-0 h-[3px] bg-black/10" aria-hidden="true">
                          <span className="block h-full bg-gradient-to-r from-[#1f80e0] to-[#2ba4ff]" style={{ width: `${resume.pct}%` }} />
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowWatchTogether(true)}
                      title="Watch together with friends"
                      className={`order-2 sm:order-3 touch-land:order-2 ${!isTVShow && !hasDownloads ? "col-span-2" : ""} h-12 sm:w-auto sm:h-14 touch-land:w-auto touch-land:h-11 flex items-center justify-center gap-2 max-[375px]:gap-1.5 sm:gap-2 touch-land:gap-2 rounded-full border border-white/20 bg-white/15 px-3 max-[375px]:px-2 sm:px-5 touch-land:px-4 text-white ${blurFineClass} transition-[transform,opacity,background-color] hover:bg-white/25 active:scale-95 touch-manipulation`}
                    >
                      <Users className="w-5 h-5 sm:w-[18px] sm:h-[18px] touch-land:w-[18px] touch-land:h-[18px] shrink-0" />
                      <span className="text-sm max-[375px]:text-[13px] sm:text-[13px] touch-land:text-xs font-semibold sm:font-bold tracking-tight whitespace-nowrap">Watch together</span>
                    </button>

                    {/* A series has a download beside every episode, so its spare
                        action adds it to the watchlist instead; a film keeps its
                        downloads here. */}
                    {isTVShow ? (
                      <button type="button" title={listed ? "In your watchlist" : "Add to watchlist"} aria-pressed={listed}
                        onClick={() => {
                          const added = toggleWatchlist({ ...movieMeta, slug: progressSlug, poster: movieMeta?.poster || tmdbMeta?.poster || "", content_type: "tv" });
                          setListed(added);
                          toast.success(added ? "Added to your watchlist" : "Removed from your watchlist");
                        }}
                        className={`order-3 sm:order-2 touch-land:order-3 shrink-0 h-12 sm:h-14 sm:w-14 touch-land:h-11 touch-land:w-auto flex items-center justify-center gap-2 max-[375px]:gap-1.5 touch-land:gap-2 rounded-full border px-3 max-[375px]:px-2 sm:px-0 touch-land:px-4 transition-[transform,opacity,background-color] active:scale-95 touch-manipulation
                          ${listed ? "border-white bg-white text-black" : `border-white/20 bg-white/15 text-white hover:bg-white/25 ${blurFineClass}`}`}>
                        {listed ? <Check className="w-5 h-5 shrink-0" /> : <Plus className="w-5 h-5 shrink-0" />}
                        <span className="sm:hidden touch-land:inline text-sm max-[375px]:text-[13px] touch-land:text-xs font-semibold tracking-tight whitespace-nowrap">
                          {listed ? "In Watchlist" : "Watchlist"}
                        </span>
                      </button>
                    ) : hasDownloads && (
                      <button onClick={() => { setDownloadEp(null); setShowDownloads(true); }} title="Download links" aria-label="Download links"
                        className={`order-3 sm:order-2 touch-land:order-3 shrink-0 h-12 sm:h-14 sm:w-14 touch-land:h-11 touch-land:w-auto flex items-center justify-center gap-2 max-[375px]:gap-1.5 touch-land:gap-2 rounded-full border border-white/20 bg-white/15 px-3 max-[375px]:px-2 sm:px-0 touch-land:px-4 text-white ${blurFineClass} transition-[transform,opacity,background-color] hover:bg-white/25 active:scale-95 touch-manipulation`}>
                        <Download className="w-5 h-5 sm:w-[19px] sm:h-[19px] touch-land:w-[18px] touch-land:h-[18px] shrink-0" />
                        <span className="sm:hidden touch-land:inline text-sm max-[375px]:text-[13px] touch-land:text-xs font-semibold tracking-tight whitespace-nowrap">Download</span>
                      </button>
                    )}
                  </div>

                  {/* A series half-watched gets a second way in: the newest episode. */}
                  {showLatest && (
                    <button type="button" onClick={() => playFrom(latestEp)}
                      className={`w-full sm:w-auto min-h-[44px] flex items-center justify-center gap-2.5 rounded-full border border-white/20 bg-white/15 hover:bg-white/25 ${blurFineClass} px-5 py-2.5 text-white text-[13px] sm:text-sm font-bold transition-[transform,opacity,background-color] active:scale-[0.98] touch-manipulation`}>
                      <Play size={14} fill="currentColor" />
                      Watch Latest Episode
                      {latestDate && <span className="font-medium text-white/60">{latestDate}</span>}
                    </button>
                  )}

                  {/* Bundled CAM / PreDVD sample screenshots extracted from sources. */}
                  {camBundle.count > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowCamShots(true)}
                      title="Preview uploaded CAM / PreDVD screenshots from all matched sources"
                      className={`w-full sm:w-auto min-h-[44px] flex items-center justify-center gap-2 rounded-full border border-amber-400/30 bg-amber-500/15 hover:bg-amber-500/25 ${blurFineClass} px-5 py-2.5 text-amber-100 text-[13px] sm:text-sm font-bold transition-[transform,opacity,background-color] active:scale-[0.98] touch-manipulation`}
                    >
                      <Camera className="w-4 h-4 text-amber-300 shrink-0" />
                      <span>Sample Screenshots</span>
                      <span className="px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-200 text-[11px] font-extrabold">
                        {camBundle.count}
                      </span>
                      {camBundle.prints[0] && (
                        <span className="hidden min-[380px]:inline text-[11px] font-semibold text-amber-200/80 uppercase tracking-wider">
                          · {camBundle.prints[0]}
                        </span>
                      )}
                    </button>
                  )}
                </div>
              );
            })()}



            {/* Phone/touch-land keep the admin servers card inside the hero stack;
                desktop & tablet render it directly below the hero over #070709. */}
            {isPhoneServerLayout && adminServersSection}
          </div>
        </div>
      </div>

      {/* Everything from here rides over the pinned hero: z-10 against the
          hero's z-0, and an opaque floor so the artwork does not show through
          as the catalogue travels up across it. */}
      <div className="relative z-10 bg-[#070709] sm:pointer-fine:pl-[72px]">

        {!isPhoneServerLayout && adminServersSection && (
          <div className="max-w-[1800px] mx-auto px-4 sm:px-8 lg:px-12 pt-6 pb-2">
            {adminServersSection}
          </div>
        )}

        {/* Centered high-impression ad banner */}
        <MbidadmBanner />

        {/* ── MAIN CONTENT ── */}
        <main className="relative max-w-[1800px] mx-auto px-4 sm:px-6 py-12 space-y-20 z-10">

          {/* Continue Watching */}
          {continueList.filter(r => r.slug !== movieMeta?.slug).length > 0 && (
            <div className="space-y-6">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-xl bg-blue-600/10 border border-blue-500/10"><Clock size={18} className="text-blue-400" /></div>
                <h2 className="text-base font-black uppercase tracking-[0.15em] text-white">Continue Watching</h2>
              </div>
              <div className="flex gap-4 overflow-x-auto pb-2 -mx-1 px-1">
                {continueList.filter(r => r.slug !== movieMeta?.slug).map((r) => {
                  const next = hasNextEpisode(r);
                  const minsLeft = Math.ceil(timeLeft(r) / 60);
                  const goPlay = () => resumeItem(next ? { ...r, season: r.next.season, episode: r.next.episode, time: 0 } : r);
                  return (
                    <div key={r.slug} className="relative shrink-0 w-48 sm:w-56 cursor-pointer group" onClick={goPlay}>
                      <div className="relative aspect-video rounded-xl overflow-hidden bg-gray-800 border border-white/10">
                        <img src={r.backdrop || r.poster || "/default-cover.jpg"} alt={r.title} className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity" onError={(e) => { if (!e.currentTarget.src.endsWith("/default-cover.jpg")) e.currentTarget.src = "/default-cover.jpg"; }} />
                        <ContinueCardOverlay item={r} compact showPlay={!next} />
                        {next && (
                          <span className="absolute top-1.5 left-1.5 z-20 flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-600 text-white text-[10px] font-black uppercase pointer-events-none">
                            <Play size={11} fill="white" /> Next Episode
                          </span>
                        )}
                        <button onClick={(e) => { e.stopPropagation(); removeContinueItem(r.slug); }} className="absolute top-1.5 right-1.5 z-20 p-1 rounded-full bg-black/60 text-white/70 hover:text-white opacity-0 group-hover:opacity-100 transition-opacity"><X size={12} /></button>
                        {!next && <div className="absolute bottom-0 inset-x-0 h-1 bg-white/15 z-20"><div className="h-full bg-blue-500" style={{ width: `${progressPercent(r)}%` }} /></div>}
                      </div>
                      <p className="mt-2 text-xs font-bold text-white truncate">{r.title || r.slug}</p>
                      <p className="mt-0.5 text-[10px] font-black uppercase tracking-wider">
                        {r.content_type === "tv" && r.episode && <span className="text-blue-400">S{r.season} · E{r.episode} </span>}
                        {next ? <span className="text-green-400">· Up next E{r.next.episode}</span> : (minsLeft > 0 && <span className="text-gray-500">· {minsLeft}m left</span>)}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ── Collection ───────────────────────────────────────────────────
            A film that belongs to a series of films, offered after whatever
            the viewer already had going — it belongs with the other ways on
            from this page, not stacked against the title in the hero. */}
          {movieMeta.collection && (
            <div>
              <div className="flex items-center gap-2.5 mb-3">
                <div className="w-1 h-4 bg-blue-600 rounded-full" />
                <h2 className="text-base font-black uppercase tracking-[0.15em] text-white">Collection</h2>
              </div>
              <Link to={`/collection/${movieMeta.collection.id}`}
                className="group relative flex items-center gap-4 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04] p-4 transition hover:border-white/25 hover:bg-white/[0.08]">
                {movieMeta.collection.backdrop && (
                  <img src={movieMeta.collection.backdrop} alt="" aria-hidden="true"
                    className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20 transition duration-500 group-hover:opacity-30" />
                )}
                {movieMeta.collection.poster && (
                  <img src={movieMeta.collection.poster} alt=""
                    className="relative z-10 h-20 w-14 shrink-0 rounded-lg object-cover shadow-lg sm:h-24 sm:w-16" />
                )}
                <span className="relative z-10 min-w-0 flex-1">
                  <span className="block text-[9px] font-black uppercase tracking-[0.2em] text-gray-400">Part of a collection</span>
                  <span className="block truncate text-base font-bold text-white sm:text-lg">{movieMeta.collection.name}</span>
                  <span className="mt-0.5 block text-xs text-gray-400 group-hover:text-white">Every film in the series →</span>
                </span>
              </Link>
            </div>
          )}

          {/* Episodes — a list (thumbnail, number, title, synopsis) or a grid, with a
            season picker, a search, and oldest/newest first. Clicking an episode
            plays it as before; the ⌄ beside it opens every server for it, and
            the arrow opens the downloads. The view is remembered per viewer. */}
          {episodes.length > 0 && (() => {
            const season = groupedEpisodes[activeSeason] || Object.values(groupedEpisodes)[0];
            const q = epQuery.trim().toLowerCase();
            const shown = (season?.episodes || [])
              .filter((ep) => !q || String(ep.episodeNumberInSeason) === q
                || `${ep.title || ep.name || ""} ${ep.description || ep.overview || ""}`.toLowerCase().includes(q))
              .slice().sort((a, b) => (epSortDesc ? -1 : 1) * ((a.episodeNumberInSeason || 0) - (b.episodeNumberInSeason || 0)));
            const keyOf = (ep) => `${ep.season || 1}-${ep.episodeNumberInSeason || ep.episode}`;
            /* An episode TMDB has no picture for (a season it has not added, a
               nightly show's latest) takes the show's own cover — the same art
               its live card shows — rather than an empty box. */
            const showArt = [movieMeta.background, movieMeta.cover_poster, movieMeta.poster].find((u) => u && !/default-(cover|poster)/.test(u)) || null;
            const thumbOf = (ep) => ep.thumbnail || (ep.still_path ? (ep.still_path.startsWith("http") ? ep.still_path : `https://image.tmdb.org/t/p/w300${ep.still_path}`) : null) || showArt;
            const upcoming = (ep) => ep.air_date && new Date(ep.air_date) > new Date();
            const hidden = (ep) => spoilerProtection && upcoming(ep);
            const play = (ep) => {
              setOpenDropdown(null);
              // AnchorMB/AnchorTMV/HDPlay4u chosen: every episode plays there.
              if (activeServer?.id === "movibox" || activeServer?.id === "tamilmv" || activeServer?.id === "hdplay4u") { handlePlayAction(ep, activeServer.id); return; }
              // Priority: AnchorHD (our own HLS) → AnchorHD by TMDB id → Omega.
              // The uploaded embed (Multi Audio) is never opened automatically — it
              // is the very last resort, only when there is no stream and no id for
              // a server at all (clicking an episode used to open the raw iframe).
              if (ep.hasDirect) { handlePlayAction(ep, "ourhls"); return; }
              if (movieMeta?.tmdb_id) { handlePlayAction(ep, "ourhls"); return; }
              if (movieMeta?.imdb_id) { handlePlayAction(ep, "imdb_reader"); return; } // Omega
              if (ep.hasEmbed) { handlePlayAction(ep, "embed"); return; }  // last resort
              handlePlayAction(ep, "imdb_reader");
            };
            const serverPicker = (ep) => {
              const cc = {
                green: "bg-green-500/10 text-green-400 border-green-500/20 hover:border-green-500/40 hover:bg-green-500/15",
                yellow: "bg-yellow-500/10 text-yellow-400 border-yellow-500/20 hover:border-yellow-500/40 hover:bg-yellow-500/15",
                indigo: "bg-indigo-500/10 text-indigo-400 border-indigo-500/20 hover:border-indigo-500/40 hover:bg-indigo-500/15",
                rose: "bg-rose-500/10 text-rose-400 border-rose-500/20 hover:border-rose-500/40 hover:bg-rose-500/15",
                purple: "bg-purple-500/10 text-purple-400 border-purple-500/20 hover:border-purple-500/40 hover:bg-purple-500/15",
                blue: "bg-blue-500/10 text-blue-400 border-blue-500/20 hover:border-blue-500/40 hover:bg-blue-500/15",
                cyan: "bg-cyan-500/10 text-cyan-400 border-cyan-500/20 hover:border-cyan-500/40 hover:bg-cyan-500/15",
                orange: "bg-orange-500/10 text-orange-400 border-orange-500/20 hover:border-orange-500/40 hover:bg-orange-500/15",
                pink: "bg-pink-500/10 text-pink-400 border-pink-500/20 hover:border-pink-500/40 hover:bg-pink-500/15",
                amber: "bg-amber-500/10 text-amber-400 border-amber-500/20 hover:border-amber-500/40 hover:bg-amber-500/15",
              };
              return (
                <div className="mt-2 p-3 rounded-2xl bg-[#0a0a0d] border border-white/[0.06] grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    ...(ep.hasDirect || movieMeta.tmdb_id ? [{ id: "ourhls", label: "AnchorHD", color: "green" }] : []),
                    ...(movieMeta.tmdb_id || movieMeta.imdb_id ? [{ id: "hdplay4u", label: "HDPlay4u", color: "amber" }] : []),
                    ...(movieMeta.mx_web_url || movieMeta.mx_id ? [{ id: "mx", label: "MX Player", color: "green" }] : []),
                    { id: "imdb_reader", label: "Omega", color: "yellow" },
                    { id: "mirchi", label: "Mirchi", color: "rose" },
                    { id: "vidify", label: "Vidify", color: "purple" },
                    { id: "videasy", label: "VidEasy", color: "blue" },
                    { id: "vidup", label: "VidUp", color: "cyan" },
                    { id: "tmdb", label: "Alpha", color: "blue" },
                    { id: "2embed", label: "Prime", color: "orange" },
                    { id: "modiplay", label: "Nova", color: "pink" },
                    // Our uploaded embed, dead last — never the default, chosen only on purpose.
                    { id: "embed", label: "Multi Audio", color: "indigo" },
                  ].filter((srv) => srv.id !== "embed" || !!(ep.html || ep.html_code)).map((srv) => (
                    <button key={srv.id} onClick={() => handlePlayAction(ep, srv.id)}
                      className={`py-3 px-3 min-h-[44px] rounded-xl text-[10px] font-black uppercase tracking-wider border transition-all active:scale-95 touch-manipulation ${cc[srv.color]}`}>
                      {srv.label}
                    </button>
                  ))}
                </div>
              );
            };
            const thumb = (ep, className = "") => (
              <div className={`relative shrink-0 aspect-video rounded-xl overflow-hidden bg-white/5 ring-1 ring-white/10 ${className}`}>
                {thumbOf(ep) && (
                  <img src={thumbOf(ep)} alt="" loading="lazy"
                    className={`absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-105 ${hidden(ep) ? "blur-md scale-110" : ""}`}
                    onError={(e) => { const i = e.currentTarget; if (showArt && i.src !== showArt) i.src = showArt; else i.style.display = "none"; }} />
                )}
                <span className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/30">
                  <span className="p-2.5 rounded-full bg-white/90 text-black"><Play size={16} fill="currentColor" /></span>
                </span>
                <span className="absolute left-2 bottom-2 min-w-[26px] h-[26px] px-1.5 rounded-md bg-black/80 text-white text-[13px] font-bold flex items-center justify-center">
                  {ep.episodeNumberInSeason}
                </span>
              </div>
            );
            const actions = (ep, k) => (
              <div className="flex items-center gap-1 shrink-0">
                {hasDownloads && (
                  <button type="button" onClick={(e) => { e.stopPropagation(); setDownloadEp({ season: Number(ep.season) || 1, ep: Number(ep.episodeNumberInSeason) || null }); setShowDownloads(true); }} aria-label="Downloads" title="Download"
                    className="p-2.5 rounded-full text-gray-400 hover:text-white hover:bg-white/10 transition-colors"><Download size={18} /></button>
                )}
                <button type="button" onClick={(e) => { e.stopPropagation(); setOpenDropdown(openDropdown === k ? null : k); }}
                  aria-label="All servers for this episode" title="All servers"
                  className={`p-2.5 rounded-full transition-colors ${openDropdown === k ? "text-blue-400 bg-blue-500/10" : "text-gray-400 hover:text-white hover:bg-white/10"}`}>
                  <ChevronDown size={18} className={`transition-transform ${openDropdown === k ? "rotate-180" : ""}`} />
                </button>
              </div>
            );
            const synopsis = (ep) => hidden(ep)
              ? `Coming ${new Date(ep.air_date).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`
              : (ep.description || ep.overview || "");

            return (
              <div className="space-y-5 scroll-mt-24" id="episodes-section">
                <div className="flex items-baseline gap-3">
                  <h2 className="text-2xl sm:text-3xl font-bold text-white">Episodes</h2>
                  <span className="text-sm text-gray-500">{episodes.length}</span>
                </div>

                {/* Season · search · sort · list/grid */}
                <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                  <div className="relative">
                    <select value={activeSeason} onChange={(e) => { setActiveSeason(e.target.value); setOpenDropdown(null); }}
                      aria-label="Season"
                      className="appearance-none h-11 pl-4 pr-10 rounded-xl bg-white/[0.04] border border-white/10 text-white text-sm font-medium focus:outline-none focus:border-white/30 cursor-pointer">
                      {Object.keys(groupedEpisodes).map((sk) => (
                        <option key={sk} value={sk} className="bg-gray-900">{groupedEpisodes[sk].name}</option>
                      ))}
                    </select>
                    <ChevronDown size={16} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
                  </div>
                  <label className="relative flex-1 min-w-[160px] max-w-md order-last sm:order-none basis-full sm:basis-auto">
                    <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500" />
                    <input value={epQuery} onChange={(e) => setEpQuery(e.target.value)} placeholder="Search episode..."
                      className="w-full h-11 pl-10 pr-3 rounded-xl bg-white/[0.04] border border-white/10 text-white text-sm placeholder-gray-500 focus:outline-none focus:border-white/30" />
                  </label>
                  <button type="button" onClick={() => setEpSortDesc((d) => !d)} aria-label={epSortDesc ? "Newest first" : "Oldest first"}
                    title={epSortDesc ? "Newest first" : "Oldest first"}
                    className="h-11 w-11 flex items-center justify-center rounded-xl bg-white/[0.04] border border-white/10 text-gray-300 hover:text-white">
                    {epSortDesc ? <ArrowUpNarrowWide size={18} /> : <ArrowDownNarrowWide size={18} />}
                  </button>
                  <div className="flex h-11 p-1 rounded-xl bg-white/[0.04] border border-white/10">
                    {[["list", LayoutList, "List"], ["grid", LayoutGrid, "Grid"]].map(([v, Icon, label]) => (
                      <button key={v} type="button" onClick={() => setEpView(v)} aria-label={label} aria-pressed={epView === v}
                        className={`w-10 flex items-center justify-center rounded-lg transition-colors ${epView === v ? "bg-white/15 text-white" : "text-gray-500 hover:text-gray-200"}`}>
                        <Icon size={17} />
                      </button>
                    ))}
                  </div>
                </div>

                {shown.length === 0 && <p className="text-sm text-gray-500 py-6">No episode matches “{epQuery}”.</p>}

                {epView === "list" ? (
                  <div className="space-y-3">
                    {shown.map((ep) => {
                      const k = keyOf(ep);
                      return (
                        <div key={k}>
                          <div onClick={() => play(ep)} role="button" tabIndex={0}
                            onKeyDown={(e) => { if (e.key === "Enter") play(ep); }}
                            className={`group flex items-center gap-3 sm:gap-5 p-2.5 sm:p-3 rounded-2xl border cursor-pointer transition-colors touch-manipulation
                          ${openDropdown === k ? "bg-white/[0.05] border-white/15" : "bg-white/[0.02] border-white/[0.07] hover:bg-white/[0.05] hover:border-white/15"}`}>
                            {thumb(ep, "w-32 sm:w-52 md:w-60")}
                            <div className="flex-1 min-w-0">
                              <h4 className="text-[15px] sm:text-lg font-semibold text-white line-clamp-1">{ep.title || ep.name || `Episode ${ep.episodeNumberInSeason}`}</h4>
                              {ep.air_date && !hidden(ep) && (
                                <p className="text-[11px] text-gray-500 mt-0.5">{new Date(ep.air_date).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}{ep.runtime ? ` · ${ep.runtime} min` : ""}</p>
                              )}
                              {synopsis(ep) && <p className="mt-1 sm:mt-2 text-[12px] sm:text-[15px] text-gray-400 leading-relaxed line-clamp-2">{synopsis(ep)}</p>}
                            </div>
                            {actions(ep, k)}
                          </div>
                          {openDropdown === k && serverPicker(ep)}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 min-[480px]:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-x-4 gap-y-6">
                    {shown.map((ep) => {
                      const k = keyOf(ep);
                      return (
                        <div key={k} className="min-w-0">
                          <div onClick={() => play(ep)} role="button" tabIndex={0}
                            onKeyDown={(e) => { if (e.key === "Enter") play(ep); }} className="group cursor-pointer">
                            {thumb(ep, "w-full")}
                            <div className="flex items-start gap-2 mt-2.5">
                              <div className="flex-1 min-w-0">
                                <h4 className="text-[15px] font-semibold text-white line-clamp-1">{ep.title || ep.name || `Episode ${ep.episodeNumberInSeason}`}</h4>
                                {synopsis(ep) && <p className="mt-1 text-[13px] text-gray-400 leading-relaxed line-clamp-2">{synopsis(ep)}</p>}
                              </div>
                              {actions(ep, k)}
                            </div>
                          </div>
                          {openDropdown === k && serverPicker(ep)}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}

          {/* ── Top Cast ──
             The genre/origin strip and the second copy of the server grid used
             to sit here. Both were duplicates — genres and the release year are
             already in the hero, and every server is one tap away in the strip
             under the poster — so the space goes to the cast instead. */}
          {(tmdbMeta?.cast || []).length > 0 && (
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-xl bg-blue-600/10 border border-blue-500/10"><Users size={18} className="text-blue-400" /></div>
                <div>
                  <h2 className="text-base font-black uppercase tracking-[0.15em] text-white">Top Cast</h2>
                  <p className="text-[10px] text-gray-600 font-bold">{tmdbMeta.cast.length} billed</p>
                </div>
              </div>

              {/* Small round faces in one row that scrolls — the cast is a
                detail of the page, not its main event. */}
              <div
                className="flex gap-4 sm:gap-5 overflow-x-auto pb-2 -mx-4 px-4 sm:mx-0 sm:px-0 scrollbar-hide"
                style={{ WebkitOverflowScrolling: "touch" }}
              >
                {tmdbMeta.cast.slice(0, 12).map((actor, i) => (
                  <Link key={i} to={personLink(actor) || "#"} title={`${actor.name} — see their movies`} className="group block w-[76px] sm:w-[92px] shrink-0 text-center">
                    <div className="mx-auto w-[72px] h-[72px] sm:w-[88px] sm:h-[88px] rounded-full overflow-hidden bg-white/[0.03] border border-white/[0.08] group-hover:border-blue-500/40 transition-colors">
                      <img
                        src={actor.profile_url || (actor.profile_path ? `https://image.tmdb.org/t/p/w300${actor.profile_path}` : "/default-avatar.jpg")}
                        alt={actor.name}
                        loading="lazy"
                        className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                        onError={e => { e.target.onerror = null; e.target.src = "/default-avatar.jpg"; }}
                      />
                    </div>
                    <p className="mt-2 text-[11px] font-bold text-white group-hover:text-blue-300 transition-colors leading-tight line-clamp-2">{actor.name}</p>
                    {actor.character && (
                      <p className="mt-0.5 text-[10px] text-gray-500 leading-tight line-clamp-1">{actor.character}</p>
                    )}
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Downloads */}
          {/* The links, as a dialog. They used to be a column below the page,
            so a page about a film was mostly a list of links to it. */}
          {showDownloads && hasDownloads && (
            /* One scroller — the panel — instead of the whole overlay scrolling
               under a full-screen blur with lists that scrolled inside it. The
               page behind is held still (see the effect on showDownloads), the
               scroll stops at the panel's ends rather than carrying on into the
               page, and the header with Close stays put. A bottom sheet on a
               phone. */
            <div className="fixed inset-0 z-[700] flex items-end sm:items-center justify-center sm:p-6" role="dialog" aria-modal="true" aria-label="Downloads">
              <div className="absolute inset-0 bg-black/80 sm:backdrop-blur-sm" onClick={() => setShowDownloads(false)} />
              <div className="relative z-10 w-full max-w-4xl max-h-[88dvh] sm:max-h-[86vh] overflow-y-auto overscroll-contain
                            rounded-t-2xl sm:rounded-2xl border border-white/10 bg-[#0f0f14] px-5 sm:px-7 pb-6 sm:pb-7 shadow-2xl"
                style={{ WebkitOverflowScrolling: "touch" }}>
                <div className="sticky top-0 z-20 -mx-5 sm:-mx-7 px-5 sm:px-7 py-3.5 mb-4 flex items-center justify-between
                              bg-[#0f0f14]/95 backdrop-blur-md border-b border-white/[0.06]">
                  <span className="sm:hidden mx-auto absolute left-1/2 -translate-x-1/2 top-1.5 h-1 w-10 rounded-full bg-white/15" aria-hidden="true" />
                  <span className="flex items-center gap-3 min-w-0 flex-wrap">
                    <span className="text-sm font-black uppercase tracking-[0.15em] text-white">Downloads{downloadEp?.ep ? ` · S${downloadEp.season} E${downloadEp.ep}` : ""}</span>
                    {downloadEp?.ep && (
                      <button type="button" onClick={() => setDownloadEp(null)}
                        className="text-[11px] font-bold text-gray-400 hover:text-white underline underline-offset-2">All episodes</button>
                    )}
                    {camBundle.count > 0 && (
                      <button type="button" onClick={() => setShowCamShots(true)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-400/30 text-amber-200 hover:bg-amber-500/25 text-[11px] font-bold transition-colors">
                        <Camera size={12} className="text-amber-300" />
                        <span>Screenshots ({camBundle.count})</span>
                      </button>
                    )}
                  </span>
                  <button onClick={() => setShowDownloads(false)} aria-label="Close"
                    className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-white/5 text-gray-300 transition hover:bg-white/15 hover:text-white">
                    <X size={16} />
                  </button>
                </div>
                <div id="download-section" className="space-y-5 scroll-mt-24">
                  {movieMeta.download_links?.length > 0 && (<>
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-xl bg-green-600/10 border border-green-500/10"><Database size={18} className="text-green-400" /></div>
                      <div>
                        <h2 className="text-base font-black uppercase tracking-[0.15em] text-white">Downloads</h2>
                        <p className="text-[10px] text-gray-600 font-bold">{movieMeta.download_links.length} quality options</p>
                      </div>
                    </div>
                    <div className="space-y-6">
                      {sortDownloadBlocks(movieMeta.download_links).map((block, idx) => {
                        // Read what the file actually is from its name — resolution,
                        // source, codec, languages, audio, subs, size — for a clear view.
                        const meta = parseFileMeta(fileNameOf(block.links?.[0] || {}, block) + " " + (block.quality || ""));
                        const langCount = meta.languages.list.length;
                        const badge = "text-[10px] font-black uppercase tracking-wider px-2 py-1 rounded-md border";
                        return (
                          <div key={idx} className="space-y-3">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="w-1.5 h-1.5 rounded-full bg-green-400 shrink-0" />
                              {/* Lead with the block's own label — for a series it carries
                        "S01 · Episodes" / "S01 · Full Season", which the parsed
                        badges don't. Fall back to the parsed quality otherwise. */}
                              <span className={`${badge} bg-green-500/10 text-green-400 border-green-500/20`}>{block.quality || meta.quality}</span>
                              {meta.source && !/(web-?dl|hdrip|bluray|predvd|hdtc)/i.test(block.quality || "") &&
                                <span className={`${badge} bg-blue-500/10 text-blue-400 border-blue-500/20`}>{meta.source}</span>}
                              {meta.codec &&
                                <span className={`${badge} bg-white/5 text-gray-400 border-white/10`}>{meta.codec}</span>}
                              {langCount > 0 &&
                                <span className={`${badge} bg-purple-500/10 text-purple-300 border-purple-500/20`}
                                  title={meta.languages.list.join(", ")}>
                                  {langCount === 1 ? meta.languages.list[0] : `${langCount} Languages`}
                                </span>}
                              {langCount === 0 && meta.languages.label &&
                                <span className={`${badge} bg-purple-500/10 text-purple-300 border-purple-500/20`}>{meta.languages.label}</span>}
                              {meta.audio &&
                                <span className={`${badge} bg-white/5 text-gray-400 border-white/10`}>{meta.audio}</span>}
                              {meta.subs &&
                                <span className={`${badge} bg-white/5 text-gray-400 border-white/10`}>ESub</span>}
                              <span className="ml-auto text-[10px] font-bold text-gray-600">{meta.size || block.size}</span>
                            </div>
                            {langCount > 1 && (
                              <p className="text-[10px] text-gray-500 -mt-1 pl-3.5">{meta.languages.list.join(" · ")}</p>
                            )}
                            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                              {sortEpisodeLinks(block.links)?.map((link, i) => (
                                /* rel is "noopener" WITHOUT "noreferrer": the Cloudflare worker
                                   checks the Referer and answers "Forbidden origin" without one,
                                   so noreferrer would 403 every download. noopener still stops the
                                   opened tab reaching back through window.opener. */
                                <a key={i} href={(link.path && signedLinks[link.path]) || link.url} target="_blank" rel="noopener"
                                  // A path with no signature yet is not a working link — wait for it
                                  // rather than sending someone to a 403.
                                  /* Only dead if there is nothing to fall back to. A failed
                                     or still-pending signature used to disable the button even
                                     when the entry carried a perfectly good url. */
                                  aria-disabled={!!link.path && !signedLinks[link.path] && !link.url}
                                  onClick={e => { if (link.path && !signedLinks[link.path] && !link.url) e.preventDefault(); }}
                                  className="group p-4 min-h-[44px] rounded-xl bg-white/[0.02] border border-white/[0.04] hover:border-green-500/30 hover:bg-green-500/5 transition-all flex items-center gap-3 active:scale-[0.98] touch-manipulation">
                                  <div className="p-2 rounded-lg bg-green-500/10 text-green-400 group-hover:bg-green-500/20 transition-colors"><Download size={14} /></div>
                                  <p className="text-xs font-bold text-gray-300 group-hover:text-white transition-colors uppercase tracking-wide">{link.label}</p>
                                </a>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>)}
                  {/* Direct Tamil MP4s appear immediately ahead of other servers when Tamil-only. */}
                  {hasOwnDownloads && (moviesdaDl.loading || moviesdaDl.streams.length > 0) && <div className="h-px bg-white/[0.06]" />}
                  <MoviesdaDownloads state={moviesdaDl} serverNo={serverNos.moviesda} />
                  {(hasOwnDownloads || moviesdaDl.streams.length > 0) && (tmv.loading || tmv.files.length > 0) && <div className="h-px bg-white/[0.06]" />}
                  {/* Every source past our own is "Server N", numbered down the
                dialog as each one shows. */}
                  <TamilmvDownloads state={tmv} serverNo={serverNos.tmv} />
                  {(hasOwnDownloads || moviesdaDl.streams.length > 0 || tmv.files.length > 0) && (bolly.loading || bolly.files.length > 0) && <div className="h-px bg-white/[0.06]" />}
                  <BollyflixDownloads state={bolly} serverNo={serverNos.bolly} empty={hasOwnDownloads || moviesdaDl.loading || moviesdaDl.streams.length || tmv.loading || tmv.files.length || hdhub.loading || hdhub.files.length || i4m.loading || i4m.posts.length ? "" : "No downloads for this title yet."} />
                  {(hasOwnDownloads || bolly.loading || bolly.files.length > 0) && (hdhub.loading || hdhub.files.length > 0) && <div className="h-px bg-white/[0.06]" />}
                  <HdhubDownloads state={hdhub} serverNo={serverNos.hdhub} episode={downloadEp?.ep || null} />
                  {(hasOwnDownloads || bolly.files.length > 0 || hdhub.loading || hdhub.files.length > 0) && (i4m.loading || i4m.posts.length > 0) && <div className="h-px bg-white/[0.06]" />}
                  <India4moviesDownloads state={i4m} serverNo={serverNos.i4m} episode={downloadEp?.ep || null} season={downloadEp?.season || null} />
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      <CamScreenshotsModal
        open={showCamShots}
        onClose={() => setShowCamShots(false)}
        title={movieMeta?.title || ""}
        bundle={camBundle}
      />

      <WatchTogetherModal
        open={showWatchTogether}
        currentSlug={movieMeta?.slug || routeSlug}
        currentTmdbId={movieMeta?.tmdb_id || tmdbMeta?.tmdb_id || ""}
        movieTitle={movieMeta?.title || ""}
        onClose={() => setShowWatchTogether(false)}
        onRequireLogin={(ret) => {
          setShowWatchTogether(false);
          navigate(buildLoginReturnUrl(ret));
        }}
        onJoinRoom={({ code: joinedCode, dest, sameMovie }) => {
          setShowWatchTogether(false);
          if (dest?.isLive && dest?.liveUrl) {
            party.disconnect();
            navigate(dest.liveUrl, { state: dest.watchState });
            return;
          }
          if (!sameMovie && dest?.targetSlug) {
            party.disconnect();
            navigate(`/watch/${dest.targetSlug}`, { state: dest.watchState });
            return;
          }
          if (!dest?.targetSlug) {
            navigate(`/party/${joinedCode}`);
            return;
          }
          joinedPartyRef.current = joinedCode;
          setOpenPartyInPlayer(false);
          party.connect(joinedCode, { ready: false });
          const defaultEp = isTVShow && episodes.length > 0
            ? (dest.autoPlayEpisode
                ? (numberedEpisodes.find((x) =>
                    String(x.season || 1) === String(dest.autoPlayEpisode.season || 1) &&
                    String(x.episodeNumberInSeason || x.episode) === String(dest.autoPlayEpisode.episode))
                  || { season: dest.autoPlayEpisode.season || 1, episodeNumberInSeason: dest.autoPlayEpisode.episode, episode: dest.autoPlayEpisode.episode })
                : episodes[0])
            : null;
          const ours = availableServers.find((x) => x.id === "ourhls");
          const start = ours || availableServers.find((x) => x.id === "imdb_reader") || availableServers[0];
          if (start) setActiveServer(start);
          handlePlayAction(defaultEp, live?.live ? undefined : start?.id);
        }}
        onStartCurrentParty={() => {
          setShowWatchTogether(false);
          setOpenPartyInPlayer(true);
          const defaultEp = isTVShow && episodes.length > 0 ? episodes[0] : null;
          const ours = availableServers.find((x) => x.id === "ourhls");
          const start = ours || availableServers.find((x) => x.id === "imdb_reader") || availableServers[0];
          if (start) setActiveServer(start);
          handlePlayAction(defaultEp, live?.live ? undefined : start?.id);
        }}
      />

      <LiveViewer open={!!liveChannel} title={liveChannel?.title || ""} src={liveChannel?.src || ""}
        poster={liveChannel?.poster} onClose={() => { setLiveChannel(null); setDirectEntered(false); }} />
    </div>
  );
};

export default WatchHtmlPage;
