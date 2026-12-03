import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Helmet } from "react-helmet-async";
import { ArrowLeft, AlertCircle, ExternalLink, Film, Frown, Loader2, Play, Search } from "lucide-react";
import VideoPlayer from "../paged/VideoPlayer";
import { LANDSCAPE_GRID, POSTER_SHELL } from "../utils/posterGrid";
import { backendUrl } from "../utils/api";
import { absUrl } from "../utils/seo";

const WORKER = "https://jtv-proxy.sanjusanjay0444.workers.dev/";
const ABOVE18_JSON =
  "https://raw.githubusercontent.com/sportlive18/above18/refs/heads/main/playlist.json";
const DESIHUB_JSON =
  "https://raw.githubusercontent.com/dilzyking/Hitmaal/refs/heads/main/api/desihub.json";

const PAGE_SIZE = 48;
const FILTERS = [
  { key: "all", label: "All" },
  { key: "embed", label: "Desi MMS" },
];

const isDirectVideo = (u) => /\.(mp4|m3u8|mpd|webm)(\?|$)/i.test(String(u || ""));

function isUrlFresh(u) {
  try {
    const exp = Number(new URL(u).searchParams.get("e"));
    if (Number.isFinite(exp) && exp > 0) return exp * 1000 > Date.now() + 120_000;
  } catch {}
  return false;
}

function qualityLabel(u, idx) {
  const s = String(u || "").toLowerCase();
  if (s.includes("1080")) return "1080p";
  if (s.includes("_hq")) return "720p HQ";
  if (s.includes("_sd")) return "480p SD";
  if (s.includes("_m")) return "360p";
  return idx === 0 ? "HD" : `Server ${idx + 1}`;
}

/* Tokens in playlist.json (?st=...&e=...) expire after a few hours; resolve a
   fresh signed MP4 URL from item.pageUrl through our CORS proxy when needed. */
