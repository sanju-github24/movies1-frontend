import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Hls from "hls.js";
import {
  AlertCircle,
  Bookmark,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Film,
  Flame,
  Grid,
  Heart,
  LayoutGrid,
  Loader2,
  Maximize2,
  MessageCircle,
  Pause,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  User,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { backendUrl } from "../utils/api";
import FastPosterImg from "./FastPoster";

// Route every HLS playlist + segment strictly through Cloudflare Worker (zero VPS bandwidth)
const CF_WORKER = "https://jtv-proxy.sanjusanjay0444.workers.dev/";
const PH_REF = "https://www.pornhub.org/";

const toCfHlsUrl = (rawUrl) => {
  if (!rawUrl) return "";
  if (rawUrl.startsWith(CF_WORKER)) return rawUrl;
  return `${CF_WORKER}?url=${encodeURIComponent(rawUrl)}&ref=${encodeURIComponent(PH_REF)}`;
};

const QUICK_TAGS = [
  { slug: "", label: "For You" },
  { slug: "indian", label: "Indian", kind: "category" },
  { slug: "asian", label: "Asian", kind: "category" },
  { slug: "amateur", label: "Amateur", kind: "category" },
  { slug: "big-ass", label: "Big Ass", kind: "tag" },
  { slug: "big-tits", label: "Big Tits", kind: "category" },
  { slug: "blonde", label: "Blonde", kind: "category" },
  { slug: "milf", label: "MILF", kind: "category" },
  { slug: "latina", label: "Latina", kind: "category" },
  { slug: "ebony", label: "Ebony", kind: "category" },
  { slug: "lesbian", label: "Lesbian", kind: "category" },
  { slug: "threesome", label: "Threesome", kind: "category" },
  { slug: "hentai", label: "Hentai", kind: "category" },
];

function formatDuration(sec, label) {
  if (label) return label;
  const n = Number(sec) || 0;
  if (n <= 0) return "";
  const m = Math.floor(n / 60);
  const s = Math.floor(n % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function ReelSlide({
  item,
  isActive,
  muted,
  onToggleMute,
  onOpenCreator,
  onWatchFull,
  selectedQuality,
  onChangeQuality,
}) {
  const videoRef = useRef(null);
  const hlsRef = useRef(null);
  const [paused, setPaused] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [progress, setProgress] = useState(0);
  const [streamError, setStreamError] = useState("");
  const [fallbackNonce, setFallbackNonce] = useState(0);
  const [useDirectCdn, setUseDirectCdn] = useState(false);
  const useDirectRef = useRef(false);
  useDirectRef.current = useDirectCdn;

  const chosenMedia = useMemo(() => {
    const list = Array.isArray(item.media_urls) ? item.media_urls : [];
    if (selectedQuality) {
      const exact = list.find((m) => m.quality === selectedQuality);
      if (exact) return exact;
    }
    // Default to 720p for crisp fast mobile/desktop loading, else highest available
    return (
      list.find((m) => m.quality === "720p") ||
      list[0] ||
      (item.m3u8_url ? { quality: "Auto", url: item.m3u8_url } : null)
    );
  }, [item.media_urls, item.m3u8_url, selectedQuality]);

  useEffect(() => { setUseDirectCdn(false); }, [chosenMedia?.url, isActive]);

  const proxiedStreamUrl = useMemo(() => {
    if (!chosenMedia?.url) return "";
    return useDirectCdn ? chosenMedia.url : toCfHlsUrl(chosenMedia.url);
  }, [chosenMedia?.url, useDirectCdn]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return undefined;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    if (!isActive || !proxiedStreamUrl) {
      video.pause();
      video.removeAttribute("src");
      video.load();
      setPaused(false);
      setBuffering(false);
      setProgress(0);
      setStreamError("");
      return undefined;
    }

    let cancelled = false;
    setBuffering(true);
    setStreamError("");
    setPaused(false);

    if (Hls.isSupported()) {
      let netRetries = 0;
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        maxBufferLength: 18,
        maxMaxBufferLength: 30,
        maxStarvationDelay: 4,
        maxLoadingDelay: 4,
        fragLoadingMaxRetryTimeout: 25000,
        fragLoadPolicy: {
          default: {
            maxTimeToFirstByteMs: 12000,
            maxLoadTimeMs: 25000,
            timeoutRetry: { maxNumRetry: 3, retryDelayMs: 500, maxRetryDelayMs: 4000 },
            errorRetry: { maxNumRetry: 4, retryDelayMs: 500, maxRetryDelayMs: 6000 },
          },
        },
      });
      hlsRef.current = hls;
      hls.loadSource(proxiedStreamUrl);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (cancelled) return;
        video.muted = muted;
        video.play().catch(() => {
          if (!cancelled) setPaused(true);
        });
      });
      hls.on(Hls.Events.ERROR, (_ev, data) => {
        if (!data?.fatal || cancelled) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          netRetries += 1;
          if (netRetries >= 2 && !useDirectRef.current) {
            setUseDirectCdn(true);
            return;
          }
          hls.startLoad();
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          hls.recoverMediaError();
        } else {
          setStreamError("Stream unavailable");
          setBuffering(false);
        }
      });
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = proxiedStreamUrl;
      video.muted = muted;
      video.play().catch(() => {
        if (!cancelled) setPaused(true);
      });
    } else {
      setStreamError("HLS not supported in this browser");
      setBuffering(false);
    }

    return () => {
      cancelled = true;
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [isActive, proxiedStreamUrl, fallbackNonce]);

  useEffect(() => {
    const video = videoRef.current;
    if (video) video.muted = muted;
  }, [muted]);

  const togglePlay = () => {
    const video = videoRef.current;
    if (!video || !isActive) return;
    if (video.paused) {
      video.play().then(() => setPaused(false)).catch(() => {});
    } else {
      video.pause();
      setPaused(true);
    }
  };

  const handleSeek = (e) => {
    e.stopPropagation();
    const video = videoRef.current;
    if (!video || !video.duration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pct = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    video.currentTime = pct * video.duration;
    setProgress(pct * 100);
  };

  const qualities = useMemo(
    () => (Array.isArray(item.media_urls) ? item.media_urls : []),
    [item.media_urls]
  );

  return (
    <div className="snap-start snap-always shrink-0 w-full h-full flex items-center justify-center relative select-none">
      {/* Vertical 9:16 Reel Stage */}
      <div
        onClick={togglePlay}
        className="relative h-full w-full max-w-[440px] aspect-[9/16] bg-black rounded-2xl overflow-hidden ring-1 ring-white/15 shadow-2xl cursor-pointer group"
      >
        {/* Crisp poster beneath active video */}
        <FastPosterImg
          src={item.thumbnail || item.poster}
          alt={item.title}
          priority={isActive}
          className="absolute inset-0 w-full h-full object-cover"
        />

        <video
          ref={videoRef}
          playsInline
          loop
          muted={muted}
          preload={isActive ? "auto" : "none"}
          onPlaying={() => {
            setBuffering(false);
            setPaused(false);
          }}
          onWaiting={() => setBuffering(true)}
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            if (v.duration > 0) setProgress((v.currentTime / v.duration) * 100);
          }}
          className={`relative z-[1] w-full h-full object-cover transition-opacity duration-200 ${
            isActive ? "opacity-100" : "opacity-0"
          }`}
        />

        {/* Subtle gradient scrims */}
        <div className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/70 to-transparent pointer-events-none z-[2]" />
        <div className="absolute inset-x-0 bottom-0 h-52 bg-gradient-to-t from-black/95 via-black/55 to-transparent pointer-events-none z-[2]" />

        {/* Top bar: HD badge, quality switcher & mute toggle */}
        <div
          className="absolute top-3 inset-x-3 z-[4] flex items-center justify-between gap-2"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-1.5">
            {item.is_hd && (
              <span className="px-2 py-0.5 rounded-md bg-amber-500/90 text-black text-[10px] font-black tracking-wide">
                HD
              </span>
            )}
            {formatDuration(item.duration_sec, item.duration) && (
              <span className="px-2 py-0.5 rounded-md bg-black/65 backdrop-blur-sm text-white/90 text-[11px] font-semibold">
                {formatDuration(item.duration_sec, item.duration)}
              </span>
            )}
            {qualities.length > 1 && (
              <select
                value={chosenMedia?.quality || ""}
                onChange={(e) => onChangeQuality(e.target.value)}
                aria-label="Reel quality"
                className="bg-black/65 backdrop-blur-sm text-white text-[11px] font-semibold rounded-md px-2 py-0.5 ring-1 ring-white/20 focus:outline-none cursor-pointer"
              >
                {qualities.map((q) => (
                  <option key={q.quality} value={q.quality} className="bg-zinc-900">
                    {q.quality}
                  </option>
                ))}
              </select>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? "Unmute reel" : "Mute reel"}
            className="w-9 h-9 rounded-full bg-black/60 hover:bg-black/80 backdrop-blur-md ring-1 ring-white/20 flex items-center justify-center text-white transition-colors"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>

        {/* Center play/buffering feedback */}
        {(buffering || paused || streamError) && (
          <div className="absolute inset-0 z-[3] flex items-center justify-center pointer-events-none">
            {streamError ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setFallbackNonce((n) => n + 1);
                }}
                className="pointer-events-auto inline-flex items-center gap-2 px-4 py-2 rounded-full bg-black/80 ring-1 ring-white/25 text-xs font-bold text-white hover:bg-black"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry Stream
              </button>
            ) : buffering && !paused ? (
              <div className="w-12 h-12 rounded-full bg-black/55 backdrop-blur-sm flex items-center justify-center">
                <Loader2 className="w-6 h-6 text-amber-400 animate-spin" />
              </div>
            ) : paused ? (
              <div className="w-14 h-14 rounded-full bg-black/60 backdrop-blur-md ring-1 ring-white/25 flex items-center justify-center text-white">
                <Play className="w-7 h-7 fill-current ml-0.5" />
              </div>
            ) : null}
          </div>
        )}

        {/* Right vertical action rail */}
        <div
          className="absolute right-3 bottom-20 z-[4] flex flex-col items-center gap-3.5"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => item.entity_id && onOpenCreator(item)}
            title={item.creator ? `View ${item.creator} reels` : "Creator"}
            className="relative w-11 h-11 rounded-full overflow-hidden ring-2 ring-amber-400 bg-zinc-900 shrink-0 hover:scale-105 transition-transform"
          >
            <FastPosterImg
              src={item.avatar}
              alt={item.creator}
              priority={isActive}
              className="w-full h-full object-cover"
              fallback={
                <div className="w-full h-full flex items-center justify-center text-gray-400">
                  <User className="w-5 h-5" />
                </div>
              }
            />
          </button>

          <div className="flex flex-col items-center gap-0.5 text-white drop-shadow">
            <div className="w-10 h-10 rounded-full bg-black/55 backdrop-blur-sm ring-1 ring-white/15 flex items-center justify-center">
              <Heart className="w-5 h-5 text-rose-400 fill-rose-400/80" />
            </div>
            <span className="text-[11px] font-bold">{item.likes || "0"}</span>
          </div>

          <div className="flex flex-col items-center gap-0.5 text-white drop-shadow">
            <div className="w-10 h-10 rounded-full bg-black/55 backdrop-blur-sm ring-1 ring-white/15 flex items-center justify-center">
              <Bookmark className="w-5 h-5 text-amber-300" />
            </div>
            <span className="text-[11px] font-bold">{item.favorites || "0"}</span>
          </div>

          <div className="flex flex-col items-center gap-0.5 text-white drop-shadow">
            <div className="w-10 h-10 rounded-full bg-black/55 backdrop-blur-sm ring-1 ring-white/15 flex items-center justify-center">
              <MessageCircle className="w-5 h-5 text-white/90" />
            </div>
            <span className="text-[11px] font-bold">{item.comments ?? 0}</span>
          </div>

          {onWatchFull && (
            <button
              type="button"
              onClick={() => onWatchFull(item)}
              title="Open in full player"
              className="w-10 h-10 rounded-full bg-amber-500 hover:bg-amber-400 text-black flex items-center justify-center shadow-lg transition-colors"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Bottom metadata + interactive scrub bar */}
        <div
          className="absolute inset-x-0 bottom-0 z-[4] p-4 pr-16 space-y-2"
          onClick={(e) => e.stopPropagation()}
        >
          {item.creator && (
            <button
              type="button"
              onClick={() => item.entity_id && onOpenCreator(item)}
              className="inline-flex items-center gap-1.5 text-sm font-bold text-white hover:text-amber-300 transition-colors"
            >
              <span>@{item.creator}</span>
              {item.badges?.verified && <CheckCircle2 className="w-3.5 h-3.5 text-sky-400" />}
              {item.badges?.award && <Sparkles className="w-3.5 h-3.5 text-amber-400" />}
            </button>
          )}
          <p className="text-xs sm:text-sm text-white/95 font-medium line-clamp-2 leading-snug">
            {item.title}
          </p>

          {/* Scrubbing bar */}
          <div
            onClick={handleSeek}
            className="w-full h-2 flex items-center cursor-pointer pt-1"
            title="Seek"
          >
            <div className="w-full h-1 rounded-full bg-white/25 overflow-hidden">
              <div
                className="h-full bg-amber-400 transition-[width] duration-150"
                style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function PhReelsView({ onWatchFull }) {
  const [items, setItems] = useState([]);
  const [cursor, setCursor] = useState("");
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");

  const [orientation, setOrientation] = useState("straight");
  const [activeTag, setActiveTag] = useState("");
  const [activeTagKind, setActiveTagKind] = useState("category");
  const [tagInput, setTagInput] = useState("");
  const [viewMode, setViewMode] = useState("player"); // "player" | "grid"
  const [activeIndex, setActiveIndex] = useState(0);
  const [muted, setMuted] = useState(true);
  const [qualityPref, setQualityPref] = useState("720p");

  const [creatorDrawer, setCreatorDrawer] = useState(null);
  const [creatorLoading, setCreatorLoading] = useState(false);

  const feedRef = useRef(null);
  const activeReqRef = useRef(0);

  const fetchReels = useCallback(
    async ({ orient, tag, kind, nextCursor = "", append = false, refresh = false }) => {
      const reqId = ++activeReqRef.current;
      if (append) setLoadingMore(true);
      else {
        setLoading(true);
        setError("");
      }

      try {
        const params = new URLSearchParams();
        if (orient === "gay") params.set("orientation", "gay");
        if (tag) {
          params.set("tag", tag);
          if (kind) params.set("kind", kind);
        }
        if (nextCursor) params.set("cursor", nextCursor);
        if (refresh) params.set("refresh", "1");

        const res = await fetch(`${backendUrl}/api/ph/shorties?${params.toString()}`, {
          signal: AbortSignal.timeout(45000),
        });
        const data = await res.json().catch(() => ({}));
        if (reqId !== activeReqRef.current) return;
        if (!res.ok || data.ok === false) {
          throw new Error(data.error || `Request failed (${res.status})`);
        }

        const incoming = Array.isArray(data.items) ? data.items : [];
        setItems((prev) => {
          if (!append) return incoming;
          const seen = new Set(prev.map((x) => x.vkey));
          return [...prev, ...incoming.filter((x) => !seen.has(x.vkey))];
        });
        setCursor(data.next_cursor || "");
        setHasMore(Boolean(data.has_more && data.next_cursor));
        if (!append) {
          setActiveIndex(0);
          if (feedRef.current) feedRef.current.scrollTo({ top: 0 });
        }
      } catch (err) {
        if (reqId !== activeReqRef.current) return;
        if (!append) setError(err.message || "Failed to load Pornhub Shorties");
      } finally {
        if (reqId === activeReqRef.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    fetchReels({ orient: orientation, tag: activeTag, kind: activeTagKind });
  }, [orientation, activeTag, activeTagKind, fetchReels]);

  // Pre-fetch next cursor cleanly when nearing end of loaded reels
  useEffect(() => {
    if (
      viewMode === "player" &&
      !loading &&
      !loadingMore &&
      hasMore &&
      cursor &&
      items.length > 0 &&
      activeIndex >= items.length - 3
    ) {
      fetchReels({
        orient: orientation,
        tag: activeTag,
        kind: activeTagKind,
        nextCursor: cursor,
        append: true,
      });
    }
  }, [activeIndex, items.length, viewMode, loading, loadingMore, hasMore, cursor, orientation, activeTag, activeTagKind, fetchReels]);

  // Snap-scroll active slide tracker
  const handleFeedScroll = useCallback(() => {
    const el = feedRef.current;
    if (!el || !el.clientHeight) return;
    const idx = Math.round(el.scrollTop / el.clientHeight);
    if (idx >= 0 && idx < items.length && idx !== activeIndex) {
      setActiveIndex(idx);
    }
  }, [items.length, activeIndex]);

  const jumpToIndex = useCallback(
    (idx) => {
      const clamped = Math.max(0, Math.min(items.length - 1, idx));
      setActiveIndex(clamped);
      setViewMode("player");
      requestAnimationFrame(() => {
        const el = feedRef.current;
        if (el) el.scrollTo({ top: clamped * el.clientHeight, behavior: "smooth" });
      });
    },
    [items.length]
  );

  // Keyboard up/down navigation in Reels Player
  useEffect(() => {
    if (viewMode !== "player") return undefined;
    const onKeyDown = (e) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
      if (e.key === "ArrowDown" || e.key === "j") {
        e.preventDefault();
        jumpToIndex(activeIndex + 1);
      } else if (e.key === "ArrowUp" || e.key === "k") {
        e.preventDefault();
        jumpToIndex(activeIndex - 1);
      } else if (e.key === "m" || e.key === "M") {
        setMuted((m) => !m);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [viewMode, activeIndex, jumpToIndex]);

  const handleTagSubmit = (e) => {
    e.preventDefault();
    const cleaned = tagInput.trim().toLowerCase().replace(/\s+/g, "-");
    setActiveTag(cleaned);
    setActiveTagKind("tag");
  };

  const openCreatorProfile = async (reelItem) => {
    if (!reelItem?.entity_id) return;
    setCreatorDrawer({
      creator: reelItem.creator,
      avatar: reelItem.avatar,
      badges: reelItem.badges,
      subscribers: "",
      video_count: "",
      items: [],
    });
    setCreatorLoading(true);
    try {
      const params = new URLSearchParams({
        id: String(reelItem.entity_id),
        type: String(reelItem.entity_type || "Mpp"),
      });
      const res = await fetch(`${backendUrl}/api/ph/shorties/profile?${params.toString()}`, {
        signal: AbortSignal.timeout(40000),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setCreatorDrawer((prev) => ({
          ...prev,
          subscribers: data.subscribers || "",
          video_count: data.video_count || "",
          items: Array.isArray(data.items) ? data.items : [],
        }));
      }
    } catch {
      // Keep drawer with partial state cleanly
    } finally {
      setCreatorLoading(false);
    }
  };

  const playCreatorReel = async (cItem) => {
    setCreatorDrawer(null);
    const existingIdx = items.findIndex((x) => x.vkey === cItem.vkey);
    if (existingIdx !== -1) {
      jumpToIndex(existingIdx);
      return;
    }
    try {
      const res = await fetch(
        `${backendUrl}/api/ph/shorties/video/${encodeURIComponent(cItem.vkey)}?orientation=${orientation}`,
        { signal: AbortSignal.timeout(35000) }
      );
      const data = await res.json();
      if (res.ok && data.ok && data.video) {
        setItems((prev) => [data.video, ...prev.filter((x) => x.vkey !== data.video.vkey)]);
        setTimeout(() => jumpToIndex(0), 40);
      }
    } catch {
      if (onWatchFull) onWatchFull(cItem);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header controls: Orientation, Search Tag, View Toggle, Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setOrientation("straight")}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors ${
              orientation === "straight"
                ? "bg-amber-500 text-black shadow"
                : "bg-white/[0.06] text-gray-300 ring-1 ring-white/10 hover:bg-white/10"
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <Flame className="w-3.5 h-3.5" />
              Shorties
            </span>
          </button>
          <button
            type="button"
            onClick={() => setOrientation("gay")}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors ${
              orientation === "gay"
                ? "bg-amber-500 text-black shadow"
                : "bg-white/[0.06] text-gray-300 ring-1 ring-white/10 hover:bg-white/10"
            }`}
          >
            Gay Reels
          </button>

          <div className="h-5 w-px bg-white/10 mx-1 hidden sm:block" />

          <button
            type="button"
            onClick={() => setViewMode("player")}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              viewMode === "player"
                ? "bg-white text-black"
                : "bg-white/[0.06] text-gray-300 ring-1 ring-white/10 hover:bg-white/10"
            }`}
          >
            <Film className="w-3.5 h-3.5" />
            Reels Player
          </button>
          <button
            type="button"
            onClick={() => setViewMode("grid")}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              viewMode === "grid"
                ? "bg-white text-black"
                : "bg-white/[0.06] text-gray-300 ring-1 ring-white/10 hover:bg-white/10"
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            Grid ({items.length})
          </button>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <form onSubmit={handleTagSubmit} className="relative flex-1 sm:w-64">
            <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              placeholder="Tag / vibe (e.g. indian, cosplay)..."
              className="w-full bg-white/[0.05] ring-1 ring-white/10 focus:ring-amber-500/50 focus:outline-none rounded-xl pl-8 pr-7 py-1.5 text-xs text-white placeholder-gray-500"
            />
            {activeTag && (
              <button
                type="button"
                onClick={() => {
                  setTagInput("");
                  setActiveTag("");
                }}
                aria-label="Clear tag filter"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </form>

          <button
            type="button"
            disabled={loading}
            onClick={() =>
              fetchReels({
                orient: orientation,
                tag: activeTag,
                kind: activeTagKind,
                refresh: true,
              })
            }
            title="Refresh fresh reels"
            className="p-2 rounded-xl bg-white/[0.06] hover:bg-white/10 ring-1 ring-white/10 text-gray-300 hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Category / Tag Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        {QUICK_TAGS.map((t) => {
          const active = activeTag === t.slug;
          return (
            <button
              key={t.label}
              type="button"
              onClick={() => {
                setActiveTag(t.slug);
                setActiveTagKind(t.kind || "category");
                setTagInput(t.slug);
              }}
              className={`shrink-0 px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
                active
                  ? "bg-amber-500/90 text-black"
                  : "bg-white/[0.05] text-gray-300 ring-1 ring-white/10 hover:bg-white/10"
              }`}
            >
              {t.slug ? `#${t.label}` : t.label}
            </button>
          );
        })}
      </div>

      {/* States: Loading / Error / Empty / Player or Grid */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-28 text-gray-400">
          <Loader2 className="w-8 h-8 animate-spin text-amber-400 mb-3" />
          <p className="text-sm font-medium">Loading vertical reels...</p>
        </div>
      ) : error ? (
        <div className="flex flex-col items-center justify-center py-24 text-center">
          <AlertCircle className="w-10 h-10 text-red-500/80 mb-3" />
          <p className="text-sm text-gray-300 mb-4">{error}</p>
          <button
            type="button"
            onClick={() =>
              fetchReels({ orient: orientation, tag: activeTag, kind: activeTagKind, refresh: true })
            }
            className="px-4 py-2 rounded-xl bg-amber-500 text-black text-xs font-bold hover:bg-amber-400"
          >
            Retry
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-24 text-gray-400">
          <Grid className="w-10 h-10 mb-3 opacity-50" />
          <p className="text-sm">No reels found for this tag. Try another vibe or reset to For You.</p>
        </div>
      ) : viewMode === "player" ? (
        <div className="relative flex items-center justify-center">
          {/* Snap vertical scroll feed */}
          <div
            ref={feedRef}
            onScroll={handleFeedScroll}
            className="w-full h-[74vh] min-h-[520px] max-h-[820px] overflow-y-scroll snap-y snap-mandatory no-scrollbar rounded-3xl bg-black/40 ring-1 ring-white/10 py-2"
          >
            {items.map((item, idx) => (
              <ReelSlide
                key={item.vkey}
                item={item}
                isActive={idx === activeIndex && !creatorDrawer}
                muted={muted}
                onToggleMute={() => setMuted((m) => !m)}
                onOpenCreator={openCreatorProfile}
                onWatchFull={(it) =>
                  onWatchFull?.({
                    ...it,
                    id: it.vkey,
                    video_id: it.vkey,
                  })
                }
                selectedQuality={qualityPref}
                onChangeQuality={setQualityPref}
              />
            ))}

            {loadingMore && (
              <div className="snap-start h-24 flex items-center justify-center text-gray-400 gap-2 text-xs">
                <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                Loading more reels...
              </div>
            )}
          </div>

          {/* Desktop Prev / Next Navigation Arrows */}
          <div className="hidden md:flex flex-col items-center gap-2.5 ml-4">
            <button
              type="button"
              disabled={activeIndex <= 0}
              onClick={() => jumpToIndex(activeIndex - 1)}
              aria-label="Previous reel"
              className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 ring-1 ring-white/15 flex items-center justify-center text-white disabled:opacity-30 transition-all"
            >
              <ChevronUp className="w-5 h-5" />
            </button>
            <span className="text-[11px] font-bold text-gray-400 tabular-nums">
              {activeIndex + 1} / {items.length}
            </span>
            <button
              type="button"
              disabled={activeIndex >= items.length - 1 && !hasMore}
              onClick={() => jumpToIndex(activeIndex + 1)}
              aria-label="Next reel"
              className="w-11 h-11 rounded-full bg-white/10 hover:bg-white/20 ring-1 ring-white/15 flex items-center justify-center text-white disabled:opacity-30 transition-all"
            >
              <ChevronDown className="w-5 h-5" />
            </button>
          </div>
        </div>
      ) : (
        /* 9:16 Portrait Grid View */
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5">
            {items.map((item, idx) => (
              <button
                key={item.vkey}
                type="button"
                onClick={() => jumpToIndex(idx)}
                className="group relative aspect-[9/16] rounded-2xl overflow-hidden bg-black/50 ring-1 ring-white/10 hover:ring-amber-500/60 text-left transition-all"
              >
                <FastPosterImg
                  src={item.thumbnail || item.poster}
                  alt={item.title}
                  priority={idx < 12}
                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/15 to-transparent pointer-events-none" />
                <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-1">
                  {item.is_hd ? (
                    <span className="px-1.5 py-0.5 rounded bg-amber-500/90 text-black text-[10px] font-black">
                      HD
                    </span>
                  ) : (
                    <span />
                  )}
                  {formatDuration(item.duration_sec, item.duration) && (
                    <span className="px-1.5 py-0.5 rounded bg-black/70 text-white text-[10px] font-semibold">
                      {formatDuration(item.duration_sec, item.duration)}
                    </span>
                  )}
                </div>
                <div className="absolute inset-x-0 bottom-0 p-2.5 space-y-1">
                  <p className="text-xs font-semibold text-white line-clamp-2 leading-tight group-hover:text-amber-300">
                    {item.title}
                  </p>
                  <div className="flex items-center justify-between text-[10px] text-gray-300">
                    <span className="truncate">{item.creator || "Creator"}</span>
                    {item.likes && (
                      <span className="inline-flex items-center gap-0.5 shrink-0">
                        <Heart className="w-2.5 h-2.5 text-rose-400 fill-current" />
                        {item.likes}
                      </span>
                    )}
                  </div>
                </div>
              </button>
            ))}
          </div>

          {hasMore && cursor && (
            <div className="mt-8 flex justify-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() =>
                  fetchReels({
                    orient: orientation,
                    tag: activeTag,
                    kind: activeTagKind,
                    nextCursor: cursor,
                    append: true,
                  })
                }
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 ring-1 ring-white/15 text-sm font-semibold text-white transition-colors disabled:opacity-50"
              >
                {loadingMore && <Loader2 className="w-4 h-4 animate-spin" />}
                Load More Reels
              </button>
            </div>
          )}
        </>
      )}

      {/* Creator Profile Shorties Modal */}
      {creatorDrawer && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setCreatorDrawer(null)}
        >
          <div
            className="w-full max-w-3xl max-h-[86vh] flex flex-col rounded-2xl bg-[#111216] ring-1 ring-white/15 overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 border-b border-white/10 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 rounded-full overflow-hidden ring-2 ring-amber-400 bg-black shrink-0">
                  <FastPosterImg
                    src={creatorDrawer.avatar}
                    alt={creatorDrawer.creator}
                    className="w-full h-full object-cover"
                    fallback={
                      <div className="w-full h-full flex items-center justify-center text-gray-500">
                        <User className="w-6 h-6" />
                      </div>
                    }
                  />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-white truncate flex items-center gap-1.5">
                    {creatorDrawer.creator || "Creator"}
                    {creatorDrawer.badges?.verified && (
                      <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0" />
                    )}
                  </h3>
                  <p className="text-xs text-gray-400">
                    {[creatorDrawer.subscribers, creatorDrawer.video_count]
                      .filter(Boolean)
                      .join(" · ") || "Loading creator stats..."}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setCreatorDrawer(null)}
                aria-label="Close creator drawer"
                className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto flex-1">
              {creatorLoading ? (
                <div className="flex items-center justify-center py-16 text-gray-400 gap-2 text-sm">
                  <Loader2 className="w-5 h-5 animate-spin text-amber-400" />
                  Loading creator reels...
                </div>
              ) : creatorDrawer.items.length === 0 ? (
                <p className="text-center py-12 text-sm text-gray-400">
                  No additional reels returned for this creator.
                </p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                  {creatorDrawer.items.map((cItem) => (
                    <button
                      key={cItem.vkey}
                      type="button"
                      onClick={() => playCreatorReel(cItem)}
                      className="group relative aspect-[9/16] rounded-xl overflow-hidden bg-black/50 ring-1 ring-white/10 hover:ring-amber-400 text-left"
                    >
                      <FastPosterImg
                        src={cItem.thumbnail}
                        alt={cItem.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-transparent to-transparent" />
                      {cItem.duration && (
                        <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-black/70 text-[10px] font-semibold text-white">
                          {cItem.duration}
                        </span>
                      )}
                      <p className="absolute inset-x-2 bottom-2 text-[11px] font-semibold text-white line-clamp-2 leading-tight group-hover:text-amber-300">
                        {cItem.title}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
