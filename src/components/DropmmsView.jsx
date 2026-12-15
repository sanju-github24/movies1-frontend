import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  ArrowLeft,
  Clock,
  Eye,
  Film,
  Frown,
  Loader2,
  Play,
  Search,
  User,
} from "lucide-react";
import { toast } from "react-toastify";
import { backendUrl } from "../utils/api";
import { LANDSCAPE_GRID, POSTER_SHELL } from "../utils/posterGrid";
import FastPosterImg, { fastPosterUrl, prefetchPosterBatch } from "./FastPoster";
import { formatXhCount } from "./XhVideoCard";
import DropmmsPlayerModal from "./DropmmsPlayerModal";

const DEFAULT_FORUMS = [
  { slug: "2-desi-new-videoz-hd-sd", label: "Desi New Videos" },
  { slug: "4-desi-new-semi-nude-masked-no-face-videos-pics", label: "Desi Semi-Nude" },
  { slug: "5-overseas-desi-videos-pics", label: "Overseas Desi" },
  { slug: "6-desi-models-webcam-girls-lust-web-movies-here", label: "Desi Models" },
  { slug: "21-live-streams-tango-instagram-onlyfans", label: "Live Tango / IG" },
  { slug: "31-desi-old-videos-hd-sd", label: "Desi Old Videos" },
  { slug: "20-onlyfans-exclusive-leaks", label: "OnlyFans Leaks" },
  { slug: "28-lesbian-porn-videos-section", label: "Lesbian Videos" },
];

const SORT_OPTIONS = [
  { key: "last_post", label: "Latest Updated" },
  { key: "start_date", label: "Newest" },
  { key: "views", label: "Most Viewed" },
  { key: "posts", label: "Most Replies" },
];

/**
 * DropMMS Desi MMS explorer + multi-iframe sequential player launcher for the 18+ page.
 */
