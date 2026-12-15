import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Helmet } from "react-helmet-async";
import {
  AlertCircle,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  Film,
  Flame,
  Frown,
  Globe,
  Grid,
  Loader2,
  Play,
  Search,
  SlidersHorizontal,
  Sparkles,
  Tag,
  ThumbsUp,
  User,
  Users,
  Video,
  X,
} from "lucide-react";
import VideoPlayer from "../paged/VideoPlayer";
import { LANDSCAPE_GRID, POSTER_SHELL } from "../utils/posterGrid";
import { backendUrl } from "../utils/api";
import { absUrl } from "../utils/seo";
import XhVideoCard, { formatXhCount } from "./XhVideoCard";
import XhProfileView from "./XhProfileView";
import PhExploreView from "./PhExploreView";
import PhReelsView from "./PhReelsView";
import DropmmsView from "./DropmmsView";
import FastPosterImg, { fastPosterUrl, prefetchPosterBatch } from "./FastPoster";

const WORKER = "https://jtv-proxy.sanjusanjay0444.workers.dev/";
const ABOVE18_JSON =
  "https://raw.githubusercontent.com/sportlive18/above18/refs/heads/main/playlist.json";
const DESIHUB_JSON =
  "https://raw.githubusercontent.com/dilzyking/Hitmaal/refs/heads/main/api/desihub.json";

const PAGE_SIZE = 48;

const TOP_TABS = [
  { key: "all", label: "All Feeds" },
  { key: "embed", label: "Desi MMS" },
  { key: "dropmms", label: "DropMMS" },
  { key: "reels", label: "Reels" },
  { key: "xh", label: "xHamster" },
  { key: "ph", label: "Pornhub" },
  { key: "categories", label: "Categories" },
  { key: "profiles", label: "Profiles" },
];

const QUICK_XH_QUERIES = [
  { label: "Trending", query: "", category: "", sort: "best" },
  { label: "Indian", query: "", category: "indian", sort: "views" },
  { label: "Desi", query: "", category: "desi", sort: "views" },
  { label: "Amateur", query: "", category: "amateur", sort: "best" },
  { label: "MILF", query: "", category: "milf", sort: "views" },
  { label: "Homemade", query: "", category: "homemade", sort: "best" },
  { label: "Teen (18+)", query: "", category: "18-year-old", sort: "best" },
  { label: "4K UltraHD", query: "", category: "", sort: "views", quality: "2160p" },
];

const PROFILE_LETTERS = ["", "a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m", "n", "o", "p", "q", "r", "s", "t", "u", "v", "w", "x", "y", "z", "0"];

const DEFAULT_XH_FILTERS = {
  query: "",
  category: "",
  quality: "720p",
  sort: "best",
  minDuration: "",
  date: "",
  production: "",
  fps: "",
  fullLength: false,
  vr: false,
};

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

function buildXhSources(m3u8Url, rawUrl) {
  const sources = [];
  if (m3u8Url) {
    sources.push({
      name: "Auto / HD (Cloudflare)",
      url: `${WORKER}?url=${encodeURIComponent(m3u8Url)}&ref=${encodeURIComponent("https://xhamster.com/")}`,
    });
    sources.push({ name: "Auto / HD (Direct)", url: m3u8Url });
  }
  if (rawUrl && rawUrl !== m3u8Url) {
    sources.push({ name: "AV1 Direct", url: rawUrl });
  }
  return sources;
}

function buildPhSources(mediaUrls, fallbackM3u8, { videoId = "", adaptiveVariants = [] } = {}) {
  const wrap = (u) =>
    `${WORKER}?url=${encodeURIComponent(u)}&ref=${encodeURIComponent("https://www.pornhub.org/")}`;
  const seen = new Set();
  const sources = [];
  const push = (label, url) => {
    if (!url || seen.has(url)) return;
    seen.add(url);
    sources.push({ name: label, url });
  };

  // Prefer true multi-bitrate adaptive master first so playback starts instantaneously
  // and upgrades smoothly to 1080p without stalling on slow segments.
  if (videoId && Array.isArray(adaptiveVariants) && adaptiveVariants.length >= 2) {
    push("Auto (Cloudflare)", `${backendUrl}/api/ph/master/cf/${encodeURIComponent(videoId)}.m3u8`);
    push("Auto (Direct CDN)", `${backendUrl}/api/ph/master/direct/${encodeURIComponent(videoId)}.m3u8`);
  }

  const hlsList = (mediaUrls || []).filter((m) => m?.format === "hls" && m.url);
  for (const m of hlsList) {
    if (m.adaptive) {
      push(`${m.quality || "Auto"} (Cloudflare)`, wrap(m.url));
      push(`${m.quality || "Auto"} (Direct)`, m.url);
    }
  }

  // Discrete quality streams: start with 720p before single-bitrate 1080p so
  // switching away from Auto never traps slow links on a locked 1080p file.
  const discrete = hlsList.filter((m) => !m.adaptive);
  const rank = (m) => {
    const q = Number(m.quality_num) || 0;
    if (q === 720) return 0;
    if (q === 1080) return 1;
    if (q === 480) return 2;
    if (q > 1080) return 3;
    return 4;
  };
  discrete.sort((a, b) => rank(a) - rank(b) || (b.quality_num || 0) - (a.quality_num || 0));

  for (const m of discrete) {
    const label = m.quality || "HLS";
    if ((Number(m.quality_num) || 0) >= 1080) {
      push(`${label} (Direct)`, m.url);
      push(`${label} (Cloudflare)`, wrap(m.url));
    } else {
      push(`${label} (Cloudflare)`, wrap(m.url));
      push(`${label} (Direct)`, m.url);
    }
  }

  if (fallbackM3u8 && !seen.has(wrap(fallbackM3u8))) {
    push("Auto HLS (Cloudflare)", wrap(fallbackM3u8));
    push("Auto HLS (Direct)", fallbackM3u8);
  }
  return sources;
}

