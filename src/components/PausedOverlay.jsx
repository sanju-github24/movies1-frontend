import React, { useState, useEffect, useRef } from "react";
import { ShieldCheck, PlayCircle, Star } from "lucide-react";

const fmt = (t) => {
  const s = Math.max(0, Math.floor(t || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
};

const PausedOverlay = ({
  isVisible,
  title,
  genres = [],
  quality = "Full HD",
  logoUrl,
  imdbRating,
  year,
  currentTime = 0,
  duration = 0,
  onShowChange,
}) => {
  const [shouldRender, setShouldRender] = useState(false);
  const timerRef = useRef(null);

  const clearTimers = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    const handleAction = () => {
      setShouldRender(false);
      clearTimers();

      if (isVisible) {
        timerRef.current = setTimeout(() => {
          setShouldRender(true);
        }, 3000);
      }
    };

    if (isVisible) {
      timerRef.current = setTimeout(() => {
        setShouldRender(true);
      }, 3000);

      window.addEventListener("mousemove", handleAction);
      window.addEventListener("touchstart", handleAction, { passive: true });
    } else {
      setShouldRender(false);
      clearTimers();
    }

    return () => {
      clearTimers();
      window.removeEventListener("mousemove", handleAction);
      window.removeEventListener("touchstart", handleAction);
    };
  }, [isVisible]);

  const shown = shouldRender && isVisible;
  useEffect(() => { onShowChange?.(shown); }, [shown]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onShowChange?.(false), []);        // eslint-disable-line react-hooks/exhaustive-deps

  if (!shown) return null;

  const genreList = Array.isArray(genres)
    ? genres
    : (typeof genres === "string" ? genres.split(",") : []);

  const cleanQuality = quality && quality !== "Full HD" ? quality : (quality || null);

  return (
    <div className="absolute inset-0 z-[60] flex flex-col justify-center px-4 sm:px-8 md:px-14 lg:px-20 touch-land:px-6 pb-8 sm:pb-12 touch-land:pb-7 animate-in fade-in duration-700 pointer-events-none overflow-hidden">
      {/* Soft cinematic scrim */}
      <div className="absolute inset-0 bg-gradient-to-r from-black/80 sm:from-black/85 via-black/40 sm:via-black/45 to-transparent" />
      <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />

      <div className="relative z-10 max-w-[78%] sm:max-w-xl touch-land:max-w-[62%]">
        <p className="text-[8px] sm:text-xs md:text-sm touch-land:text-[9px] font-medium tracking-[0.18em] sm:tracking-[0.24em] uppercase text-white/50 mb-1 sm:mb-3 touch-land:mb-1">
          You&apos;re watching
        </p>

        {logoUrl ? (
          <img
            src={logoUrl}
            alt={title}
            className="max-w-[42vw] sm:max-w-[52vw] md:max-w-sm touch-land:max-w-[34vw] max-h-9 sm:max-h-16 md:max-h-24 touch-land:max-h-10 object-contain object-left drop-shadow-2xl mb-1.5 sm:mb-4 touch-land:mb-1.5"
            onError={(e) => { e.currentTarget.style.display = "none"; }}
          />
        ) : (
          <h1 className="text-white text-base sm:text-2xl md:text-4xl lg:text-5xl touch-land:text-xl font-bold leading-tight tracking-tight drop-shadow-2xl mb-1.5 sm:mb-3.5 touch-land:mb-1.5 line-clamp-2">
            {title}
          </h1>
        )}

        <div className="flex flex-wrap items-center gap-x-2 sm:gap-x-3.5 gap-y-1 text-[10px] sm:text-xs md:text-sm touch-land:text-[11px]">
          {cleanQuality && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 sm:px-2 sm:py-0.5 rounded bg-white/10 border border-white/15 text-white text-[9px] sm:text-[11px] touch-land:text-[9px] font-semibold uppercase tracking-wide">
              <ShieldCheck size={10} className="sm:w-3 sm:h-3" /> {cleanQuality}
            </span>
          )}
          {imdbRating && imdbRating !== "0.0" && (
            <span className="inline-flex items-center gap-1 text-white font-semibold">
              <Star size={11} fill="#EAB308" className="text-yellow-500 sm:w-3.5 sm:h-3.5" /> {imdbRating}
            </span>
          )}
          {year && <span className="text-white/60 font-medium">{year}</span>}
          {genreList.length > 0 && (
            <span className="text-white/60 font-medium line-clamp-1">
              {genreList.slice(0, 3).map((g) => g.trim()).join(" · ")}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 mt-2 sm:mt-5 touch-land:mt-2 text-white/45 text-[10px] sm:text-xs md:text-sm touch-land:text-[10px]">
          <PlayCircle size={13} className="sm:w-4 sm:h-4 shrink-0" />
          <span className="hidden sm:inline touch-land:hidden">Tap or press space to resume</span>
          <span className="sm:hidden touch-land:inline">Tap to resume</span>
        </div>
      </div>

      {duration > 0 && (
        <div className="absolute inset-x-0 bottom-0 z-20 px-4 sm:px-8 md:px-14 lg:px-20 touch-land:px-6 pb-3 sm:pb-6 touch-land:pb-3">
          <div className="flex items-center gap-2.5 sm:gap-4 text-[10px] sm:text-xs md:text-sm touch-land:text-[10px] font-medium tabular-nums text-white/85">
            <span>{fmt(currentTime)}</span>
            <span className="relative flex-1 h-[2.5px] sm:h-[3px] rounded-full bg-white/30 overflow-hidden">
              <span
                className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-[#1f80e0] to-[#2ba4ff]"
                style={{ width: `${Math.min(100, (currentTime / duration) * 100)}%` }}
              />
            </span>
            <span className="text-white/60">-{fmt(Math.max(0, duration - currentTime))}</span>
          </div>
        </div>
      )}
    </div>
  );
};

export default PausedOverlay;
