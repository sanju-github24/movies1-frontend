import React, { useEffect, useMemo, useState } from "react";
import { Bookmark, BookmarkCheck, CalendarClock, ChevronRight, Star } from "lucide-react";
import ScrollRow from "./ScrollRow";
import { inMyList, toggleMyList } from "../utils/myList";

const PLATFORM_DOT = {
  Netflix: "#E50914",
  "Prime Video": "#00A8E1",
  JioHotstar: "#3B82F6",
  "Apple TV+": "#E5E7EB",
  SonyLIV: "#F59E0B",
  ZEE5: "#A855F7",
  MUBI: "#38BDF8",
  Aha: "#F97316",
  "Sun NXT": "#FACC15",
  "MX Player": "#2563EB",
  Hoichoi: "#EF4444",
};

const EVENT_PILL_STYLE = {
  Finale: "bg-amber-500/20 text-amber-200 border-amber-400/35",
  "Series Premiere": "bg-sky-500/20 text-sky-200 border-sky-400/35",
  "New Season": "bg-indigo-500/20 text-indigo-200 border-indigo-400/35",
  "TV Premiere": "bg-purple-500/20 text-purple-200 border-purple-400/35",
  "OTT Premiere": "bg-black/65 text-white/90 border-white/15",
  "New Episode": "bg-black/65 text-gray-200 border-white/15",
};

const addDays = (iso, n) => {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
};

const formatDateShort = (iso) => {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
};

const formatWeekdayShort = (iso) => {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
};