export default function AdultCategoryView() {
  // Existing Above18 + Desi MMS state
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all"); // "all" | "embed" | "xh" | "categories" | "profiles"
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(PAGE_SIZE);

  // Active video/short playback state
  const [playing, setPlaying] = useState(null);
  const [showPlayerDetails, setShowPlayerDetails] = useState(false);
  const playingRef = useRef(null);
  playingRef.current = playing;

  // xHamster Browse / Search state
  const [xhFilters, setXhFilters] = useState(DEFAULT_XH_FILTERS);
  const [xhSearchInput, setXhSearchInput] = useState("");
  const [showFilterBar, setShowFilterBar] = useState(true);
  const [xhItems, setXhItems] = useState([]);
  const [xhPage, setXhPage] = useState(1);
  const [xhHasMore, setXhHasMore] = useState(false);
  const [xhLoading, setXhLoading] = useState(false);
  const [xhLoadingMore, setXhLoadingMore] = useState(false);
  const [xhError, setXhError] = useState("");
  const xhInitializedRef = useRef(false);

  // xHamster Categories directory state
  const [catGroups, setCatGroups] = useState([]);
  const [catActiveGroup, setCatActiveGroup] = useState("all");
  const [catSearch, setCatSearch] = useState("");
  const [catLoading, setCatLoading] = useState(false);
  const [catError, setCatError] = useState("");

  // xHamster Profiles directory + Active Profile drawer state
  const [dirKind, setDirKind] = useState("creators"); // creators | pornstars | channels
  const [dirCountry, setDirCountry] = useState("");
  const [dirLetter, setDirLetter] = useState("");
  const [dirQuery, setDirQuery] = useState("");
  const [dirItems, setDirItems] = useState([]);
  const [dirPage, setDirPage] = useState(1);
  const [dirHasMore, setDirHasMore] = useState(false);
  const [dirLoading, setDirLoading] = useState(false);
  const [dirLoadingMore, setDirLoadingMore] = useState(false);
  const [dirError, setDirError] = useState("");
  const [activeProfile, setActiveProfile] = useState(null); // { url, name, kind, avatar }
  const [profileLookup, setProfileLookup] = useState("");
  const [phAction, setPhAction] = useState(null);

  // ---------------- Existing Feeds ----------------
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
      prefetchPosterBatch(merged.slice(0, 18).map((it) => it.poster), 18);
    } catch (e) {
      setError(e.message || "Could not load 18+ feeds.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadFeeds();
  }, [loadFeeds]);

  // Background pre-warm Pornstars, Creators, and Categories so switching tabs is instant
  useEffect(() => {
    const timer = setTimeout(() => {
      const warmJson = (url, extractUrls) => {
        fetch(url, { signal: AbortSignal.timeout(30000) })
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => {
            if (d?.ok && extractUrls) prefetchPosterBatch(extractUrls(d), 16);
          })
          .catch(() => {});
      };
      warmJson(`${backendUrl}/api/xh/profiles?kind=pornstars&page=1`, (d) =>
        (d.items || []).map((p) => p.avatar_url || p.preview_thumb)
      );
      warmJson(`${backendUrl}/api/ph/pornstars?page=1`, (d) =>
        (d.items || []).map((p) => p.avatar_url)
      );
      warmJson(`${backendUrl}/api/xh/categories`, (d) =>
        (d.categories || []).slice(0, 18).map((c) => c.thumb)
      );
    }, 350);
    return () => clearTimeout(timer);
  }, []);

  // ---------------- xHamster Loaders ----------------
  const fetchXhVideos = useCallback(async (filtersObj, nextPage = 1, append = false) => {
    if (append) setXhLoadingMore(true);
    else {
      setXhLoading(true);
      setXhError("");
    }
    try {
      const params = new URLSearchParams({
        query: filtersObj.query || "",
        category: filtersObj.category || "",
        quality: filtersObj.quality || "720p",
        sort: filtersObj.sort || "",
        minDuration: filtersObj.minDuration || "",
        date: filtersObj.date || "",
        production: filtersObj.production || "",
        fps: filtersObj.fps || "",
        page: String(nextPage),
      });
      if (filtersObj.vr) params.set("vr", "1");
      if (filtersObj.fullLength) params.set("fullLength", "1");

      const res = await fetch(`${backendUrl}/api/xh/search?${params.toString()}`, {
        signal: AbortSignal.timeout(45000),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setXhPage(nextPage);
      setXhHasMore(Boolean(data.has_more));
      setXhItems((prev) => (append ? [...prev, ...(data.items || [])] : data.items || []));
      prefetchPosterBatch((data.items || []).map((it) => it.thumbnail), 18);
    } catch (err) {
      if (!append) setXhError(err.message || "Failed to load xHamster videos.");
    } finally {
      setXhLoading(false);
      setXhLoadingMore(false);
    }
  }, []);

  const fetchCategories = useCallback(async () => {
    if (catGroups.length > 0 || catLoading) return;
    setCatLoading(true);
    setCatError("");
    try {
      const res = await fetch(`${backendUrl}/api/xh/categories`, {
        signal: AbortSignal.timeout(40000),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setCatGroups(data.groups || []);
      prefetchPosterBatch((data.categories || []).map((c) => c.thumb), 18);
    } catch (err) {
      setCatError(err.message || "Failed to load categories.");
    } finally {
      setCatLoading(false);
    }
  }, [catGroups.length, catLoading]);

  const fetchProfileDirectory = useCallback(async (kind, country, letter, nextPage = 1, append = false) => {
    if (append) setDirLoadingMore(true);
    else {
      setDirLoading(true);
      setDirError("");
    }
    try {
      const params = new URLSearchParams({
        kind: kind || "creators",
        country: country || "",
        letter: letter || "",
        page: String(nextPage),
      });
      const res = await fetch(`${backendUrl}/api/xh/profiles?${params.toString()}`, {
        signal: AbortSignal.timeout(40000),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setDirPage(nextPage);
      setDirHasMore(Boolean(data.has_more));
      setDirItems((prev) => (append ? [...prev, ...(data.items || [])] : data.items || []));
      prefetchPosterBatch((data.items || []).map((p) => p.avatar_url || p.preview_thumb), 24);
    } catch (err) {
      if (!append) setDirError(err.message || "Failed to load profiles.");
    } finally {
      setDirLoading(false);
      setDirLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    if (filter === "xh" && !xhInitializedRef.current) {
      xhInitializedRef.current = true;
      fetchXhVideos(xhFilters, 1, false);
    } else if (filter === "categories" && catGroups.length === 0) {
      fetchCategories();
    } else if (filter === "profiles" && !activeProfile && dirItems.length === 0 && !dirLoading) {
      fetchProfileDirectory(dirKind, dirCountry, dirLetter, 1, false);
    }
  }, [
    filter,
    xhFilters,
    fetchXhVideos,
    catGroups.length,
    fetchCategories,
    activeProfile,
    dirItems.length,
    dirLoading,
    dirKind,
    dirCountry,
    dirLetter,
    fetchProfileDirectory,
  ]);

  // ---------------- Playback Handlers ----------------
  const openItem = useCallback(async (item) => {
    setShowPlayerDetails(false);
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

  const openXhItem = useCallback(async (item) => {
    const playId = `xh-${item.id || item.url}`;
    setShowPlayerDetails(false);
    setPlaying({
      id: playId,
      kind: "xh",
      title: item.title || "Loading video...",
      poster: item.thumbnail || "",
      pageUrl: item.url,
      url: "",
      sources: [],
      resolving: true,
      error: "",
      meta: null,
      related: [],
      resumeAt: 0,
    });

    try {
      const res = await fetch(`${backendUrl}/api/xh/video?url=${encodeURIComponent(item.url)}`, {
        signal: AbortSignal.timeout(40000),
      });
      const data = await res.json();
      if (!res.ok || !data.ok || !data.video) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      const v = data.video;
      const sources = buildXhSources(v.stream_url || v.m3u8_url, v.m3u8_raw_url);
      if (!sources.length) {
        throw new Error("No playable HLS stream was found for this video.");
      }
      setPlaying((cur) => {
        if (!cur || cur.id !== playId) return cur;
        return {
          ...cur,
          title: v.title || cur.title,
          poster: v.thumbnail || cur.poster,
          url: sources[0].url,
          sources,
          resolving: false,
          meta: v,
          related: data.related || [],
        };
      });
    } catch (err) {
      setPlaying((cur) => {
        if (!cur || cur.id !== playId) return cur;
        return {
          ...cur,
          resolving: false,
          error: err.message || "Could not load stream.",
        };
      });
    }
  }, []);

  const refreshActiveXh = useCallback(async (atSeconds = 0) => {
    const cur = playingRef.current;
    if (!cur || cur.kind !== "xh" || !cur.pageUrl) return;
    setPlaying((p) => (p && p.id === cur.id ? { ...p, resolving: true, resumeAt: atSeconds || 0, error: "" } : p));
    try {
      const res = await fetch(`${backendUrl}/api/xh/video?url=${encodeURIComponent(cur.pageUrl)}`, {
        signal: AbortSignal.timeout(40000),
      });
      const data = await res.json();
      if (!res.ok || !data.ok || !data.video) throw new Error(data.error || "Stream refresh failed");
      const v = data.video;
      const sources = buildXhSources(v.stream_url || v.m3u8_url, v.m3u8_raw_url);
      setPlaying((latest) => {
        if (!latest || latest.id !== cur.id) return latest;
        return {
          ...latest,
          url: sources[0]?.url || latest.url,
          sources: sources.length ? sources : latest.sources,
          resolving: false,
        };
      });
    } catch (err) {
      setPlaying((latest) => {
        if (!latest || latest.id !== cur.id) return latest;
        return { ...latest, resolving: false, error: err.message || "Refresh failed" };
      });
    }
  }, []);

  const openPhItem = useCallback(async (item) => {
    const vidId = item.video_id || item.id;
    const playId = `ph-${vidId}`;
    setShowPlayerDetails(false);
    setPlaying({
      id: playId,
      kind: "ph",
      title: item.title || "Loading video...",
      poster: item.thumbnail || "",
      pageUrl: item.url || `https://www.pornhub.org/view_video.php?viewkey=${vidId}`,
      embedUrl: item.embed_url || `https://www.pornhub.org/embed/${vidId}`,
      videoId: vidId,
      url: "",
      sources: [],
      resolving: true,
      error: "",
      meta: null,
      related: [],
      resumeAt: 0,
    });

    try {
      const res = await fetch(`${backendUrl}/api/ph/video/${encodeURIComponent(vidId)}`, {
        signal: AbortSignal.timeout(40000),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      const sources = buildPhSources(data.media_urls, data.m3u8_url, {
        videoId: vidId,
        adaptiveVariants: data.adaptive_variants,
      });
      if (!sources.length) {
        setPlaying((cur) => {
          if (!cur || cur.id !== playId) return cur;
          return {
            ...cur,
            kind: "embed",
            url: data.embed_url || cur.embedUrl,
            title: data.title || cur.title,
            resolving: false,
          };
        });
        return;
      }
      setPlaying((cur) => {
        if (!cur || cur.id !== playId) return cur;
        return {
          ...cur,
          title: data.title || cur.title,
          poster: data.thumbnail || cur.poster,
          embedUrl: data.embed_url || cur.embedUrl,
          url: sources[0].url,
          sources,
          resolving: false,
          meta: {
            ...data,
            rating_percentage: parseInt(String(data.rating || "").replace(/\D/g, ""), 10) || null,
          },
          related: data.related || [],
        };
      });
    } catch (err) {
      setPlaying((cur) => {
        if (!cur || cur.id !== playId) return cur;
        return {
          ...cur,
          resolving: false,
          error: err.message || "Could not load stream.",
        };
      });
    }
  }, []);

  const refreshActivePh = useCallback(async (atSeconds = 0) => {
    const cur = playingRef.current;
    if (!cur || cur.kind !== "ph" || !cur.videoId) return;
    setPlaying((p) => (p && p.id === cur.id ? { ...p, resolving: true, resumeAt: atSeconds || 0, error: "" } : p));
    try {
      const res = await fetch(`${backendUrl}/api/ph/video/${encodeURIComponent(cur.videoId)}?refresh=1`, {
        signal: AbortSignal.timeout(40000),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Stream refresh failed");
      const sources = buildPhSources(data.media_urls, data.m3u8_url, {
        videoId: cur.videoId,
        adaptiveVariants: data.adaptive_variants,
      });
      setPlaying((latest) => {
        if (!latest || latest.id !== cur.id) return latest;
        return {
          ...latest,
          url: sources[0]?.url || latest.url,
          sources: sources.length ? sources : latest.sources,
          resolving: false,
        };
      });
    } catch (err) {
      setPlaying((latest) => {
        if (!latest || latest.id !== cur.id) return latest;
        return { ...latest, resolving: false, error: err.message || "Refresh failed" };
      });
    }
  }, []);

  // Navigation helpers across Profiles / Categories
  const openProfileTarget = useCallback((target) => {
    if (!target) return;
    const isPh = playingRef.current?.kind === "ph" || /pornhub\.(?:org|com)/i.test(target.url || "");
    setPlaying(null);
    if (isPh) {
      setFilter("ph");
      setPhAction({ type: "profile", target, ts: Date.now() });
      return;
    }
    setFilter("profiles");
    setActiveProfile({
      url: target.url || target.name,
      name: target.name || "",
      kind: target.kind || target.type || "auto",
      avatar: target.avatar || target.avatar_url || "",
    });
  }, []);

  const openCategoryVideos = useCallback(
    (catSlug, catName = "") => {
      const isPh = playingRef.current?.kind === "ph";
      setPlaying(null);
      if (isPh) {
        setFilter("ph");
        setPhAction({ type: "category", slug: catSlug, name: catName || catSlug, ts: Date.now() });
        return;
      }
      const next = { ...DEFAULT_XH_FILTERS, query: "", category: catSlug, sort: "best" };
      setXhSearchInput("");
      setXhFilters(next);
      setFilter("xh");
      xhInitializedRef.current = true;
      fetchXhVideos(next, 1, false);
    },
    [fetchXhVideos]
  );

  // Body scroll lock & Escape handler when playing
  useEffect(() => {
    if (!playing) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e) => {
      if (e.key === "Escape") setPlaying(null);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [playing]);

  useEffect(() => {
    setShown(PAGE_SIZE);
  }, [filter, search]);

  // Computed counts & filtered items for original feeds
  const counts = useMemo(() => {
    let mp4 = 0;
    let embed = 0;
    for (const it of items) {
      if (it.kind === "mp4") mp4++;
      else embed++;
    }
    return { all: items.length, mp4, embed };
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (filter === "embed" && it.kind !== "embed") return false;
      if (q && !it.title.toLowerCase().includes(q) && !it.model.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, filter, search]);

  const visible = useMemo(() => filtered.slice(0, shown), [filtered, shown]);

  // Filtered Categories
  const visibleCategories = useMemo(() => {
    const q = catSearch.trim().toLowerCase();
    const groups = catActiveGroup === "all" ? catGroups : catGroups.filter((g) => g.id === catActiveGroup);
    return groups
      .map((g) => ({
        ...g,
        items: q ? g.items.filter((c) => c.name.toLowerCase().includes(q) || c.slug.includes(q)) : g.items,
      }))
      .filter((g) => g.items.length > 0);
  }, [catGroups, catActiveGroup, catSearch]);

  // Filtered Profile Directory
  const visibleDirProfiles = useMemo(() => {
    const q = dirQuery.trim().toLowerCase();
    if (!q) return dirItems;
    return dirItems.filter(
      (p) =>
        (p.name || "").toLowerCase().includes(q) ||
        (p.slug || "").toLowerCase().includes(q) ||
        (p.country || "").toLowerCase().includes(q)
    );
  }, [dirItems, dirQuery]);

  // Filter update helper for xHamster
  const applyXhFilter = (patch) => {
    const next = { ...xhFilters, ...patch };
    setXhFilters(next);
    fetchXhVideos(next, 1, false);
  };

  const handleXhSearchSubmit = (e) => {
    e.preventDefault();
    const next = { ...xhFilters, query: xhSearchInput.trim() };
    setXhFilters(next);
    fetchXhVideos(next, 1, false);
  };

  const handleProfileLookupSubmit = (e) => {
    e.preventDefault();
    const q = profileLookup.trim();
    if (!q) return;
    openProfileTarget({
      url: q,
      name: q.replace(/^https?:\/\/[^/]+\/(?:creators|pornstars|channels|users)\//i, "").replace(/\/$/, ""),
      kind: "auto",
    });
  };

  const switchTab = (key) => {
    setFilter(key);
    if (key === "profiles") setActiveProfile(null);
  };

  return (
    <div className="min-h-screen bg-[#0f1014] text-white pt-6 pb-20 px-4 md:px-10 max-w-[1800px] mx-auto">
      <Helmet>
        <title>18+ Videos | AnchorMovies</title>
        <meta name="robots" content="noindex" />
        <link rel="canonical" href={absUrl("/category/18+")} />
      </Helmet>

      {/* Header */}
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex items-center gap-3.5">
          <div className="w-14 h-10 sm:w-16 sm:h-11 rounded-xl bg-white/[0.06] ring-1 ring-white/15 flex items-center justify-center p-1.5 shrink-0">
            <img src="/18+.png" alt="18+" className="max-h-full max-w-full object-contain" />
          </div>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-2xl sm:text-3xl font-black tracking-tight">18+</h1>
              {(filter === "all" || filter === "embed") && !loading && (
                <span className="text-xs font-bold text-gray-400 bg-white/[0.06] ring-1 ring-white/10 px-2.5 py-0.5 rounded-full">
                  {filtered.length} {filtered.length === 1 ? "video" : "videos"}
                </span>
              )}
              {filter === "xh" && !xhLoading && xhItems.length > 0 && (
                <span className="text-xs font-bold text-rose-300 bg-rose-500/15 ring-1 ring-rose-500/30 px-2.5 py-0.5 rounded-full">
                  Page {xhPage} · {xhItems.length} videos
                </span>
              )}
            </div>
            <p className="text-xs text-gray-400 mt-1">
              Curated 18+ feeds, Desi MMS, plus xHamster videos, shorts, categories & profiles.
            </p>
          </div>
        </div>

        {/* Context-aware Search input */}
        {(filter === "all" || filter === "embed") && (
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
        )}
      </div>

      {/* Top Navigation Pills */}
      <div className="flex items-center gap-2 overflow-x-auto pb-4 mb-3 no-scrollbar">
        {TOP_TABS.map((tabItem) => {
          const active = filter === tabItem.key;
          const badgeCount =
            tabItem.key === "all" || tabItem.key === "embed"
              ? !loading
                ? ` (${counts[tabItem.key] ?? 0})`
                : ""
              : "";
          return (
            <button
              key={tabItem.key}
              type="button"
              onClick={() => switchTab(tabItem.key)}
              className={`shrink-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold transition-colors ${
                active
                  ? "bg-white text-black shadow-lg"
                  : "bg-white/[0.06] text-gray-300 ring-1 ring-white/10 hover:bg-white/10"
              }`}
            >
              {tabItem.key === "dropmms" && <Video className="w-3.5 h-3.5 text-rose-400" />}
              {tabItem.key === "reels" && <Film className="w-3.5 h-3.5 text-amber-400" />}
              {tabItem.key === "xh" && <Flame className="w-3.5 h-3.5 text-rose-500" />}
              {tabItem.key === "ph" && <Play className="w-3.5 h-3.5 text-amber-500 fill-current" />}
              {tabItem.key === "categories" && <Grid className="w-3.5 h-3.5" />}
              {tabItem.key === "profiles" && <Users className="w-3.5 h-3.5" />}
              {tabItem.label}
              {badgeCount}
            </button>
          );
        })}
      </div>

      {/* ==================== TAB 1 & 2: ORIGINAL ALL FEEDS / DESI MMS ==================== */}
      {(filter === "all" || filter === "embed") && (
        <>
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
                {visible.map((item, idx) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => openItem(item)}
                    className="group text-left focus:outline-none"
                  >
                    <div className={`${POSTER_SHELL} aspect-video relative`}>
                      <FastPosterImg
                        src={item.poster}
                        alt={item.title}
                        priority={idx < 12}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                        fallback={
                          <div className="w-full h-full flex items-center justify-center text-gray-600">
                            <Film className="w-7 h-7" />
                          </div>
                        }
                      />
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
                    <p
                      className={`${
                        item.model ? "mt-0.5" : "mt-2"
                      } text-xs sm:text-sm font-semibold text-white/95 line-clamp-2 leading-snug group-hover:text-white`}
                    >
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
        </>
      )}

      {/* ==================== TAB 3: XHAMSTER SEARCH & BROWSE ==================== */}
      {filter === "xh" && (
        <div className="space-y-5">
          {/* Search + Quick presets */}
          <div className="rounded-2xl bg-white/[0.04] ring-1 ring-white/10 p-4 space-y-3.5">
            <form onSubmit={handleXhSearchSubmit} className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={xhSearchInput}
                  onChange={(e) => setXhSearchInput(e.target.value)}
                  placeholder="Search xHamster videos (query, actress, theme...)"
                  className="w-full bg-black/40 ring-1 ring-white/15 focus:ring-rose-500/60 focus:outline-none rounded-xl pl-10 pr-9 py-2.5 text-sm text-white placeholder-gray-500"
                />
                {xhSearchInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setXhSearchInput("");
                      if (xhFilters.query) applyXhFilter({ query: "" });
                    }}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-sm font-bold transition-colors shrink-0"
                >
                  Search
                </button>
                <button
                  type="button"
                  onClick={() => setShowFilterBar((s) => !s)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold ring-1 transition-colors shrink-0 ${
                    showFilterBar
                      ? "bg-white/15 text-white ring-white/25"
                      : "bg-white/[0.05] text-gray-300 ring-white/10 hover:bg-white/10"
                  }`}
                >
                  <SlidersHorizontal className="w-4 h-4" />
                  Filters
                </button>
              </div>
            </form>

            {/* Quick topic pills */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
              {QUICK_XH_QUERIES.map((q) => {
                const isSelected =
                  xhFilters.category === q.category &&
                  xhFilters.query === q.query &&
                  (q.quality ? xhFilters.quality === q.quality : true);
                return (
                  <button
                    key={q.label}
                    type="button"
                    onClick={() => {
                      const next = {
                        ...DEFAULT_XH_FILTERS,
                        query: q.query,
                        category: q.category,
                        sort: q.sort || "best",
                        quality: q.quality || "720p",
                      };
                      setXhSearchInput(q.query);
                      setXhFilters(next);
                      fetchXhVideos(next, 1, false);
                    }}
                    className={`shrink-0 px-3 py-1 rounded-full text-xs font-semibold transition-colors ${
                      isSelected
                        ? "bg-rose-500 text-white"
                        : "bg-black/40 text-gray-300 ring-1 ring-white/10 hover:bg-white/10"
                    }`}
                  >
                    {q.label}
                  </button>
                );
              })}

              {xhFilters.category && (
                <span className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/35">
                  <Tag className="w-3 h-3" />
                  {xhFilters.category}
                  <button
                    type="button"
                    onClick={() => applyXhFilter({ category: "" })}
                    className="hover:text-white"
                    aria-label="Clear category filter"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
            </div>

            {/* Advanced xhamster_api Filters */}
            {showFilterBar && (
              <div className="pt-3 border-t border-white/10 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
                <select
                  value={xhFilters.sort}
                  onChange={(e) => applyXhFilter({ sort: e.target.value })}
                  aria-label="Sort by"
                  className="bg-[#171920] ring-1 ring-white/15 rounded-xl px-3 py-2 text-white focus:outline-none focus:ring-rose-500/60"
                >
                  <option value="best">Sort: Best</option>
                  <option value="views">Sort: Most Viewed</option>
                  <option value="newest">Sort: Newest</option>
                  <option value="longest">Sort: Longest</option>
                </select>

                <select
                  value={xhFilters.quality}
                  onChange={(e) => applyXhFilter({ quality: e.target.value })}
                  aria-label="Minimum quality"
                  className="bg-[#171920] ring-1 ring-white/15 rounded-xl px-3 py-2 text-white focus:outline-none focus:ring-rose-500/60"
                >
                  <option value="720p">Quality: 720p+</option>
                  <option value="1080p">Quality: 1080p HD</option>
                  <option value="2160p">Quality: 4K (2160p)</option>
                  <option value="all">Quality: Any</option>
                </select>

                <select
                  value={xhFilters.minDuration}
                  onChange={(e) => applyXhFilter({ minDuration: e.target.value })}
                  aria-label="Minimum duration"
                  className="bg-[#171920] ring-1 ring-white/15 rounded-xl px-3 py-2 text-white focus:outline-none focus:ring-rose-500/60"
                >
                  <option value="">Duration: Any</option>
                  <option value="2">2+ min</option>
                  <option value="5">5+ min</option>
                  <option value="10">10+ min</option>
                  <option value="30">30+ min</option>
                  <option value="40">40+ min</option>
                </select>

                <select
                  value={xhFilters.date}
                  onChange={(e) => applyXhFilter({ date: e.target.value })}
                  aria-label="Upload date"
                  className="bg-[#171920] ring-1 ring-white/15 rounded-xl px-3 py-2 text-white focus:outline-none focus:ring-rose-500/60"
                >
                  <option value="">Date: Any time</option>
                  <option value="latest">Latest (Today)</option>
                  <option value="weekly">This Week</option>
                  <option value="monthly">This Month</option>
                  <option value="yearly">This Year</option>
                </select>

                <select
                  value={xhFilters.production}
                  onChange={(e) => applyXhFilter({ production: e.target.value })}
                  aria-label="Production type"
                  className="bg-[#171920] ring-1 ring-white/15 rounded-xl px-3 py-2 text-white focus:outline-none focus:ring-rose-500/60"
                >
                  <option value="">Source: All</option>
                  <option value="creators">Creators (Amateur)</option>
                  <option value="studios">Studios (Pro)</option>
                </select>

                <div className="flex items-center gap-1.5">
                  <select
                    value={xhFilters.fps}
                    onChange={(e) => applyXhFilter({ fps: e.target.value })}
                    aria-label="Frame rate"
                    className="flex-1 bg-[#171920] ring-1 ring-white/15 rounded-xl px-2.5 py-2 text-white focus:outline-none focus:ring-rose-500/60"
                  >
                    <option value="">FPS: Any</option>
                    <option value="60">60 FPS</option>
                    <option value="30">30 FPS</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => applyXhFilter({ fullLength: !xhFilters.fullLength })}
                    className={`px-2.5 py-2 rounded-xl font-semibold ring-1 transition-colors ${
                      xhFilters.fullLength
                        ? "bg-rose-600 text-white ring-rose-500"
                        : "bg-[#171920] text-gray-300 ring-white/15 hover:bg-white/10"
                    }`}
                    title="Full length videos only"
                  >
                    Full
                  </button>
                  <button
                    type="button"
                    onClick={() => applyXhFilter({ vr: !xhFilters.vr })}
                    className={`px-2.5 py-2 rounded-xl font-semibold ring-1 transition-colors ${
                      xhFilters.vr
                        ? "bg-violet-600 text-white ring-violet-500"
                        : "bg-[#171920] text-gray-300 ring-white/15 hover:bg-white/10"
                    }`}
                    title="VR Videos Only"
                  >
                    VR
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* xHamster Results */}
          {xhLoading ? (
            <div className="flex flex-col items-center justify-center py-24 text-gray-400">
              <Loader2 className="w-8 h-8 animate-spin mb-3 text-rose-400" />
              <p className="text-sm font-medium">Searching xHamster...</p>
            </div>
          ) : xhError ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <AlertCircle className="w-10 h-10 text-red-500/80 mb-3" />
              <p className="text-sm text-gray-300 mb-4">{xhError}</p>
              <button
                type="button"
                onClick={() => fetchXhVideos(xhFilters, 1, false)}
                className="px-4 py-2 rounded-xl bg-white text-black text-xs font-bold hover:bg-gray-200 transition-colors"
              >
                Retry
              </button>
            </div>
          ) : xhItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-gray-500">
              <Frown className="w-10 h-10 mb-3 opacity-60" />
              <p className="text-sm">No videos matched these filters. Try relaxing quality or search terms.</p>
            </div>
          ) : (
            <>
              <div className={LANDSCAPE_GRID}>
                {xhItems.map((item, idx) => (
                  <XhVideoCard
                    key={`${item.id}-${item.url}`}
                    item={item}
                    priority={idx < 12}
                    onPlay={openXhItem}
                    onOpenProfile={openProfileTarget}
                  />
                ))}
              </div>

              {xhHasMore && (
                <div className="mt-10 flex justify-center">
                  <button
                    type="button"
                    disabled={xhLoadingMore}
                    onClick={() => fetchXhVideos(xhFilters, xhPage + 1, true)}
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 ring-1 ring-white/15 text-sm font-semibold text-white transition-colors disabled:opacity-50"
                  >
                    {xhLoadingMore && <Loader2 className="w-4 h-4 animate-spin" />}
                    Load More Videos (Page {xhPage + 1})
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ==================== TAB 2B: DROPMMS ==================== */}
      {filter === "dropmms" && <DropmmsView />}

      {/* ==================== TAB 3A: REELS (PORNHUB SHORTIES) ==================== */}
      {filter === "reels" && <PhReelsView onWatchFull={openPhItem} />}

      {/* ==================== TAB 3B: PORNHUB (P-API) ==================== */}
      {filter === "ph" && <PhExploreView onPlay={openPhItem} externalAction={phAction} />}

      {/* ==================== TAB 4: CATEGORIES DIRECTORY ==================== */}
      {filter === "categories" && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative w-full sm:w-80">
              <Search className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={catSearch}
                onChange={(e) => setCatSearch(e.target.value)}
                placeholder="Filter 380+ categories..."
                className="w-full bg-white/[0.05] ring-1 ring-white/10 focus:ring-white/30 focus:outline-none rounded-xl pl-9 pr-3 py-2 text-sm text-white placeholder-gray-500"
              />
            </div>

            {catGroups.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                <button
                  type="button"
                  onClick={() => setCatActiveGroup("all")}
                  className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                    catActiveGroup === "all"
                      ? "bg-rose-600 text-white"
                      : "bg-white/[0.06] text-gray-300 ring-1 ring-white/10 hover:bg-white/10"
                  }`}
                >
                  All Groups
                </button>
                {catGroups.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setCatActiveGroup(g.id)}
                    className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                      catActiveGroup === g.id
                        ? "bg-rose-600 text-white"
                        : "bg-white/[0.06] text-gray-300 ring-1 ring-white/10 hover:bg-white/10"
                    }`}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {catLoading ? (
            <div className="flex flex-col items-center justify-center py-24 text-gray-400">
              <Loader2 className="w-8 h-8 animate-spin mb-3 text-rose-400" />
              <p className="text-sm font-medium">Loading xHamster categories...</p>
            </div>
          ) : catError ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <AlertCircle className="w-10 h-10 text-red-500/80 mb-3" />
              <p className="text-sm text-gray-300 mb-4">{catError}</p>
              <button
                type="button"
                onClick={fetchCategories}
                className="px-4 py-2 rounded-xl bg-white text-black text-xs font-bold hover:bg-gray-200 transition-colors"
              >
                Retry
              </button>
            </div>
          ) : visibleCategories.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-gray-500">
              <Frown className="w-10 h-10 mb-3 opacity-60" />
              <p className="text-sm">No categories matched.</p>
            </div>
          ) : (
            <div className="space-y-8">
              {visibleCategories.map((group) => (
                <section key={group.id}>
                  <div className="flex items-center gap-2 mb-3">
                    <h2 className="text-base sm:text-lg font-extrabold text-white">{group.label}</h2>
                    <span className="text-xs font-semibold text-gray-400 bg-white/[0.05] px-2 py-0.5 rounded-full">
                      {group.items.length}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
                    {group.items.map((cat, cIdx) => (
                      <button
                        key={`${group.id}-${cat.slug}`}
                        type="button"
                        onClick={() => openCategoryVideos(cat.slug)}
                        className="group relative aspect-video rounded-xl overflow-hidden bg-white/[0.05] ring-1 ring-white/10 hover:ring-rose-500/60 transition-all text-left"
                      >
                        <FastPosterImg
                          src={cat.thumb}
                          alt={cat.name}
                          priority={cIdx < 12}
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                          fallback={null}
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/35 to-transparent" />
                        <span className="absolute bottom-2.5 left-3 right-3 text-xs sm:text-sm font-bold text-white line-clamp-1 group-hover:text-rose-300 transition-colors">
                          {cat.name}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 5: PROFILES (CREATORS / PORNSTARS / CHANNELS) ==================== */}
      {filter === "profiles" && (
        activeProfile ? (
          <XhProfileView
            profileTarget={activeProfile}
            onBack={() => setActiveProfile(null)}
            onPlay={openXhItem}
            onSwitchProfile={openProfileTarget}
          />
        ) : (
          <div className="space-y-5">
            {/* Sub-tabs + Quick URL/Handle Lookup */}
            <div className="rounded-2xl bg-white/[0.04] ring-1 ring-white/10 p-4 space-y-3.5">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex items-center gap-2 flex-wrap">
                  {[
                    { key: "creators", label: "Creators" },
                    { key: "pornstars", label: "Pornstars" },
                    { key: "channels", label: "Channels" },
                  ].map((k) => (
                    <button
                      key={k.key}
                      type="button"
                      onClick={() => {
                        setDirKind(k.key);
                        setDirLetter("");
                        setDirItems([]);
                        fetchProfileDirectory(k.key, k.key === "channels" ? "" : dirCountry, "", 1, false);
                      }}
                      className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
                        dirKind === k.key
                          ? "bg-rose-600 text-white"
                          : "bg-black/40 text-gray-300 ring-1 ring-white/10 hover:bg-white/10"
                      }`}
                    >
                      {k.label}
                    </button>
                  ))}

                  {dirKind !== "channels" && (
                    <div className="flex items-center gap-1.5 ml-1">
                      <Globe className="w-3.5 h-3.5 text-gray-400" />
                      <select
                        value={dirCountry}
                        onChange={(e) => {
                          const c = e.target.value;
                          setDirCountry(c);
                          setDirLetter("");
                          fetchProfileDirectory(dirKind, c, "", 1, false);
                        }}
                        aria-label="Filter by country"
                        className="bg-[#171920] ring-1 ring-white/15 rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
                      >
                        <option value="">All Countries</option>
                        <option value="in">India</option>
                        <option value="us">United States</option>
                        <option value="gb">United Kingdom</option>
                        <option value="ru">Russia</option>
                        <option value="jp">Japan</option>
                        <option value="de">Germany</option>
                      </select>
                    </div>
                  )}
                </div>

                {/* Direct profile opener by username/URL */}
                <form onSubmit={handleProfileLookupSubmit} className="flex items-center gap-2 w-full lg:w-auto">
                  <div className="relative flex-1 lg:w-72">
                    <User className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={profileLookup}
                      onChange={(e) => setProfileLookup(e.target.value)}
                      placeholder="Open handle or profile URL (e.g. comatozze)"
                      className="w-full bg-black/40 ring-1 ring-white/15 focus:ring-rose-500/60 focus:outline-none rounded-xl pl-9 pr-3 py-2 text-xs sm:text-sm text-white placeholder-gray-500"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-white text-black text-xs font-bold hover:bg-gray-200 transition-colors shrink-0"
                  >
                    Open Profile
                  </button>
                </form>
              </div>

              {/* A-Z Bar + client filter */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-white/10">
                <div className="flex items-center gap-1 overflow-x-auto pb-1 no-scrollbar">
                  {PROFILE_LETTERS.map((lt) => (
                    <button
                      key={lt || "top"}
                      type="button"
                      onClick={() => {
                        setDirLetter(lt);
                        setDirCountry("");
                        fetchProfileDirectory(dirKind, "", lt, 1, false);
                      }}
                      className={`px-2 py-1 rounded-lg text-[11px] font-bold uppercase transition-colors shrink-0 ${
                        dirLetter === lt
                          ? "bg-white text-black"
                          : "bg-black/30 text-gray-400 hover:text-white hover:bg-white/10"
                      }`}
                    >
                      {lt === "" ? "Top" : lt === "0" ? "#" : lt}
                    </button>
                  ))}
                </div>

                <div className="relative w-full sm:w-56 shrink-0">
                  <Search className="w-3.5 h-3.5 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={dirQuery}
                    onChange={(e) => setDirQuery(e.target.value)}
                    placeholder="Filter loaded profiles..."
                    className="w-full bg-black/40 ring-1 ring-white/10 focus:ring-white/30 focus:outline-none rounded-xl pl-8 pr-3 py-1.5 text-xs text-white placeholder-gray-500"
                  />
                </div>
              </div>
            </div>

            {dirLoading ? (
              <div className="flex flex-col items-center justify-center py-24 text-gray-400">
                <Loader2 className="w-8 h-8 animate-spin mb-3 text-rose-400" />
                <p className="text-sm font-medium">Loading {dirKind}...</p>
              </div>
            ) : dirError ? (
              <div className="flex flex-col items-center justify-center py-20 text-center">
                <AlertCircle className="w-10 h-10 text-red-500/80 mb-3" />
                <p className="text-sm text-gray-300 mb-4">{dirError}</p>
                <button
                  type="button"
                  onClick={() => fetchProfileDirectory(dirKind, dirCountry, dirLetter, 1, false)}
                  className="px-4 py-2 rounded-xl bg-white text-black text-xs font-bold hover:bg-gray-200 transition-colors"
                >
                  Retry
                </button>
              </div>
            ) : visibleDirProfiles.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 text-gray-500">
                <Frown className="w-10 h-10 mb-3 opacity-60" />
                <p className="text-sm">No profiles found. Try another filter or open a handle directly above.</p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
                  {visibleDirProfiles.map((prof, idx) => (
                    <button
                      key={`${prof.kind}-${prof.url}`}
                      type="button"
                      onClick={() => openProfileTarget(prof)}
                      className="group rounded-2xl bg-white/[0.04] hover:bg-white/[0.08] ring-1 ring-white/10 hover:ring-rose-500/50 p-3 text-left transition-all flex flex-col"
                    >
                      <div className="aspect-square w-full rounded-xl overflow-hidden bg-black/40 relative mb-2.5">
                        <FastPosterImg
                          src={prof.avatar_url || prof.preview_thumb}
                          alt={prof.name}
                          priority={idx < 18}
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                          fallback={
                            <div className="w-full h-full flex items-center justify-center text-gray-600">
                              <User className="w-9 h-9" />
                            </div>
                          }
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent pointer-events-none" />
                        {prof.country && (
                          <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-black/70 text-white/90 backdrop-blur-sm">
                            {prof.country}
                          </span>
                        )}
                        {prof.moments_count > 0 && (
                          <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-rose-500/90 text-white">
                            {prof.moments_count} Shorts
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 min-w-0">
                        <p className="text-sm font-bold text-white truncate group-hover:text-rose-300 transition-colors">
                          {prof.name}
                        </p>
                        {prof.is_verified && <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                      </div>

                      <div className="mt-1 flex items-center justify-between text-[11px] text-gray-400">
                        <span>{formatXhCount(prof.videos_count) || 0} videos</span>
                        {prof.views_count ? (
                          <span>{formatXhCount(prof.views_count)} views</span>
                        ) : prof.subscribers_count ? (
                          <span>{formatXhCount(prof.subscribers_count)} subs</span>
                        ) : null}
                      </div>
                    </button>
                  ))}
                </div>

                {dirHasMore && (
                  <div className="mt-10 flex justify-center">
                    <button
                      type="button"
                      disabled={dirLoadingMore}
                      onClick={() => fetchProfileDirectory(dirKind, dirCountry, dirLetter, dirPage + 1, true)}
                      className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 ring-1 ring-white/15 text-sm font-semibold text-white transition-colors disabled:opacity-50"
                    >
                      {dirLoadingMore && <Loader2 className="w-4 h-4 animate-spin" />}
                      Load More Profiles (Page {dirPage + 1})
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )
      )}

      {/* ==================== PLAYBACK OVERLAY ==================== */}
      {playing &&
        createPortal(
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
          ) : playing.kind === "xh" || playing.kind === "ph" ? (
            <div className="fixed inset-0 z-[2147483000] bg-black flex flex-col">
              {/* Video Player Area */}
              <div className="flex-1 min-h-0 relative bg-black">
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
                    <Loader2 className="w-9 h-9 animate-spin text-rose-400" />
                    <p className="text-xs font-bold uppercase tracking-widest text-white/60">
                      Resolving HLS stream...
                    </p>
                  </div>
                ) : playing.error ? (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-4 px-6 text-center text-white">
                    <button
                      type="button"
                      onClick={() => setPlaying(null)}
                      aria-label="Back"
                      className="absolute top-4 left-4 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white"
                    >
                      <ArrowLeft className="w-5 h-5" />
                    </button>
                    <AlertCircle className="w-10 h-10 text-red-400" />
                    <p className="text-sm text-gray-300 max-w-md">{playing.error}</p>
                    <div className="flex items-center gap-3 flex-wrap justify-center">
                      <button
                        type="button"
                        onClick={() => (playing.kind === "ph" ? refreshActivePh(0) : refreshActiveXh(0))}
                        className="px-4 py-2 rounded-xl bg-white text-black text-xs font-bold hover:bg-gray-200"
                      >
                        Retry
                      </button>
                      {playing.embedUrl && (
                        <button
                          type="button"
                          onClick={() => setPlaying((p) => (p ? { ...p, kind: "embed", url: p.embedUrl, error: "" } : p))}
                          className="px-4 py-2 rounded-xl bg-amber-500 text-black text-xs font-bold hover:bg-amber-400"
                        >
                          Use Embed Player
                        </button>
                      )}
                      {playing.pageUrl && (
                        <a
                          href={playing.pageUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/10 text-white text-xs font-semibold hover:bg-white/20"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Open Original
                        </a>
                      )}
                    </div>
                  </div>
                ) : (
                  <VideoPlayer
                    inline
                    src={playing.url}
                    sources={playing.sources || []}
                    onSourceSelect={(s) => setPlaying((p) => (p ? { ...p, url: s.url } : p))}
                    onRefreshSource={playing.kind === "ph" ? refreshActivePh : refreshActiveXh}
                    startTime={playing.resumeAt || 0}
                    allowShort
                    title={playing.title}
                    quality={playing.meta?.max_resolution || ""}
                    genres={(playing.meta?.categories || []).map((c) => c.name)}
                    description={playing.meta?.description || ""}
                    poster={playing.poster}
                    backdrop={playing.poster}
                    maturityRating="A 18+"
                    onBackClick={() => setPlaying(null)}
                  />
                )}
              </div>

              {/* Compact Bottom Details, Profiles & Related Drawer */}
              {playing.meta && (
                <div className="bg-[#11131a] border-t border-white/10 shrink-0">
                  <div className="px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-3 flex-wrap min-w-0">
                      {playing.meta.uploader?.name && (
                        <button
                          type="button"
                          onClick={() => openProfileTarget(playing.meta.uploader)}
                          className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/[0.08] hover:bg-rose-600/30 ring-1 ring-white/15 hover:ring-rose-500/50 text-xs font-bold text-white transition-colors"
                        >
                          {playing.meta.uploader.avatar ? (
                            <img
                              src={fastPosterUrl(playing.meta.uploader.avatar)}
                              alt=""
                              referrerPolicy="no-referrer"
                              className="w-4 h-4 rounded-full object-cover"
                            />
                          ) : (
                            <User className="w-3.5 h-3.5" />
                          )}
                          <span>{playing.meta.uploader.name}</span>
                          {playing.meta.uploader.subscribers ? (
                            <span className="text-[10px] text-gray-400">
                              · {formatXhCount(playing.meta.uploader.subscribers)} subs
                            </span>
                          ) : null}
                        </button>
                      )}

                      {playing.meta.views ? (
                        <span className="inline-flex items-center gap-1 text-xs text-gray-300">
                          <Eye className="w-3.5 h-3.5 text-gray-400" />
                          {formatXhCount(playing.meta.views)} views
                        </span>
                      ) : null}

                      {playing.meta.rating_percentage ? (
                        <span className="inline-flex items-center gap-1 text-xs text-emerald-400 font-semibold">
                          <ThumbsUp className="w-3.5 h-3.5" />
                          {playing.meta.rating_percentage}%
                        </span>
                      ) : null}

                      {playing.meta.pornstars?.slice(0, 3).map((ps) => (
                        <button
                          key={ps.url || ps.name}
                          type="button"
                          onClick={() => openProfileTarget(ps)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/15 hover:bg-amber-500/30 ring-1 ring-amber-500/30 text-[11px] font-semibold text-amber-300 transition-colors"
                        >
                          <Sparkles className="w-3 h-3" />
                          {ps.name}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowPlayerDetails((s) => !s)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/15 ring-1 ring-white/10 text-xs font-semibold text-white shrink-0"
                    >
                      {showPlayerDetails ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
                      {showPlayerDetails ? "Hide Details" : "Categories, Tags & Related"}
                    </button>
                  </div>

                  {showPlayerDetails && (
                    <div className="px-4 pb-4 pt-2 border-t border-white/10 max-h-[38vh] overflow-y-auto space-y-4">
                      {playing.meta.categories?.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400 mr-1">
                            Categories:
                          </span>
                          {playing.meta.categories.map((cat) => (
                            <button
                              key={cat.slug || cat.name}
                              type="button"
                              onClick={() => openCategoryVideos(cat.slug, cat.name)}
                              className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-rose-600/30 ring-1 ring-white/10 text-xs text-gray-200 hover:text-white transition-colors"
                            >
                              {cat.name}
                            </button>
                          ))}
                        </div>
                      )}

                      {playing.meta.tags?.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400 mr-1">
                            Tags:
                          </span>
                          {playing.meta.tags.slice(0, 18).map((tagName) => (
                            <button
                              key={tagName}
                              type="button"
                              onClick={() => {
                                const isPh = playing?.kind === "ph";
                                setPlaying(null);
                                if (isPh) {
                                  setFilter("ph");
                                  setPhAction({ type: "query", query: tagName, ts: Date.now() });
                                  return;
                                }
                                const next = { ...DEFAULT_XH_FILTERS, query: tagName, quality: "720p" };
                                setXhSearchInput(tagName);
                                setXhFilters(next);
                                setFilter("xh");
                                xhInitializedRef.current = true;
                                fetchXhVideos(next, 1, false);
                              }}
                              className="px-2 py-0.5 rounded-md bg-black/40 hover:bg-white/10 ring-1 ring-white/10 text-[11px] text-gray-300"
                            >
                              #{tagName}
                            </button>
                          ))}
                        </div>
                      )}

                      {playing.related?.length > 0 && (
                        <div>
                          <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-2 flex items-center gap-1.5">
                            <Video className="w-3.5 h-3.5" />
                            Related Videos
                          </p>
                          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-3">
                            {playing.related.slice(0, 12).map((rel) => (
                              <XhVideoCard
                                key={`${rel.id}-${rel.url}`}
                                item={rel}
                                onPlay={playing.kind === "ph" ? openPhItem : openXhItem}
                                onOpenProfile={openProfileTarget}
                              />
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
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
                referrerPolicy="no-referrer"
                className="flex-1 w-full h-full border-0 bg-black"
              />
            </div>
          ),
          document.body
        )}
    </div>
  );
}