async function resolveFreshMp4(item, forceFresh = false) {
  if (!forceFresh && item.url && isUrlFresh(item.url)) {
    return { url: item.url, sources: [{ name: qualityLabel(item.url, 0), url: item.url }] };
  }
  if (!item.pageUrl) {
    return { url: item.url, sources: item.url ? [{ name: qualityLabel(item.url, 0), url: item.url }] : [] };
  }
  const proxies = [
    `${WORKER}?url=${encodeURIComponent(item.pageUrl)}`,
    `${backendUrl}/api/hls-proxy?url=${encodeURIComponent(item.pageUrl)}`,
  ];
  for (const px of proxies) {
    try {
      const res = await fetch(px, { cache: "no-store", signal: AbortSignal.timeout(12000) });
      if (!res.ok) continue;
      const html = await res.text();
      const urls = [...new Set(
        [...html.matchAll(/https?:\/\/[^"'\s<>,]+\.mp4(?:\?[^"'\s<>,]+)?/gi)].map((m) => m[0])
      )];
      if (urls.length) {
        const sources = urls.map((u, i) => ({ name: qualityLabel(u, i), url: u }));
        const preferred = sources.find((s) => /720p|1080p|HD/i.test(s.name)) || sources[0];
        return { url: preferred.url, sources };
      }
    } catch {
      // Try next proxy
    }
  }
  return { url: item.url, sources: item.url ? [{ name: qualityLabel(item.url, 0), url: item.url }] : [] };
}

/* Proportionally interleave two lists so the "All" tab mixes both sources
   evenly from the first row instead of putting all items from one feed first. */
function mixFeeds(a, b) {
  if (!a.length) return b;
  if (!b.length) return a;
  const out = [];
  let i = 0;
  let j = 0;
  const total = a.length + b.length;
  while (i < a.length || j < b.length) {
    const progress = out.length / total;
    const takeA = i < a.length && (j >= b.length || i / a.length <= j / b.length || i / a.length <= progress);
    if (takeA) out.push(a[i++]);
    else out.push(b[j++]);
  }
  return out;
}

function normalizeItem(raw, defaultKind, sourceTag, index) {
  if (!raw || typeof raw !== "object") return null;
  const direct = String(raw.stream_url || raw.mp4 || raw.video || "").trim();
  const rawEmbed = String(raw.embed || raw.iframe || "").trim();
  const fallbackUrl = String(raw.url || raw.src || "").trim();

  let kind = defaultKind;
  let url = "";

  if (direct && /^https?:\/\//i.test(direct)) {
    kind = isDirectVideo(direct) || defaultKind === "mp4" ? "mp4" : "embed";
    url = direct;
  } else if (rawEmbed && /^https?:\/\//i.test(rawEmbed)) {
    kind = isDirectVideo(rawEmbed) ? "mp4" : "embed";
    url = rawEmbed;
  } else if (fallbackUrl && /^https?:\/\//i.test(fallbackUrl)) {
    kind = isDirectVideo(fallbackUrl) ? "mp4" : "embed";
    url = fallbackUrl;
  }

  if (!url) return null;

  const title = String(raw.title || raw.name || "Untitled").trim();
  const poster = String(raw.thumbnail || raw.image || raw.poster || raw.thumb || "").trim();
  const model = String(raw.model || raw.actor || "").trim();
  const pageUrl = String(raw.page_url || raw.page || "").trim();

  return {
    id: `${sourceTag}-${index}-${url}`,
    kind,
    url,
    title,
    poster,
    model,
    pageUrl,
    source: sourceTag,
  };
}

export default function AdultCategoryView() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(PAGE_SIZE);
  const [playing, setPlaying] = useState(null); // { id, kind, url, sources, title, poster, pageUrl, resolving, resumeAt }
  const playingRef = useRef(null);
  playingRef.current = playing;

  const openItem = useCallback(async (item) => {
    if (item.kind !== "mp4") {
      setPlaying(item);
      return;
    }
    setPlaying({ ...item, sources: [], resolving: true, resumeAt: 0 });
    const resolved = await resolveFreshMp4(item);
    setPlaying((cur) => {
      if (!cur || cur.id !== item.id) return cur;
      return { ...cur, url: resolved.url || item.url, sources: resolved.sources || [], resolving: false };
    });
  }, []);

  const refreshActiveMp4 = useCallback(async (atSeconds = 0) => {
    const cur = playingRef.current;
    if (!cur || cur.kind !== "mp4") return;
    setPlaying((p) => (p && p.id === cur.id ? { ...p, resolving: true, resumeAt: atSeconds || 0 } : p));
    const resolved = await resolveFreshMp4(cur, true);
    setPlaying((latest) => {
      if (!latest || latest.id !== cur.id) return latest;
      return {
        ...latest,
        url: resolved.url || latest.url,
        sources: resolved.sources?.length ? resolved.sources : latest.sources,
        resolving: false,
      };
    });
  }, []);

  const loadFeeds = useCallback(async () => {
    setLoading(true);
    setError("");
    const ts = Date.now();
    try {
      const [r1, r2] = await Promise.allSettled([
        fetch(`${ABOVE18_JSON}?_=${ts}`, { cache: "no-store" }).then((r) => {
          if (!r.ok) throw new Error(`playlist HTTP ${r.status}`);
          return r.json();
        }),
        fetch(`${DESIHUB_JSON}?_=${ts}`, { cache: "no-store" }).then((r) => {
          if (!r.ok) throw new Error(`desihub HTTP ${r.status}`);
          return r.json();
        }),
      ]);

      const mp4List = [];
      const embedList = [];
      const pushNorm = (entry, defKind, tag, i) => {
        const norm = normalizeItem(entry, defKind, tag, i);
        if (!norm) return;
        if (norm.kind === "mp4") mp4List.push(norm);
        else embedList.push(norm);
      };

      if (r1.status === "fulfilled" && Array.isArray(r1.value)) {
        r1.value.forEach((entry, i) => pushNorm(entry, "mp4", "Above18", i));
      }
      if (r2.status === "fulfilled" && Array.isArray(r2.value)) {
        r2.value.forEach((entry, i) => pushNorm(entry, "embed", "Desi MMS", i));
      }

      const merged = mixFeeds(mp4List, embedList);
      if (!merged.length && r1.status === "rejected" && r2.status === "rejected") {
        throw new Error("Could not load 18+ feeds right now. Please try again.");
      }
      setItems(merged);
    } catch (e) {
      setError(e.message || "Could not load 18+ feeds.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadFeeds(); }, [loadFeeds]);

  useEffect(() => {
    if (!playing) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e) => { if (e.key === "Escape") setPlaying(null); };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [playing]);

  useEffect(() => { setShown(PAGE_SIZE); }, [filter, search]);

  const counts = useMemo(() => {
    let mp4 = 0, embed = 0;
    for (const it of items) {
      if (it.kind === "mp4") mp4++;
      else embed++;
    }
    return { all: items.length, mp4, embed };
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (filter !== "all" && it.kind !== filter) return false;
      if (q && !it.title.toLowerCase().includes(q) && !it.model.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, filter, search]);

  const visible = useMemo(() => filtered.slice(0, shown), [filtered, shown]);

  return (
    <div className="min-h-screen bg-[#0f1014] text-white pt-6 pb-20 px-4 md:px-10 max-w-[1800px] mx-auto">
      <Helmet>
        <title>18+ Videos | AnchorMovies</title>
        <meta name="robots" content="noindex" />
        <link rel="canonical" href={absUrl("/category/18+")} />
      </Helmet>

      {/* Header */}
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-center gap-3.5">
          <div className="w-14 h-10 sm:w-16 sm:h-11 rounded-xl bg-white/[0.06] ring-1 ring-white/15 flex items-center justify-center p-1.5 shrink-0">
            <img src="/18+.png" alt="18+" className="max-h-full max-w-full object-contain" />
          </div>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-2xl sm:text-3xl font-black tracking-tight">18+</h1>
              {!loading && (
                <span className="text-xs font-bold text-gray-400 bg-white/[0.06] ring-1 ring-white/10 px-2.5 py-0.5 rounded-full">
                  {filtered.length} {filtered.length === 1 ? "video" : "videos"}
                </span>
              )}
            </div>
            <p className="text-xs text-gray-400 mt-1">
              Browse all videos and Desi MMS in one place.
            </p>
          </div>
        </div>

        {/* Search */}
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search title or model..."
            aria-label="Search 18+ videos"
            className="w-full bg-white/[0.05] ring-1 ring-white/10 focus:ring-white/30 focus:outline-none rounded-xl pl-9 pr-3 py-2 text-sm text-white placeholder-gray-500"
          />
        </div>
      </div>

      {/* Type filter pills */}
      <div className="flex items-center gap-2 overflow-x-auto pb-4 mb-2 no-scrollbar">
        {FILTERS.map((f) => {
          const active = filter === f.key;
          return (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                active
                  ? "bg-white text-black"
                  : "bg-white/[0.06] text-gray-300 ring-1 ring-white/10 hover:bg-white/10"
              }`}
            >
              {f.label} {!loading ? `(${counts[f.key] ?? 0})` : ""}
            </button>
          );
        })}
      </div>

      {/* Content */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-24 text-gray-400">
          <Loader2 className="w-8 h-8 animate-spin mb-3 text-white/70" />
          <p className="text-sm font-medium">Loading 18+ catalogue...</p>
        </div>
      ) : error ? (
        <div className="flex flex-col items-center justify-center py-24 text-center">
          <AlertCircle className="w-10 h-10 text-red-500/80 mb-3" />
          <p className="text-sm text-gray-300 mb-4">{error}</p>
          <button
            type="button"
            onClick={loadFeeds}
            className="px-4 py-2 rounded-xl bg-white text-black text-xs font-bold hover:bg-gray-200 transition-colors"
          >
            Retry
          </button>
        </div>
      ) : visible.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-24 text-gray-500">
          <Frown className="w-10 h-10 mb-3 opacity-60" />
          <p className="text-sm">No matching videos found.</p>
        </div>
      ) : (
        <>
          <div className={LANDSCAPE_GRID}>
            {visible.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => openItem(item)}
                className="group text-left focus:outline-none"
              >
                <div className={`${POSTER_SHELL} aspect-video relative`}>
                  {item.poster ? (
                    <img
                      src={item.poster}
                      alt={item.title}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                      onError={(e) => { e.currentTarget.style.display = "none"; }}
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-gray-600">
                      <Film className="w-7 h-7" />
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-transparent opacity-80 group-hover:opacity-100 transition-opacity" />
                  {item.kind === "embed" && (
                    <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider backdrop-blur-sm bg-rose-500/90 text-white">
                      Desi MMS
                    </span>
                  )}
                  <span className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                    <span className="w-11 h-11 rounded-full bg-white/90 text-black flex items-center justify-center shadow-xl">
                      <Play className="w-5 h-5 fill-current ml-0.5" />
                    </span>
                  </span>
                </div>
                {item.model && (
                  <p className="mt-2 text-[11px] font-bold text-rose-400 line-clamp-1">{item.model}</p>
                )}
                <p className={`${item.model ? "mt-0.5" : "mt-2"} text-xs sm:text-sm font-semibold text-white/95 line-clamp-2 leading-snug group-hover:text-white`}>
                  {item.title}
                </p>
              </button>
            ))}
          </div>

          {shown < filtered.length && (
            <div className="mt-10 flex justify-center">
              <button
                type="button"
                onClick={() => setShown((n) => n + PAGE_SIZE)}
                className="px-6 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 ring-1 ring-white/15 text-sm font-semibold text-white transition-colors"
              >
                Load more ({filtered.length - shown} remaining)
              </button>
            </div>
          )}
        </>
      )}

      {/* Playback Overlay */}
      {playing && createPortal(
        playing.kind === "mp4" ? (
          <div className="fixed inset-0 z-[2147483000] bg-black">
            {playing.resolving ? (
              <div className="w-full h-full flex flex-col items-center justify-center gap-3 text-white">
                <button
                  type="button"
                  onClick={() => setPlaying(null)}
                  aria-label="Back"
                  className="absolute top-4 left-4 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <Loader2 className="w-9 h-9 animate-spin text-white/85" />
                <p className="text-xs font-bold uppercase tracking-widest text-white/60">Loading stream...</p>
              </div>
            ) : (
              <VideoPlayer
                src={playing.url}
                sources={playing.sources || []}
                onSourceSelect={(s) => setPlaying((p) => (p ? { ...p, url: s.url } : p))}
                onRefreshSource={refreshActiveMp4}
                startTime={playing.resumeAt || 0}
                allowShort
                title={playing.title}
                poster={playing.poster}
                backdrop={playing.poster}
                maturityRating="A 18+"
                onBackClick={() => setPlaying(null)}
              />
            )}
          </div>
        ) : (
          <div
            className="fixed inset-0 z-[2147483000] bg-black flex flex-col"
            role="dialog"
            aria-modal="true"
            aria-label={playing.title}
          >
            <div className="flex items-center gap-3 px-4 py-3 bg-[#111216] border-b border-white/10 shrink-0">
              <button
                type="button"
                onClick={() => setPlaying(null)}
                aria-label="Back"
                className="p-1.5 rounded-full hover:bg-white/10 text-white"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <p className="flex-1 min-w-0 truncate text-sm sm:text-base font-semibold text-white">
                {playing.title}
              </p>
              <a
                href={playing.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-white shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open
              </a>
            </div>
            <iframe
              src={playing.url}
              title={playing.title}
              allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
              allowFullScreen
              className="flex-1 w-full h-full border-0 bg-black"
            />
          </div>
        ),
        document.body
      )}
    </div>
  );
}
