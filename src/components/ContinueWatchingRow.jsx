import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, MoreVertical, Play, Trash2 } from "lucide-react";
import { toast } from "react-toastify";
import ScrollRow from "./ScrollRow";
import { useContinueWatching } from "../hooks/useContinueWatching";
import { progressPercent, timeLeft } from "../utils/continueWatching";
import { bcp47FromCode, englishLangName, hasVisibleAudioLabel } from "../utils/audioLabels";

function formatLeftShort(seconds) {
  const mins = Math.max(1, Math.round((Number(seconds) || 0) / 60));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0) return m > 0 ? `${h}h ${m}m left` : `${h}h left`;
  return `${mins}m left`;
}

function formatLeftWords(seconds) {
  const mins = Math.max(1, Math.round((Number(seconds) || 0) / 60));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const hPart = h === 1 ? "1 hour" : h > 1 ? `${h} hours` : "";
  const mPart = m === 1 ? "1 minute" : m > 1 ? `${m} minutes` : "";
  if (hPart && mPart) return `${hPart} ${mPart} left`;
  if (hPart) return `${hPart} left`;
  return `${mPart} left`;
}

function buildAriaLabel(item) {
  const title = item.title || "title";
  const isTv = item.type === "tv" && item.episode;
  const audioPart = hasVisibleAudioLabel(item)
    ? `, ${englishLangName(item.audioLang, item.audioLabel)} audio`
    : "";
  if (item.nextUp) {
    return isTv
      ? `Play next episode of ${title}, season ${item.season || 1} episode ${item.episode}${audioPart}`
      : `Play ${title}, next up${audioPart}`;
  }
  const left = formatLeftWords(timeLeft(item));
  return isTv
    ? `Resume ${title}, season ${item.season || 1} episode ${item.episode}${audioPart}, ${left}`
    : `Resume ${title}${audioPart}, ${left}`;
}