const formatTabLabel = (iso, todayIso) => {
  if (iso === todayIso) return "Today";
  if (iso === addDays(todayIso, 1)) return "Tomorrow";
  const [ty, tm, td] = todayIso.split("-").map(Number);
  const [y, m, d] = iso.split("-").map(Number);
  const diffDays = Math.round(
    (Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / 86400e3
  );
  if (diffDays <= 6) return formatWeekdayShort(iso);
  return formatDateShort(iso);
};

const formatTimingBadge = (iso, todayIso) => {
  if (iso === todayIso) return { label: "Today", live: true };
  const tomorrowIso = addDays(todayIso, 1);
  if (iso === tomorrowIso) return { label: "Tomorrow", live: false };
  const [ty, tm, td] = todayIso.split("-").map(Number);
  const [y, m, d] = iso.split("-").map(Number);
  const diffDays = Math.round(
    (Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / 86400e3
  );
  if (diffDays > 1 && diffDays <= 6) {
    return { label: `${formatWeekdayShort(iso)} · ${formatDateShort(iso)}`, live: false };
  }
  return { label: formatDateShort(iso), live: false };
};

/**
 * Unified "Upcoming on OTT" horizontal schedule row mixing movies and series
 * together chronologically with landscape 16:9 cover posters, day filter chips,
 * OTT platform pills, and direct Save / Detail sheet integration.
 */
export default function UpcomingOttRow({ apiBase = "", onSelect }) {
  const [items, setItems] = useState([]);
  const [todayIst, setTodayIst] = useState(() =>
    new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10)
  );
  const [loading, setLoading] = useState(true);
  const [selectedTab, setSelectedTab] = useState("all");
  const [viewAll, setViewAll] = useState(false);
  const [savedTick, setSavedTick] = useState(0);

  useEffect(() => {
    let alive = true;
    const base = String(apiBase || "").replace(/\/$/, "");
    fetch(`${base}/api/upcoming-ott`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive) return;
        if (d?.todayIst) setTodayIst(d.todayIst);
        setItems(Array.isArray(d?.items) ? d.items : []);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [apiBase]);

  // Build concise day filter tabs from the real upcoming dates returned.
  const tabs = useMemo(() => {
    if (!items.length) return [];
    const dateCounts = new Map();
    for (const it of items) {
      if (!it.release_date) continue;
      dateCounts.set(it.release_date, (dateCounts.get(it.release_date) || 0) + 1);
    }
    const sortedDates = [...dateCounts.keys()].sort();
    const nearDates = sortedDates.slice(0, 5);
    const laterCount = sortedDates
      .slice(5)
      .reduce((sum, d) => sum + (dateCounts.get(d) || 0), 0);

    const out = [{ id: "all", label: "All", count: items.length, isToday: false }];
    for (const d of nearDates) {
      out.push({
        id: d,
        label: formatTabLabel(d, todayIst),
        count: dateCounts.get(d) || 0,
        isToday: d === todayIst,
      });
    }
    if (laterCount > 0) {
      out.push({
        id: "later",
        label: "Later",
        count: laterCount,
        isToday: false,
        cutoff: nearDates[nearDates.length - 1],
      });
    }
    return out;
  }, [items, todayIst]);

  const filtered = useMemo(() => {
    if (selectedTab === "all") return items;
    if (selectedTab === "later") {
      const laterTab = tabs.find((t) => t.id === "later");
      return laterTab?.cutoff
        ? items.filter((it) => it.release_date > laterTab.cutoff)
        : items;
    }
    return items.filter((it) => it.release_date === selectedTab);
  }, [items, selectedTab, tabs]);

  if (!loading && !items.length) return null;

  const toSheetMovie = (it) => ({
    ...it,
    id: it.id,
    tmdb_id: it.tmdb_id,
    slug: String(it.tmdb_id || it.slug),
    title: it.title,
    poster: it.poster_url || it.cover_poster_url,
    cover_poster: it.cover_poster_url,
    title_logo: it.title_logo || null,
    trailer_key: it.trailer_key || null,
    imdb_rating: it.imdb_rating && it.imdb_rating !== "0.0" ? it.imdb_rating : "",
    imdb: it.imdb_rating && it.imdb_rating !== "0.0" ? it.imdb_rating : "",
    language: it.language_display ? [it.language_display] : [],
    genres: it.genres || [],
    year: it.year || "",
    description: it.description || "",
    content_type: it.content_type || "movie",
    _fresh: true,
    source: "tmdb",
    isTmdbOnly: true,
  });

  const handleToggleSave = (e, it) => {
    e.stopPropagation();
    toggleMyList(toSheetMovie(it));
    setSavedTick((t) => t + 1);
  };

  const renderCard = (it) => {
    const timing = formatTimingBadge(it.release_date, todayIst);
    const eventStyle = EVENT_PILL_STYLE[it.event_tag] || EVENT_PILL_STYLE["OTT Premiere"];
    const dotColor = PLATFORM_DOT[it.platform] || "#60A5FA";
    const cardSlug = String(it.tmdb_id || it.slug);
    const saved = savedTick >= 0 && inMyList(cardSlug);
    const hasRating = it.imdb_rating && Number(it.imdb_rating) > 0;
    const secondaryLine =
      it.subtitle ||
      [
        it.language_display,
        ...(it.genres || []).slice(0, 2),
      ]
        .filter(Boolean)
        .join(" · ") ||
      `Streaming ${formatDateShort(it.release_date)}`;

    return (
      <article
        key={it.id}
        className="group relative flex flex-col text-left rounded-2xl focus-within:ring-2 focus-within:ring-blue-400"
      >
        <div
          role="button"
          tabIndex={0}
          onClick={() => onSelect?.(toSheetMovie(it))}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onSelect?.(toSheetMovie(it));
            }
          }}
          aria-label={`${it.title} — ${it.platform || "OTT"} ${timing.label}`}
          className="cursor-pointer focus:outline-none"
        >
          {/* 16:9 Landscape Cover Poster */}
          <div className="relative aspect-video w-full overflow-hidden rounded-2xl bg-[#10131c] ring-1 ring-white/10 group-hover:ring-white/30 transition-all duration-300 shadow-xl">
            <img
              src={it.cover_poster_url || it.poster_url || "/default-poster.jpg"}
              alt={it.title}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={(e) => {
                if (it.poster_url && e.currentTarget.src !== it.poster_url) {
                  e.currentTarget.src = it.poster_url;
                }
              }}
              className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105 motion-reduce:transform-none"
            />

            {/* Vignette for clean text/logo contrast */}
            <div className="absolute inset-0 bg-gradient-to-t from-[#070709]/95 via-[#070709]/25 to-black/30 pointer-events-none" />

            {/* Top-left Release Timing Pill */}
            <span
              className={`absolute top-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold tracking-wide backdrop-blur-md border ${
                timing.live
                  ? "bg-emerald-500/20 text-emerald-200 border-emerald-400/40"
                  : "bg-black/65 text-white/95 border-white/15"
              }`}
            >
              {timing.live && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse motion-reduce:animate-none" />
              )}
              {timing.label}
            </span>

            {/* Top-right Event Tag */}
            {it.event_tag && (
              <span
                className={`absolute top-2.5 right-2.5 rounded-full px-2.5 py-1 text-[10px] font-bold tracking-wide backdrop-blur-md border ${eventStyle}`}
              >
                {it.event_tag}
              </span>
            )}

            {/* Bottom-left Title Logo (when TMDB provides one) or Format Tag */}
            <div className="absolute bottom-2.5 left-3 right-28 flex items-end pointer-events-none">
              {it.title_logo ? (
                <img
                  src={it.title_logo}
                  alt=""
                  aria-hidden="true"
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  className="max-h-9 sm:max-h-10 max-w-full object-contain object-left drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]"
                />
              ) : (
                <span className="inline-flex items-center rounded-md bg-black/55 backdrop-blur-sm border border-white/10 px-2 py-0.5 text-[10px] font-semibold text-white/85">
                  {it.content_type === "tv" ? "Series" : "Movie"}
                  {it.language_display ? ` · ${it.language_display}` : ""}
                </span>
              )}
            </div>

            {/* Bottom-right OTT Platform Brand Pill */}
            {it.platform && (
              <span className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1.5 rounded-full bg-black/75 backdrop-blur-md border border-white/15 px-2.5 py-1 text-[10px] font-bold text-white shadow-md">
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: dotColor }}
                />
                {it.platform}
              </span>
            )}
          </div>

          {/* Caption below 16:9 cover */}
          <div className="mt-2 px-0.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[14px] sm:text-[15px] font-bold text-white truncate group-hover:text-blue-300 transition-colors">
                {it.title}
              </h3>
              <button
                type="button"
                onClick={(e) => handleToggleSave(e, it)}
                aria-label={saved ? `Remove ${it.title} from My List` : `Remind me / Save ${it.title}`}
                title={saved ? "Saved in My List" : "Remind me / Save"}
                className={`shrink-0 p-1.5 -mr-1 rounded-lg transition-colors ${
                  saved
                    ? "text-amber-300 bg-amber-400/10 hover:bg-amber-400/20"
                    : "text-gray-400 hover:text-white hover:bg-white/10"
                }`}
              >
                {saved ? <BookmarkCheck className="w-4 h-4" /> : <Bookmark className="w-4 h-4" />}
              </button>
            </div>
            <div className="flex items-center justify-between gap-2 mt-0.5 text-[11px] sm:text-xs text-gray-400">
              <span className="truncate">{secondaryLine}</span>
              {hasRating ? (
                <span className="shrink-0 inline-flex items-center gap-1 text-amber-300/90 font-semibold">
                  <Star className="w-3 h-3 fill-current" aria-hidden="true" />
                  {it.imdb_rating}
                </span>
              ) : (
                <span className="shrink-0 text-gray-500 font-medium">
                  {formatDateShort(it.release_date)}
                </span>
              )}
            </div>
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="mb-8 sm:mb-10">
      {/* Header Row */}
      <div className="flex items-center justify-between mb-2.5 sm:mb-3 px-0.5 gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-[17px] sm:text-xl font-bold text-white tracking-[-0.01em] flex items-center gap-2">
              Upcoming on OTT
            </h2>
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/15 border border-indigo-400/25 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-300">
              <CalendarClock className="w-3 h-3" aria-hidden="true" />
              Schedule
            </span>
          </div>
          <p className="text-[11px] sm:text-xs text-gray-500 mt-0.5 truncate">
            Movies &amp; series dropping soon across streaming platforms
          </p>
        </div>
        {filtered.length > 4 && (
          <button
            type="button"
            onClick={() => setViewAll((v) => !v)}
            aria-expanded={viewAll}
            className="shrink-0 flex items-center gap-0.5 text-[13px] sm:text-sm font-semibold text-gray-400 hover:text-white transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 rounded"
          >
            {viewAll ? "Show less" : "View all"}
            <ChevronRight
              className={`w-4 h-4 transition-transform ${viewAll ? "-rotate-90" : ""}`}
              aria-hidden="true"
            />
          </button>
        )}
      </div>

      {/* Unified Day Filter Pills (no Movie / Series split) */}
      {tabs.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide pb-3 pt-0.5">
          {tabs.map((tab) => {
            const active = selectedTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedTab(tab.id)}
                aria-pressed={active}
                className={`shrink-0 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all border cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                  active
                    ? "bg-white text-black border-white shadow-sm"
                    : "bg-white/[0.05] text-gray-300 border-white/10 hover:bg-white/10 hover:text-white"
                }`}
              >
                {tab.isToday && !active && (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                )}
                <span>{tab.label}</span>
                {tab.id !== "all" && (
                  <span
                    className={`text-[10px] font-bold ${
                      active ? "text-black/60" : "text-gray-500"
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Loading skeleton or Cards */}
      {loading ? (
        <div className="flex gap-3 sm:gap-4 overflow-hidden">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex-shrink-0 w-[268px] sm:w-[310px] lg:w-[336px]">
              <div className="aspect-video w-full rounded-2xl shimmer" />
              <div className="mt-2.5 h-3.5 w-2/3 rounded-full shimmer" />
              <div className="mt-1.5 h-3 w-1/2 rounded-full shimmer" />
            </div>
          ))}
        </div>
      ) : viewAll ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5">
          {filtered.map(renderCard)}
        </div>
      ) : (
        <ScrollRow gap="gap-3 sm:gap-4" label="Upcoming on OTT">
          {filtered.map((it) => (
            <div key={it.id} className="flex-shrink-0 w-[268px] sm:w-[310px] lg:w-[336px]">
              {renderCard(it)}
            </div>
          ))}
        </ScrollRow>
      )}
    </div>
  );
}
