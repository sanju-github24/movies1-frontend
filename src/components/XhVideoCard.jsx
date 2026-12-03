import React, { useState } from "react";
import { Eye, Film, Play, Sparkles, User } from "lucide-react";
import { POSTER_SHELL } from "../utils/posterGrid";

export function formatXhDuration(sec) {
  const s = Number(sec);
  if (!Number.isFinite(s) || s <= 0) return "";
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = Math.floor(s % 60);
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  }
  return `${mins}:${String(rem).padStart(2, "0")}`;
}

export function formatXhCount(val) {
  if (val == null || val === "") return "";
  if (typeof val === "string" && /[kmb]/i.test(val)) return val;
  const n = Number(String(val).replace(/,/g, ""));
  if (!Number.isFinite(n) || n <= 0) return "";
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1).replace(/\.0$/, "")}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  return String(Math.round(n));
}

export default function XhVideoCard({ item, onPlay, onOpenProfile, portrait = false }) {
  const [hovered, setHovered] = useState(false);
  const durationLabel = formatXhDuration(item.duration);
  const viewsLabel = formatXhCount(item.views);
  const isPortrait = portrait || item.is_short;

  return (
    <div
      className="group flex flex-col text-left"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <button
        type="button"
        onClick={() => onPlay(item)}
        className="text-left focus:outline-none w-full"
      >
        <div className={`${POSTER_SHELL} ${isPortrait ? "aspect-[9/14]" : "aspect-video"} relative`}>
          {item.thumbnail ? (
            <img
              src={item.thumbnail}
              alt={item.title}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
              onError={(e) => {
                e.currentTarget.style.display = "none";
              }}
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-gray-600">
              <Film className="w-7 h-7" />
            </div>
          )}

          {hovered && item.preview_video && (
            <video
              src={item.preview_video}
              autoPlay
              muted
              loop
              playsInline
              preload="none"
              className="absolute inset-0 w-full h-full object-cover z-[1]"
            />
          )}

          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent opacity-80 group-hover:opacity-100 transition-opacity z-[2]" />

          {/* Top-left quality/type badges */}
          <div className="absolute top-2 left-2 flex items-center gap-1 z-[3]">
            {item.is_short ? (
              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-rose-500/90 text-white backdrop-blur-sm">
                Short
              </span>
            ) : item.is_vr ? (
              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-violet-500/90 text-white backdrop-blur-sm">
                VR
              </span>
            ) : item.is_uhd ? (
              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-amber-500/90 text-black backdrop-blur-sm">
                4K
              </span>
            ) : item.is_hd ? (
              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-black/65 text-white/90 ring-1 ring-white/15 backdrop-blur-sm">
                HD
              </span>
            ) : null}
          </div>

          {/* Bottom stats */}
          <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-2 z-[3] text-[11px] font-semibold text-white/90">
            {viewsLabel ? (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-black/60 backdrop-blur-sm">
                <Eye className="w-3 h-3 text-white/70" />
                {viewsLabel}
              </span>
            ) : (
              <span />
            )}
            {durationLabel && (
              <span className="px-1.5 py-0.5 rounded bg-black/75 backdrop-blur-sm font-mono">
                {durationLabel}
              </span>
            )}
          </div>

          <span className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity z-[3] pointer-events-none">
            <span className="w-11 h-11 rounded-full bg-white/90 text-black flex items-center justify-center shadow-xl">
              <Play className="w-5 h-5 fill-current ml-0.5" />
            </span>
          </span>
        </div>

        <p className="mt-2 text-xs sm:text-sm font-semibold text-white/95 line-clamp-2 leading-snug group-hover:text-white">
          {item.title}
        </p>
      </button>

      {item.uploader?.name && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (onOpenProfile) onOpenProfile(item.uploader);
          }}
          className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-medium text-gray-400 hover:text-rose-300 transition-colors w-fit max-w-full"
          title={`View profile: ${item.uploader.name}`}
        >
          {item.uploader.avatar ? (
            <img
              src={item.uploader.avatar}
              alt=""
              referrerPolicy="no-referrer"
              className="w-4 h-4 rounded-full object-cover ring-1 ring-white/15 shrink-0"
              onError={(e) => {
                e.currentTarget.style.display = "none";
              }}
            />
          ) : (
            <User className="w-3.5 h-3.5 shrink-0 opacity-75" />
          )}
          <span className="truncate">{item.uploader.name}</span>
          {item.uploader.type === "pornstar" && <Sparkles className="w-3 h-3 text-amber-400 shrink-0" />}
        </button>
      )}
    </div>
  );
}