export default function ContinueWatchingRow({ movies = [] }) {
  const navigate = useNavigate();
  const { items, remove, markWatched } = useContinueWatching();
  const [openMenuId, setOpenMenuId] = useState(null);
  const [brokenImages, setBrokenImages] = useState(() => new Set());
  const menuWrapRef = useRef(null);

  useEffect(() => {
    if (!openMenuId) return undefined;
    const onPointerDown = (e) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(e.target)) {
        setOpenMenuId(null);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpenMenuId(null);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenuId]);

  if (!items.length) return null;

  const handleOpenItem = (item) => {
    setOpenMenuId(null);
    try {
      if (item.source === "mxplayer" && item.mxWebUrl) {
        navigate("/mx-watch", {
          state: {
            webUrl: item.mxWebUrl,
            mxId: item.mxId,
            mxType: item.mxType || (item.type === "tv" ? "show" : "movie"),
            image: item.poster || item.backdrop || "",
            season: item.season,
            episode: item.episode,
            resumeTime: item.nextUp ? 0 : item.time,
            resumeAudioLang: item.audioLang || "",
          },
        });
        return;
      }

      if (item.source === "hlswatch" && item.path && (!item.slug || item.slug.startsWith("hls-"))) {
        navigate("/hls-watch", {
          state: {
            path: item.path,
            title: item.title,
            poster: item.poster,
            backdrop: item.backdrop,
            tmdbId: item.tmdb_id,
            slug: item.slug,
            resumeTime: item.nextUp ? 0 : item.time,
            resumeAudioLang: item.audioLang || "",
          },
        });
        return;
      }

      const matched = movies.find(
        (m) =>
          (item.slug && m.slug === item.slug) ||
          (item.tmdb_id && String(m.tmdb_id) === String(item.tmdb_id))
      );
      const targetSlug = matched?.slug || item.slug;

      if (!targetSlug) {
        toast.error("This title is no longer available.");
        return;
      }

      const isTv = item.type === "tv" && item.episode;
      navigate(`/watch/${targetSlug}`, {
        state: {
          movie: {
            ...(matched || {}),
            slug: targetSlug,
            title: item.title || matched?.title,
            poster: item.poster || matched?.poster,
            background: item.backdrop || matched?.cover_poster,
            cover_poster: item.backdrop || matched?.cover_poster,
            content_type: item.type || matched?.content_type || "movie",
            tmdb_id: item.tmdb_id || matched?.tmdb_id,
            imdb_id: item.imdb_id || matched?.imdb_id,
            source: item.source || matched?.source || "tmdb",
          },
          autoPlay: true,
          autoPlayEpisode: isTv ? { season: item.season || 1, episode: item.episode } : undefined,
          preferEpisode: Boolean(isTv),
          resume: item,
          resumeAudioLang: item.audioLang || "",
          fromContinue: true,
        },
      });
    } catch {
      toast.error("Unable to open this title.");
    }
  };

  return (
    <div className="mb-7 sm:mb-9">
      <div className="flex items-center justify-between mb-2.5 sm:mb-3 px-0.5">
        <h2 className="text-[17px] sm:text-xl font-bold text-white tracking-[-0.01em]">
          Continue Watching
        </h2>
      </div>

      <ScrollRow gap="gap-3 sm:gap-4" label="Continue Watching">
        {items.map((item) => {
          const itemKey = item.id || item.slug;
          const pct = progressPercent(item);
          const isTv = item.type === "tv" && item.episode;
          const subLine = item.nextUp
            ? (isTv ? `Next up · S${item.season || 1} E${item.episode}` : "Next up")
            : (isTv
                ? `S${item.season || 1} E${item.episode} · ${formatLeftShort(timeLeft(item))}`
                : formatLeftShort(timeLeft(item)));

          const imgSrc = item.still || item.backdrop || item.poster || "/default-cover.jpg";
          const imgBroken = brokenImages.has(itemKey);
          const menuOpen = openMenuId === itemKey;

          return (
            <div key={itemKey} className="relative flex-shrink-0 w-[220px] sm:w-[280px] snap-start group/cw">
              <button
                type="button"
                onClick={() => handleOpenItem(item)}
                aria-label={buildAriaLabel(item)}
                className="block w-full text-left rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2 focus-visible:ring-offset-gray-950"
              >
                <span className="relative block aspect-video w-full rounded-xl overflow-hidden bg-white/[0.06] ring-1 ring-white/10 group-hover/cw:ring-white/30 transition-all">
                  {!imgBroken ? (
                    <img
                      src={imgSrc}
                      alt=""
                      loading="lazy"
                      className="w-full h-full object-cover transition-transform duration-500 group-hover/cw:scale-105 motion-reduce:transform-none"
                      onError={(e) => {
                        const cur = e.currentTarget.getAttribute("src") || "";
                        const fallbacks = [item.backdrop, item.poster, "/default-cover.jpg"].filter(Boolean);
                        const idx = fallbacks.indexOf(cur);
                        const nextSrc = fallbacks.find((f, i) => f !== cur && i > idx);
                        if (nextSrc) {
                          e.currentTarget.src = nextSrc;
                        } else {
                          setBrokenImages((prev) => new Set(prev).add(itemKey));
                        }
                      }}
                    />
                  ) : (
                    <span className="absolute inset-0 flex items-center justify-center px-3 text-center text-xs font-semibold text-white/40 bg-gradient-to-br from-gray-900 to-black">
                      {item.title}
                    </span>
                  )}

                  <span className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent pointer-events-none" />

                  {item.nextUp && (
                    <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-blue-600/95 text-white text-[10px] font-bold uppercase tracking-wider shadow">
                      Next up
                    </span>
                  )}

                  <span
                    aria-hidden="true"
                    className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-0 group-hover/cw:opacity-100 group-focus-within/cw:opacity-100 [@media(pointer:coarse)]:opacity-100 transition-opacity duration-200"
                  >
                    <span className="w-11 h-11 rounded-full bg-black/65 backdrop-blur-sm border border-white/25 flex items-center justify-center shadow-lg">
                      <Play className="w-5 h-5 text-white translate-x-0.5" fill="white" />
                    </span>
                  </span>

                  {hasVisibleAudioLabel(item) && (
                    <span className="absolute inset-x-0 bottom-1 pt-5 pb-1.5 px-2.5 bg-gradient-to-t from-black/60 to-transparent pointer-events-none flex items-center">
                      <span
                        lang={bcp47FromCode(item.audioLang)}
                        className="max-w-[60%] truncate text-xs sm:text-sm font-semibold text-white [text-shadow:0_1px_3px_rgba(0,0,0,0.85)]"
                      >
                        {item.audioLabel}
                      </span>
                    </span>
                  )}

                  <span className="absolute inset-x-0 bottom-0 h-1 bg-white/25">
                    <span
                      className="block h-full bg-gradient-to-r from-[#1f80e0] to-[#2ba4ff]"
                      style={{ width: `${pct}%` }}
                    />
                  </span>
                </span>

                <span className="block mt-2 text-sm font-semibold text-white truncate px-0.5">
                  {item.title}
                </span>
                <span className="block text-xs text-gray-400 truncate px-0.5 mt-0.5">
                  {subLine}
                </span>
              </button>

              <div
                ref={menuOpen ? menuWrapRef : null}
                className="absolute top-0.5 right-0.5 z-20"
              >
                <button
                  type="button"
                  aria-label={`Options for ${item.title}`}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpenMenuId((cur) => (cur === itemKey ? null : itemKey));
                  }}
                  className="min-h-11 min-w-11 flex items-center justify-center rounded-full text-white/85 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
                >
                  <span className="w-8 h-8 rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-sm border border-white/15 flex items-center justify-center shadow">
                    <MoreVertical className="w-4 h-4" aria-hidden="true" />
                  </span>
                </button>

                {menuOpen && (
                  <div
                    role="menu"
                    aria-label={`${item.title} options`}
                    className="absolute right-1 top-11 w-56 rounded-xl bg-neutral-900/95 backdrop-blur-xl border border-white/15 shadow-2xl py-1 z-30 text-left"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOpenMenuId(null);
                        remove(item.slug || item.id);
                      }}
                      className="w-full min-h-11 px-3.5 py-2 flex items-center gap-2.5 text-xs font-semibold text-white/90 hover:text-white hover:bg-white/10 focus:outline-none focus-visible:bg-white/10"
                    >
                      <Trash2 className="w-4 h-4 text-gray-400 shrink-0" aria-hidden="true" />
                      Remove from Continue Watching
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setOpenMenuId(null);
                        markWatched(item.slug || item.id);
                      }}
                      className="w-full min-h-11 px-3.5 py-2 flex items-center gap-2.5 text-xs font-semibold text-white/90 hover:text-white hover:bg-white/10 focus:outline-none focus-visible:bg-white/10"
                    >
                      <Check className="w-4 h-4 text-blue-400 shrink-0" aria-hidden="true" />
                      Mark as watched
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </ScrollRow>
    </div>
  );
}
