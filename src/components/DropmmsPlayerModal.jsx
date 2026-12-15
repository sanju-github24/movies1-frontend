import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Film,
  RotateCw,
  Server,
} from "lucide-react";

/**
 * Full-screen sequential iframe player for DropMMS topics.
 * Plays extracted video embeds one after another with Next/Previous controls,
 * per-host filtering, clip picker strip, and clean iframe remounting per clip.
 */
export default function DropmmsPlayerModal({ topic, onClose }) {
  const embeds = useMemo(
    () => (Array.isArray(topic?.embeds) ? topic.embeds : []),
    [topic]
  );
  const hosts = useMemo(() => {
    const counts = new Map();
    for (const item of embeds) {
      const lbl = item.hostLabel || "Embed";
      counts.set(lbl, (counts.get(lbl) || 0) + 1);
    }
    return [...counts.entries()].map(([label, count]) => ({ label, count }));
  }, [embeds]);

  const [hostFilter, setHostFilter] = useState("all");
  const [activeIdx, setActiveIdx] = useState(0);
  const [reloadTick, setReloadTick] = useState(0);

  const playlist = useMemo(() => {
    if (hostFilter === "all") return embeds;
    return embeds.filter((e) => (e.hostLabel || "Embed") === hostFilter);
  }, [embeds, hostFilter]);

  const safeIdx = playlist.length ? Math.min(activeIdx, playlist.length - 1) : 0;
  const current = playlist[safeIdx] || null;
  const canPrev = safeIdx > 0;
  const canNext = safeIdx < playlist.length - 1;

  useEffect(() => {
    setHostFilter("all");
    setActiveIdx(0);
    setReloadTick(0);
  }, [topic?.url]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowRight" && safeIdx < playlist.length - 1) {
        e.preventDefault();
        setActiveIdx((i) => Math.min(playlist.length - 1, i + 1));
      } else if (e.key === "ArrowLeft" && safeIdx > 0) {
        e.preventDefault();
        setActiveIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, safeIdx, playlist.length]);

  if (!topic) return null;

  const goPrev = () => {
    if (canPrev) setActiveIdx((i) => Math.max(0, i - 1));
  };

  const goNext = () => {
    if (canNext) setActiveIdx((i) => Math.min(playlist.length - 1, i + 1));
  };

  const selectHost = (label) => {
    setHostFilter(label);
    setActiveIdx(0);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[2147483000] bg-black flex flex-col text-white"
      role="dialog"
      aria-modal="true"
      aria-label={topic.title || "DropMMS Player"}
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2 sm:gap-3 px-3 sm:px-4 py-2.5 bg-[#111216] border-b border-white/10 shrink-0">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back"
            className="min-h-10 min-w-10 flex items-center justify-center rounded-full hover:bg-white/10 text-white shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs sm:text-sm font-bold text-white">
              {topic.title}
            </p>
            {current && (
              <p className="text-[11px] text-gray-400 truncate">
                Video {safeIdx + 1} of {playlist.length} ·{" "}
                <span className="text-rose-300 font-semibold">{current.hostLabel}</span>
              </p>
            )}
          </div>
        </div>

        {/* Next / Prev / Reload / Open */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {playlist.length > 1 && (
            <>
              <button
                type="button"
                onClick={goPrev}
                disabled={!canPrev}
                aria-label="Previous video"
                className="inline-flex items-center gap-1 min-h-10 px-2.5 sm:px-3 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-35 disabled:pointer-events-none text-xs font-semibold text-white transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
                <span className="hidden sm:inline">Prev</span>
              </button>
              <button
                type="button"
                onClick={goNext}
                disabled={!canNext}
                aria-label="Next video"
                className="inline-flex items-center gap-1 min-h-10 px-3 sm:px-3.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:bg-white/10 disabled:opacity-35 disabled:pointer-events-none text-xs font-bold text-white transition-colors shadow"
              >
                <span>Next</span>
                <span className="text-[11px] opacity-85 hidden md:inline">
                  ({Math.min(safeIdx + 2, playlist.length)}/{playlist.length})
                </span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </>
          )}

          {current && (
            <>
              <button
                type="button"
                onClick={() => setReloadTick((n) => n + 1)}
                title="Reload current player"
                aria-label="Reload current player"
                className="min-h-10 min-w-10 flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/15 text-white"
              >
                <RotateCw className="w-4 h-4" />
              </button>
              <a
                href={current.originalUrl || current.embedUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="hidden sm:inline-flex items-center gap-1.5 min-h-10 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-white"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open Host
              </a>
            </>
          )}
        </div>
      </div>

      {/* Main Iframe Stage */}
      <div className="flex-1 min-h-0 relative bg-black">
        {current ? (
          <iframe
            key={`${safeIdx}-${reloadTick}-${current.embedUrl}`}
            src={current.embedUrl}
            title={`${topic.title} — ${current.hostLabel} #${safeIdx + 1}`}
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            allowFullScreen
            referrerPolicy="no-referrer"
            className="w-full h-full border-0 bg-black"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center gap-4 px-6 text-center">
            <Film className="w-10 h-10 text-gray-500" />
            <p className="text-sm text-gray-300 max-w-md">
              No embeddable video links were found in this post.
            </p>
            {topic.url && (
              <a
                href={topic.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white text-black text-xs font-bold hover:bg-gray-200"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open DropMMS Topic
              </a>
            )}
          </div>
        )}
      </div>

      {/* Bottom Sequential Playlist & Server Selector */}
      {embeds.length > 0 && (
        <div className="bg-[#11131a] border-t border-white/10 px-3 sm:px-4 py-2.5 shrink-0 space-y-2">
          {/* Server Filter Pills */}
          {hosts.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-gray-400 mr-1 shrink-0">
                <Server className="w-3 h-3" />
                Servers:
              </span>
              <button
                type="button"
                onClick={() => selectHost("all")}
                className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                  hostFilter === "all"
                    ? "bg-white text-black"
                    : "bg-white/[0.06] text-gray-300 ring-1 ring-white/10 hover:bg-white/10"
                }`}
              >
                All ({embeds.length})
              </button>
              {hosts.map((h) => (
                <button
                  key={h.label}
                  type="button"
                  onClick={() => selectHost(h.label)}
                  className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                    hostFilter === h.label
                      ? "bg-rose-600 text-white"
                      : "bg-white/[0.06] text-gray-300 ring-1 ring-white/10 hover:bg-white/10"
                  }`}
                >
                  {h.label} ({h.count})
                </button>
              ))}
            </div>
          )}

          {/* Ordered Clip Queue + Mobile Next/Prev Strip */}
          {playlist.length > 1 && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={goPrev}
                disabled={!canPrev}
                aria-label="Previous clip"
                className="shrink-0 min-h-9 min-w-9 flex items-center justify-center rounded-lg bg-white/[0.08] hover:bg-white/15 disabled:opacity-30 disabled:pointer-events-none"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <div className="flex-1 flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                {playlist.map((clip, i) => {
                  const active = i === safeIdx;
                  return (
                    <button
                      key={`${i}-${clip.embedUrl}`}
                      type="button"
                      onClick={() => setActiveIdx(i)}
                      className={`shrink-0 inline-flex items-center gap-1.5 min-h-9 px-3 rounded-lg text-xs font-semibold transition-colors ${
                        active
                          ? "bg-rose-600 text-white ring-1 ring-rose-400 shadow"
                          : "bg-white/[0.06] text-gray-300 ring-1 ring-white/10 hover:bg-white/10 hover:text-white"
                      }`}
                    >
                      <span className="font-bold">#{i + 1}</span>
                      <span className="text-[11px] opacity-85">{clip.hostLabel}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={goNext}
                disabled={!canNext}
                aria-label="Next clip"
                className="shrink-0 inline-flex items-center gap-1 min-h-9 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:bg-white/[0.08] disabled:opacity-30 disabled:pointer-events-none text-xs font-bold"
              >
                <span>Next</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>,
    document.body
  );
}