export default function DropmmsView() {
  const [forum, setForum] = useState("2-desi-new-videoz-hd-sd");
  const [forums, setForums] = useState(DEFAULT_FORUMS);
  const [sort, setSort] = useState("last_post");
  const [searchInput, setSearchInput] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [items, setItems] = useState([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");

  const [resolvingTitle, setResolvingTitle] = useState("");
  const [activeTopic, setActiveTopic] = useState(null);
  const topicCacheRef = useRef(new Map());
  const resolveSeqRef = useRef(0);

  const fetchFeed = useCallback(
    async ({ targetForum, targetSort, targetQuery, targetPage = 1, append = false }) => {
      if (append) setLoadingMore(true);
      else {
        setLoading(true);
        setError("");
      }

      try {
        const params = new URLSearchParams({
          forum: targetForum,
          page: String(targetPage),
        });
        let endpoint = "list";
        if (targetQuery) {
          endpoint = "search";
          params.set("q", targetQuery);
        } else {
          params.set("sort", targetSort);
        }

        const res = await fetch(`${backendUrl}/api/dropmms/${endpoint}?${params.toString()}`, {
          signal: AbortSignal.timeout(45000),
        });
        const data = await res.json();
        if (!res.ok || !data?.ok) {
          throw new Error(data?.error || `HTTP ${res.status}`);
        }

        const nextItems = Array.isArray(data.items) ? data.items : [];
        if (Array.isArray(data.forums) && data.forums.length) {
          setForums(data.forums);
        }
        setItems((prev) => {
          if (!append) return nextItems;
          const seen = new Set(prev.map((x) => x.url));
          return [...prev, ...nextItems.filter((x) => !seen.has(x.url))];
        });
        setPage(targetPage);
        setHasMore(Boolean(data.hasMore));
        prefetchPosterBatch(
          nextItems.map((it) => it.poster).filter(Boolean),
          18
        );
      } catch (err) {
        const msg = err?.message || "Could not load DropMMS videos.";
        if (!append) setError(msg);
        else toast.error(msg);
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    []
  );

  useEffect(() => {
    fetchFeed({
      targetForum: forum,
      targetSort: sort,
      targetQuery: activeQuery,
      targetPage: 1,
      append: false,
    });
  }, [forum, sort, activeQuery, fetchFeed]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setActiveQuery(searchInput.trim());
  };

  const handleOpenTopic = async (item) => {
    if (!item?.url) return;
    const cached = topicCacheRef.current.get(item.url);
    if (cached) {
      setActiveTopic(cached);
      return;
    }

    const seq = ++resolveSeqRef.current;
    setResolvingTitle(item.title || "Loading video...");
    try {
      const res = await fetch(
        `${backendUrl}/api/dropmms/topic?url=${encodeURIComponent(item.url)}`,
        { signal: AbortSignal.timeout(45000) }
      );
      const data = await res.json();
      if (resolveSeqRef.current !== seq) return;
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
      topicCacheRef.current.set(item.url, data);
      if (topicCacheRef.current.size > 100) {
        topicCacheRef.current.delete(topicCacheRef.current.keys().next().value);
      }
      setActiveTopic(data);
    } catch (err) {
      if (resolveSeqRef.current === seq) {
        toast.error(err?.message || "Failed to load video links from topic");
      }
    } finally {
      if (resolveSeqRef.current === seq) {
        setResolvingTitle("");
      }
    }
  };

  const cancelResolve = () => {
    resolveSeqRef.current += 1;
    setResolvingTitle("");
  };

  return (
    <div className="space-y-4">
      {/* Search + Sort Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <form onSubmit={handleSearchSubmit} className="relative w-full sm:w-80 flex gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search DropMMS (e.g. tamil, mallu, bhabhi)..."
              aria-label="Search DropMMS videos"
              className="w-full bg-white/[0.05] ring-1 ring-white/10 focus:ring-white/30 focus:outline-none rounded-xl pl-9 pr-3 py-2 text-sm text-white placeholder-gray-500"
            />
          </div>
          <button
            type="submit"
            className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-bold text-white shrink-0"
          >
            Search
          </button>
          {activeQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchInput("");
                setActiveQuery("");
              }}
              className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-gray-200 shrink-0"
            >
              Clear
            </button>
          )}
        </form>

        {!activeQuery && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {SORT_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setSort(opt.key)}
                className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                  sort === opt.key
                    ? "bg-white text-black"
                    : "bg-white/[0.06] text-gray-300 ring-1 ring-white/10 hover:bg-white/10"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Sub-forum / Category Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        {forums.map((f) => {
          const active = forum === f.slug;
          return (
            <button
              key={f.slug}
              type="button"
              onClick={() => {
                setActiveQuery("");
                setSearchInput("");
                setForum(f.slug);
              }}
              className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                active
                  ? "bg-rose-600 text-white shadow"
                  : "bg-white/[0.06] text-gray-300 ring-1 ring-white/10 hover:bg-white/10"
              }`}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      {/* Feed Body */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-24 text-gray-400">
          <Loader2 className="w-8 h-8 animate-spin mb-3 text-rose-400" />
          <p className="text-sm font-medium">Loading DropMMS videos...</p>
        </div>
      ) : error ? (
        <div className="flex flex-col items-center justify-center py-24 text-center">
          <AlertCircle className="w-10 h-10 text-red-500/80 mb-3" />
          <p className="text-sm text-gray-300 mb-4 max-w-md">{error}</p>
          <button
            type="button"
            onClick={() =>
              fetchFeed({
                targetForum: forum,
                targetSort: sort,
                targetQuery: activeQuery,
                targetPage: 1,
                append: false,
              })
            }
            className="px-4 py-2 rounded-xl bg-white text-black text-xs font-bold hover:bg-gray-200 transition-colors"
          >
            Retry
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-24 text-gray-500">
          <Frown className="w-10 h-10 mb-3 opacity-60" />
          <p className="text-sm">No DropMMS topics found.</p>
        </div>
      ) : (
        <>
          <div className={LANDSCAPE_GRID}>
            {items.map((item, idx) => (
              <button
                key={item.id || item.url}
                type="button"
                onClick={() => handleOpenTopic(item)}
                className="group text-left focus:outline-none"
              >
                <div className={`${POSTER_SHELL} aspect-video relative`}>
                  <FastPosterImg
                    src={item.poster}
                    alt={item.title}
                    priority={idx < 12}
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                    fallback={
                      <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-rose-950/60 via-gray-900 to-black text-white/40 px-3 text-center">
                        <Film className="w-7 h-7 mb-1.5" />
                        <span className="text-[11px] font-semibold line-clamp-2">{item.title}</span>
                      </div>
                    }
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent pointer-events-none" />

                  {item.tag && (
                    <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-600/90 text-white shadow">
                      {item.tag}
                    </span>
                  )}

                  <span className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
                    <span className="w-11 h-11 rounded-full bg-rose-600/90 text-white flex items-center justify-center shadow-xl">
                      <Play className="w-5 h-5 fill-current ml-0.5" />
                    </span>
                  </span>

                  <div className="absolute bottom-2 inset-x-2.5 flex items-center justify-between gap-2 text-[10px] text-white/90 font-semibold pointer-events-none">
                    {item.views > 0 ? (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/65">
                        <Eye className="w-3 h-3 text-gray-300" />
                        {formatXhCount(item.views)}
                      </span>
                    ) : (
                      <span />
                    )}
                    {item.postedLabel && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/65 truncate">
                        <Clock className="w-3 h-3 text-gray-300 shrink-0" />
                        <span className="truncate">{item.postedLabel}</span>
                      </span>
                    )}
                  </div>
                </div>

                <p className="mt-2 text-xs sm:text-sm font-bold text-white line-clamp-2 group-hover:text-rose-300 transition-colors">
                  {item.title}
                </p>

                {item.author?.name && (
                  <div className="mt-1 flex items-center gap-1.5 text-[11px] text-gray-400">
                    {item.author.avatar ? (
                      <img
                        src={fastPosterUrl(item.author.avatar)}
                        alt=""
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="w-4 h-4 rounded-full object-cover"
                      />
                    ) : (
                      <User className="w-3.5 h-3.5 text-gray-500" />
                    )}
                    <span className="truncate">{item.author.name}</span>
                  </div>
                )}
              </button>
            ))}
          </div>

          {hasMore && (
            <div className="mt-10 flex justify-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() =>
                  fetchFeed({
                    targetForum: forum,
                    targetSort: sort,
                    targetQuery: activeQuery,
                    targetPage: page + 1,
                    append: true,
                  })
                }
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 ring-1 ring-white/15 text-sm font-semibold text-white transition-colors disabled:opacity-50"
              >
                {loadingMore && <Loader2 className="w-4 h-4 animate-spin" />}
                Load More (Page {page + 1})
              </button>
            </div>
          )}
        </>
      )}

      {/* Resolving Topic Modal */}
      {resolvingTitle &&
        createPortal(
          <div className="fixed inset-0 z-[2147483000] bg-black/95 flex flex-col items-center justify-center gap-3 text-white px-6 text-center">
            <button
              type="button"
              onClick={cancelResolve}
              aria-label="Back"
              className="absolute top-4 left-4 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <Loader2 className="w-9 h-9 animate-spin text-rose-400" />
            <p className="text-sm font-bold max-w-md line-clamp-2">{resolvingTitle}</p>
            <p className="text-xs font-bold uppercase tracking-widest text-white/60">
              Extracting video iframes...
            </p>
          </div>,
          document.body
        )}

      {/* Sequential Multi-Iframe Player */}
      {activeTopic && (
        <DropmmsPlayerModal
          topic={activeTopic}
          onClose={() => setActiveTopic(null)}
        />
      )}
    </div>
  );
}
