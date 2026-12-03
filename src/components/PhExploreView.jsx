import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Film,
  Frown,
  Grid,
  Loader2,
  Search,
  Shuffle,
  Sparkles,
  Tag,
  User,
  Users,
  X,
} from "lucide-react";
import { LANDSCAPE_GRID } from "../utils/posterGrid";
import { backendUrl } from "../utils/api";
import FastPosterImg, { prefetchPosterBatch } from "./FastPoster";
import XhVideoCard, { formatXhCount } from "./XhVideoCard";

const SUB_TABS = [
  { key: "videos", label: "Videos" },
  { key: "categories", label: "Categories" },
  { key: "studios", label: "Studios" },
  { key: "pornstars", label: "Pornstars" },
];

export default function PhExploreView({ onPlay, externalAction }) {
  const [subTab, setSubTab] = useState("videos"); // videos | categories | studios | pornstars

  // Videos / Search / Category videos state
  const [searchInput, setSearchInput] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState(null); // { name, slug }
  const [sort, setSort] = useState(""); // "" | mv | mr | tr | lg
  const [timeFilter, setTimeFilter] = useState(""); // "" | t | w | m | y
  const [hdOnly, setHdOnly] = useState(false);
  const [videos, setVideos] = useState([]);
  const [vidPage, setVidPage] = useState(1);
  const [vidHasMore, setVidHasMore] = useState(false);
  const [vidLoading, setVidLoading] = useState(false);
  const [vidLoadingMore, setVidLoadingMore] = useState(false);
  const [vidError, setVidError] = useState("");
  const [randomBusy, setRandomBusy] = useState(false);

  // Categories state
  const [categories, setCategories] = useState([]);
  const [catFilter, setCatFilter] = useState("");
  const [catLoading, setCatLoading] = useState(false);
  const [catError, setCatError] = useState("");

  // Studios state + active studio profile
  const [studios, setStudios] = useState([]);
  const [studioPage, setStudioPage] = useState(1);
  const [studioHasMore, setStudioHasMore] = useState(false);
  const [studioLoading, setStudioLoading] = useState(false);
  const [studioLoadingMore, setStudioLoadingMore] = useState(false);
  const [studioError, setStudioError] = useState("");

  // Pornstars state + active pornstar/model/studio detail
  const [pornstars, setPornstars] = useState([]);
  const [psPage, setPsPage] = useState(1);
  const [psHasMore, setPsHasMore] = useState(false);
  const [psLoading, setPsLoading] = useState(false);
  const [psLoadingMore, setPsLoadingMore] = useState(false);
  const [psError, setPsError] = useState("");

  // Active Performer or Studio Detail
  const [activeProfile, setActiveProfile] = useState(null); // { kind: 'studio' | 'pornstar', slug, name, avatar_url }
  const [profileVideos, setProfileVideos] = useState([]);
  const [profPage, setProfPage] = useState(1);
  const [profHasMore, setProfHasMore] = useState(false);
  const [profLoading, setProfLoading] = useState(false);
  const [profLoadingMore, setProfLoadingMore] = useState(false);
  const [profError, setProfError] = useState("");
  const [profileLookup, setProfileLookup] = useState("");

  const loadVideos = useCallback(
    async ({ query, category, nextSort, nextTime, nextHd, page = 1, append = false }) => {
      if (append) setVidLoadingMore(true);
      else {
        setVidLoading(true);
        setVidError("");
      }
      try {
        let url;
        const params = new URLSearchParams({ page: String(page) });
        if (nextSort) params.set("sort", nextSort);
        if (category?.slug) {
          url = `${backendUrl}/api/ph/category/${encodeURIComponent(category.slug)}?${params.toString()}`;
        } else {
          if (query) params.set("q", query);
          if (nextTime) params.set("t", nextTime);
          if (nextHd) params.set("hd", "1");
          url = `${backendUrl}/api/ph/trending?${params.toString()}`;
        }
        const res = await fetch(url, { signal: AbortSignal.timeout(45000) });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
        setVidPage(page);
        setVidHasMore(Boolean(data.has_more));
        setVideos((prev) => (append ? [...prev, ...(data.items || [])] : data.items || []));
        prefetchPosterBatch((data.items || []).map((it) => it.thumbnail), 18);
      } catch (err) {
        if (!append) setVidError(err.message || "Failed to load Pornhub videos");
      } finally {
        setVidLoading(false);
        setVidLoadingMore(false);
      }
    },
    []
  );

  const loadCategories = useCallback(async () => {
    if (categories.length > 0 || catLoading) return;
    setCatLoading(true);
    setCatError("");
    try {
      const res = await fetch(`${backendUrl}/api/ph/categories`, { signal: AbortSignal.timeout(40000) });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setCategories(data.categories || []);
    } catch (err) {
      setCatError(err.message || "Failed to load categories");
    } finally {
      setCatLoading(false);
    }
  }, [categories.length, catLoading]);

  const loadStudios = useCallback(async (page = 1, append = false) => {
    if (append) setStudioLoadingMore(true);
    else {
      setStudioLoading(true);
      setStudioError("");
    }
    try {
      const res = await fetch(`${backendUrl}/api/ph/studios?page=${page}`, {
        signal: AbortSignal.timeout(40000),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setStudioPage(page);
      setStudioHasMore(Boolean(data.has_more));
      setStudios((prev) => (append ? [...prev, ...(data.items || [])] : data.items || []));
    } catch (err) {
      if (!append) setStudioError(err.message || "Failed to load studios");
    } finally {
      setStudioLoading(false);
      setStudioLoadingMore(false);
    }
  }, []);

  const loadPornstars = useCallback(async (page = 1, append = false) => {
    if (append) setPsLoadingMore(true);
    else {
      setPsLoading(true);
      setPsError("");
    }
    try {
      const res = await fetch(`${backendUrl}/api/ph/pornstars?page=${page}`, {
        signal: AbortSignal.timeout(40000),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setPsPage(page);
      setPsHasMore(Boolean(data.has_more));
      setPornstars((prev) => (append ? [...prev, ...(data.items || [])] : data.items || []));
      prefetchPosterBatch((data.items || []).map((it) => it.avatar_url), 24);
    } catch (err) {
      if (!append) setPsError(err.message || "Failed to load pornstars");
    } finally {
      setPsLoading(false);
      setPsLoadingMore(false);
    }
  }, []);

  const loadProfileDetail = useCallback(async (target, page = 1, append = false) => {
    if (!target) return;
    if (append) setProfLoadingMore(true);
    else {
      setProfLoading(true);
      setProfError("");
      setProfileVideos([]);
    }
    try {
      const isStudio = target.kind === "studio" || target.kind === "channel" || /\/channels\//i.test(target.url || "");
      const slug = target.slug || String(target.url || target.name || "").replace(/\/$/, "").split("/").pop();
      const endpoint = isStudio
        ? `${backendUrl}/api/ph/studio/${encodeURIComponent(slug)}?page=${page}`
        : `${backendUrl}/api/ph/pornstar/${encodeURIComponent(slug)}?page=${page}`;
      const res = await fetch(endpoint, { signal: AbortSignal.timeout(45000) });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setActiveProfile((prev) => ({
        ...(prev || target),
        ...(data.profile || {}),
        kind: isStudio ? "studio" : data.profile?.kind || "pornstar",
        slug: data.slug || slug,
      }));
      setProfPage(page);
      setProfHasMore(Boolean(data.has_more));
      setProfileVideos((prev) => (append ? [...prev, ...(data.items || [])] : data.items || []));
      prefetchPosterBatch((data.items || []).map((it) => it.thumbnail), 18);
    } catch (err) {
      if (!append) setProfError(err.message || "Failed to load profile");
    } finally {
      setProfLoading(false);
      setProfLoadingMore(false);
    }
  }, []);

  // Initial trending fetch
  useEffect(() => {
    loadVideos({ query: "", category: null, nextSort: "", nextTime: "", nextHd: false, page: 1, append: false });
  }, [loadVideos]);

  // Handle lazy sub-tab loads
  useEffect(() => {
    if (subTab === "categories" && categories.length === 0) loadCategories();
    if (subTab === "studios" && studios.length === 0 && !studioLoading) loadStudios(1, false);
    if (subTab === "pornstars" && pornstars.length === 0 && !psLoading) loadPornstars(1, false);
  }, [subTab, categories.length, studios.length, studioLoading, pornstars.length, psLoading, loadCategories, loadStudios, loadPornstars]);

  // Handle external navigation (e.g. clicking pornstar/studio/category from Player Drawer)
  useEffect(() => {
    if (!externalAction) return;
    if (externalAction.type === "category" && externalAction.slug) {
      const catObj = { name: externalAction.name || externalAction.slug, slug: externalAction.slug };
      setActiveProfile(null);
      setActiveCategory(catObj);
      setActiveQuery("");
      setSearchInput("");
      setSubTab("videos");
      loadVideos({ query: "", category: catObj, nextSort: sort, nextTime: "", nextHd: hdOnly, page: 1, append: false });
    } else if (externalAction.type === "query" && externalAction.query) {
      setActiveProfile(null);
      setActiveCategory(null);
      setActiveQuery(externalAction.query);
      setSearchInput(externalAction.query);
      setSubTab("videos");
      loadVideos({ query: externalAction.query, category: null, nextSort: sort, nextTime: timeFilter, nextHd: hdOnly, page: 1, append: false });
    } else if (externalAction.type === "profile" && externalAction.target) {
      const t = externalAction.target;
      const isStudio = t.kind === "studio" || t.kind === "channel" || /\/channels\//i.test(t.url || "");
      setSubTab(isStudio ? "studios" : "pornstars");
      setActiveProfile(t);
      loadProfileDetail(t, 1, false);
    }
  }, [externalAction, loadVideos, loadProfileDetail, sort, timeFilter, hdOnly]);

  const handleOpenUploader = (target) => {
    if (!target) return;
    const isStudio = target.kind === "studio" || target.kind === "channel" || /\/channels\//i.test(target.url || "");
    setSubTab(isStudio ? "studios" : "pornstars");
    setActiveProfile(target);
    loadProfileDetail(target, 1, false);
  };

  const handleRandomPick = async () => {
    if (randomBusy) return;
    setRandomBusy(true);
    try {
      const res = await fetch(`${backendUrl}/api/ph/random`, { signal: AbortSignal.timeout(40000) });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Random failed");
      const pick = data.item || { id: data.randomVideo, video_id: data.randomVideo, title: `Video ${data.randomVideo}` };
      onPlay(pick);
    } catch (err) {
      setVidError(err.message || "Could not pick a random video");
    } finally {
      setRandomBusy(false);
    }
  };

  const visibleCategories = useMemo(() => {
    const q = catFilter.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter((c) => c.name.toLowerCase().includes(q) || c.slug.includes(q));
  }, [categories, catFilter]);

  return (
    <div className="space-y-5">
      {/* Sub-navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
          {SUB_TABS.map((t) => {
            const active = subTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => {
                  setSubTab(t.key);
                  setActiveProfile(null);
                }}
                className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
                  active
                    ? "bg-amber-500 text-black shadow-lg"
                    : "bg-white/[0.06] text-gray-300 ring-1 ring-white/10 hover:bg-white/10"
                }`}
              >
                {t.key === "videos" && <Film className="w-3.5 h-3.5" />}
                {t.key === "categories" && <Grid className="w-3.5 h-3.5" />}
                {t.key === "studios" && <Building2 className="w-3.5 h-3.5" />}
                {t.key === "pornstars" && <Users className="w-3.5 h-3.5" />}
                {t.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={randomBusy}
          onClick={handleRandomPick}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.08] hover:bg-amber-500/20 ring-1 ring-white/15 hover:ring-amber-500/40 text-xs font-bold text-amber-300 transition-colors disabled:opacity-50 shrink-0"
        >
          {randomBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Shuffle className="w-3.5 h-3.5" />}
          Random Video
        </button>
      </div>

      {/* ==================== PROFILE / STUDIO DETAIL VIEW ==================== */}
      {activeProfile ? (
        <div className="space-y-5">
          <button
            type="button"
            onClick={() => setActiveProfile(null)}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 ring-1 ring-white/10 text-xs sm:text-sm font-semibold text-white"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to {subTab === "studios" ? "Studios" : "Pornstars"}
          </button>

          <div className="rounded-2xl bg-gradient-to-br from-white/[0.07] via-white/[0.04] to-amber-500/[0.06] ring-1 ring-white/10 p-5 flex items-center gap-4">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-white/[0.06] ring-1 ring-white/15 overflow-hidden relative flex items-center justify-center shrink-0">
              <FastPosterImg
                src={activeProfile.avatar_url}
                alt={activeProfile.name}
                priority
                className="w-full h-full object-cover"
                fallback={<User className="w-8 h-8 text-gray-500" />}
              />
            </div>
            <div>
              <h2 className="text-xl sm:text-2xl font-black text-white">{activeProfile.name || activeProfile.slug}</h2>
              <span className="inline-flex items-center gap-1 mt-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/30">
                {activeProfile.kind || "pornstar"}
              </span>
            </div>
          </div>

          {profLoading ? (
            <div className="flex flex-col items-center justify-center py-20 text-gray-400">
              <Loader2 className="w-8 h-8 animate-spin mb-3 text-amber-400" />
              <p className="text-sm font-medium">Loading videos...</p>
            </div>
          ) : profError ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <AlertCircle className="w-9 h-9 text-red-500/80 mb-3" />
              <p className="text-sm text-gray-300 mb-4">{profError}</p>
              <button
                type="button"
                onClick={() => loadProfileDetail(activeProfile, 1, false)}
                className="px-4 py-2 rounded-xl bg-white text-black text-xs font-bold"
              >
                Retry
              </button>
            </div>
          ) : profileVideos.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-gray-500">
              <Frown className="w-9 h-9 mb-3 opacity-60" />
              <p className="text-sm">No videos found for this profile.</p>
            </div>
          ) : (
            <>
              <div className={LANDSCAPE_GRID}>
                {profileVideos.map((item, idx) => (
                  <XhVideoCard
                    key={`${item.id}-${item.url}`}
                    item={item}
                    priority={idx < 12}
                    onPlay={onPlay}
                    onOpenProfile={handleOpenUploader}
                  />
                ))}
              </div>
              {profHasMore && (
                <div className="pt-4 flex justify-center">
                  <button
                    type="button"
                    disabled={profLoadingMore}
                    onClick={() => loadProfileDetail(activeProfile, profPage + 1, true)}
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 ring-1 ring-white/15 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {profLoadingMore && <Loader2 className="w-4 h-4 animate-spin" />}
                    Load More Videos
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      ) : subTab === "videos" ? (
        /* ==================== VIDEOS / TRENDING / SEARCH ==================== */
        <div className="space-y-5">
          <div className="rounded-2xl bg-white/[0.04] ring-1 ring-white/10 p-4 space-y-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const q = searchInput.trim();
                setActiveCategory(null);
                setActiveQuery(q);
                loadVideos({ query: q, category: null, nextSort: sort, nextTime: timeFilter, nextHd: hdOnly, page: 1, append: false });
              }}
              className="flex flex-col sm:flex-row gap-2.5"
            >
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search Pornhub videos (p-api)..."
                  className="w-full bg-black/40 ring-1 ring-white/15 focus:ring-amber-500/60 focus:outline-none rounded-xl pl-10 pr-9 py-2.5 text-sm text-white placeholder-gray-500"
                />
                {searchInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput("");
                      if (activeQuery) {
                        setActiveQuery("");
                        loadVideos({ query: "", category: activeCategory, nextSort: sort, nextTime: timeFilter, nextHd: hdOnly, page: 1, append: false });
                      }
                    }}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black text-sm font-bold transition-colors shrink-0"
              >
                Search
              </button>
            </form>

            {/* Filters */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {[
                { val: "", label: "Trending / Default" },
                { val: "mv", label: "Most Viewed" },
                { val: "mr", label: "Newest" },
                { val: "tr", label: "Top Rated" },
                { val: "lg", label: "Longest" },
              ].map((opt) => (
                <button
                  key={opt.val || "def"}
                  type="button"
                  onClick={() => {
                    setSort(opt.val);
                    loadVideos({ query: activeQuery, category: activeCategory, nextSort: opt.val, nextTime: timeFilter, nextHd: hdOnly, page: 1, append: false });
                  }}
                  className={`px-3 py-1.5 rounded-full font-semibold transition-colors ${
                    sort === opt.val
                      ? "bg-white text-black"
                      : "bg-black/40 text-gray-300 ring-1 ring-white/10 hover:bg-white/10"
                  }`}
                >
                  {opt.label}
                </button>
              ))}

              <select
                value={timeFilter}
                onChange={(e) => {
                  const v = e.target.value;
                  setTimeFilter(v);
                  loadVideos({ query: activeQuery, category: activeCategory, nextSort: sort, nextTime: v, nextHd: hdOnly, page: 1, append: false });
                }}
                aria-label="Period"
                className="bg-[#171920] ring-1 ring-white/15 rounded-xl px-3 py-1.5 text-white focus:outline-none"
              >
                <option value="">Any Time</option>
                <option value="t">Today</option>
                <option value="w">This Week</option>
                <option value="m">This Month</option>
                <option value="y">This Year</option>
              </select>

              <button
                type="button"
                onClick={() => {
                  const next = !hdOnly;
                  setHdOnly(next);
                  loadVideos({ query: activeQuery, category: activeCategory, nextSort: sort, nextTime: timeFilter, nextHd: next, page: 1, append: false });
                }}
                className={`px-3 py-1.5 rounded-xl font-bold ring-1 transition-colors ${
                  hdOnly
                    ? "bg-amber-500 text-black ring-amber-400"
                    : "bg-black/40 text-gray-300 ring-white/10 hover:bg-white/10"
                }`}
              >
                HD Only
              </button>

              {activeCategory && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full font-bold bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/35">
                  <Tag className="w-3 h-3" />
                  {activeCategory.name}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveCategory(null);
                      loadVideos({ query: activeQuery, category: null, nextSort: sort, nextTime: timeFilter, nextHd: hdOnly, page: 1, append: false });
                    }}
                    className="hover:text-white"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              )}
            </div>
          </div>

          {vidLoading ? (
            <div className="flex flex-col items-center justify-center py-24 text-gray-400">
              <Loader2 className="w-8 h-8 animate-spin mb-3 text-amber-400" />
              <p className="text-sm font-medium">Loading Pornhub videos...</p>
            </div>
          ) : vidError ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <AlertCircle className="w-10 h-10 text-red-500/80 mb-3" />
              <p className="text-sm text-gray-300 mb-4">{vidError}</p>
              <button
                type="button"
                onClick={() => loadVideos({ query: activeQuery, category: activeCategory, nextSort: sort, nextTime: timeFilter, nextHd: hdOnly, page: 1, append: false })}
                className="px-4 py-2 rounded-xl bg-white text-black text-xs font-bold"
              >
                Retry
              </button>
            </div>
          ) : videos.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-gray-500">
              <Frown className="w-10 h-10 mb-3 opacity-60" />
              <p className="text-sm">No videos found.</p>
            </div>
          ) : (
            <>
              <div className={LANDSCAPE_GRID}>
                {videos.map((item, idx) => (
                  <XhVideoCard
                    key={`${item.id}-${item.url}`}
                    item={item}
                    priority={idx < 12}
                    onPlay={onPlay}
                    onOpenProfile={handleOpenUploader}
                  />
                ))}
              </div>
              {vidHasMore && (
                <div className="mt-8 flex justify-center">
                  <button
                    type="button"
                    disabled={vidLoadingMore}
                    onClick={() => loadVideos({ query: activeQuery, category: activeCategory, nextSort: sort, nextTime: timeFilter, nextHd: hdOnly, page: vidPage + 1, append: true })}
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 ring-1 ring-white/15 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {vidLoadingMore && <Loader2 className="w-4 h-4 animate-spin" />}
                    Load More (Page {vidPage + 1})
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      ) : subTab === "categories" ? (
        /* ==================== CATEGORIES DIRECTORY ==================== */
        <div className="space-y-4">
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value)}
              placeholder="Filter Pornhub categories..."
              className="w-full bg-white/[0.05] ring-1 ring-white/10 focus:ring-amber-500/50 focus:outline-none rounded-xl pl-9 pr-3 py-2 text-sm text-white placeholder-gray-500"
            />
          </div>

          {catLoading ? (
            <div className="flex flex-col items-center justify-center py-24 text-gray-400">
              <Loader2 className="w-8 h-8 animate-spin mb-3 text-amber-400" />
              <p className="text-sm font-medium">Loading categories...</p>
            </div>
          ) : catError ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <AlertCircle className="w-10 h-10 text-red-500/80 mb-3" />
              <p className="text-sm text-gray-300 mb-4">{catError}</p>
              <button type="button" onClick={loadCategories} className="px-4 py-2 rounded-xl bg-white text-black text-xs font-bold">
                Retry
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
              {visibleCategories.map((cat) => (
                <button
                  key={`${cat.id}-${cat.slug}`}
                  type="button"
                  onClick={() => {
                    setActiveCategory(cat);
                    setActiveQuery("");
                    setSearchInput("");
                    setSubTab("videos");
                    loadVideos({ query: "", category: cat, nextSort: sort, nextTime: "", nextHd: hdOnly, page: 1, append: false });
                  }}
                  className="group rounded-xl bg-white/[0.05] hover:bg-amber-500/15 ring-1 ring-white/10 hover:ring-amber-500/50 p-3.5 text-left transition-all"
                >
                  <p className="text-sm font-bold text-white group-hover:text-amber-300 truncate">{cat.name}</p>
                  {cat.video_count > 0 && (
                    <p className="text-[11px] text-gray-400 mt-1">{formatXhCount(cat.video_count)} videos</p>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : subTab === "studios" ? (
        /* ==================== STUDIOS DIRECTORY ==================== */
        <div className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const slug = profileLookup.trim();
              if (!slug) return;
              handleOpenUploader({ name: slug, slug, kind: "studio" });
            }}
            className="flex items-center gap-2 max-w-md"
          >
            <input
              type="text"
              value={profileLookup}
              onChange={(e) => setProfileLookup(e.target.value)}
              placeholder="Open studio slug directly (e.g. brazzers)..."
              className="flex-1 bg-white/[0.05] ring-1 ring-white/10 focus:ring-amber-500/50 focus:outline-none rounded-xl px-3.5 py-2 text-xs sm:text-sm text-white placeholder-gray-500"
            />
            <button type="submit" className="px-4 py-2 rounded-xl bg-white text-black text-xs font-bold">
              Open Studio
            </button>
          </form>

          {studioLoading ? (
            <div className="flex flex-col items-center justify-center py-24 text-gray-400">
              <Loader2 className="w-8 h-8 animate-spin mb-3 text-amber-400" />
              <p className="text-sm font-medium">Loading studios...</p>
            </div>
          ) : studioError ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <AlertCircle className="w-10 h-10 text-red-500/80 mb-3" />
              <p className="text-sm text-gray-300 mb-4">{studioError}</p>
              <button type="button" onClick={() => loadStudios(1, false)} className="px-4 py-2 rounded-xl bg-white text-black text-xs font-bold">
                Retry
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
                {studios.map((st, idx) => (
                  <button
                    key={st.slug}
                    type="button"
                    onClick={() => handleOpenUploader({ ...st, kind: "studio" })}
                    className="group rounded-xl bg-white/[0.05] hover:bg-amber-500/15 ring-1 ring-white/10 hover:ring-amber-500/50 p-3.5 text-left transition-all flex items-center gap-3"
                  >
                    <div className="w-10 h-10 rounded-lg bg-black/40 ring-1 ring-white/10 overflow-hidden relative flex items-center justify-center shrink-0">
                      <FastPosterImg
                        src={st.avatar_url}
                        alt={st.name}
                        priority={idx < 12}
                        className="w-full h-full object-cover"
                        fallback={<Building2 className="w-5 h-5 text-amber-400/80" />}
                      />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-bold text-white group-hover:text-amber-300 truncate">{st.name}</p>
                      <p className="text-[11px] text-gray-400 truncate">Studio</p>
                    </div>
                  </button>
                ))}
              </div>
              {studioHasMore && (
                <div className="mt-8 flex justify-center">
                  <button
                    type="button"
                    disabled={studioLoadingMore}
                    onClick={() => loadStudios(studioPage + 1, true)}
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 ring-1 ring-white/15 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {studioLoadingMore && <Loader2 className="w-4 h-4 animate-spin" />}
                    Load More Studios
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        /* ==================== PORNSTARS DIRECTORY ==================== */
        <div className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const slug = profileLookup.trim();
              if (!slug) return;
              handleOpenUploader({ name: slug, slug, kind: "pornstar" });
            }}
            className="flex items-center gap-2 max-w-md"
          >
            <input
              type="text"
              value={profileLookup}
              onChange={(e) => setProfileLookup(e.target.value)}
              placeholder="Open pornstar name or slug directly..."
              className="flex-1 bg-white/[0.05] ring-1 ring-white/10 focus:ring-amber-500/50 focus:outline-none rounded-xl px-3.5 py-2 text-xs sm:text-sm text-white placeholder-gray-500"
            />
            <button type="submit" className="px-4 py-2 rounded-xl bg-white text-black text-xs font-bold">
              Open Profile
            </button>
          </form>

          {psLoading ? (
            <div className="flex flex-col items-center justify-center py-24 text-gray-400">
              <Loader2 className="w-8 h-8 animate-spin mb-3 text-amber-400" />
              <p className="text-sm font-medium">Loading top pornstars...</p>
            </div>
          ) : psError ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <AlertCircle className="w-10 h-10 text-red-500/80 mb-3" />
              <p className="text-sm text-gray-300 mb-4">{psError}</p>
              <button type="button" onClick={() => loadPornstars(1, false)} className="px-4 py-2 rounded-xl bg-white text-black text-xs font-bold">
                Retry
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
                {pornstars.map((ps, idx) => (
                  <button
                    key={ps.slug}
                    type="button"
                    onClick={() => handleOpenUploader({ ...ps, kind: ps.kind || "pornstar" })}
                    className="group rounded-2xl bg-white/[0.04] hover:bg-white/[0.08] ring-1 ring-white/10 hover:ring-amber-500/50 p-3 text-left transition-all flex flex-col"
                  >
                    <div className="aspect-square w-full rounded-xl overflow-hidden bg-black/40 relative mb-2.5">
                      <FastPosterImg
                        src={ps.avatar_url}
                        alt={ps.name}
                        priority={idx < 18}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                        fallback={
                          <div className="w-full h-full flex items-center justify-center text-gray-600">
                            <User className="w-9 h-9" />
                          </div>
                        }
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent pointer-events-none" />
                    </div>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <p className="text-sm font-bold text-white truncate group-hover:text-amber-300">{ps.name}</p>
                      {ps.is_verified && <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                    </div>
                    {(ps.videos_count || ps.views_count) && (
                      <p className="mt-1 text-[11px] text-gray-400 truncate">
                        {[ps.videos_count ? `${ps.videos_count} vids` : "", ps.views_count ? `${ps.views_count} views` : ""]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    )}
                  </button>
                ))}
              </div>
              {psHasMore && (
                <div className="mt-8 flex justify-center">
                  <button
                    type="button"
                    disabled={psLoadingMore}
                    onClick={() => loadPornstars(psPage + 1, true)}
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 ring-1 ring-white/15 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {psLoadingMore && <Loader2 className="w-4 h-4 animate-spin" />}
                    Load More Pornstars
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
