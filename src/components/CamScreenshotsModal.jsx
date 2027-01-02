import React, { useEffect, useRef, useState } from "react";
import {
  Camera, ChevronLeft, ChevronRight, Grid3X3, Maximize2, X, ZoomIn, ZoomOut, ImageOff,
} from "lucide-react";
import { useMobileBackHandler } from "../utils/mobileBackStack";

function ShotImage({ shot, alt, className = "", eager = false, onClick }) {
  const [src, setSrc] = useState(shot?.url || "");
  const [usedProxy, setUsedProxy] = useState(false);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setSrc(shot?.url || "");
    setUsedProxy(false);
    setBroken(false);
  }, [shot?.url]);

  const handleError = () => {
    if (!usedProxy && shot?.proxyUrl && shot.proxyUrl !== src) {
      setUsedProxy(true);
      setSrc(shot.proxyUrl);
      return;
    }
    setBroken(true);
  };

  if (broken || !src) {
    return (
      <div className={`flex flex-col items-center justify-center gap-2 bg-white/[0.03] text-gray-500 ${className}`}>
        <ImageOff className="w-6 h-6 opacity-60" />
        <span className="text-[11px] font-medium">Preview unavailable</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      onClick={onClick}
      onError={handleError}
      className={className}
    />
  );
}

/**
 * Bundled CAM / PreDVD sample screenshots viewer.
 * Shows all scraped preview frames from every matched source in one lightbox/grid modal.
 */
export default function CamScreenshotsModal({
  open,
  onClose,
  title = "",
  bundle = { screenshots: [], count: 0, sources: [], prints: [] },
}) {
  const shots = bundle?.screenshots || [];
  const [index, setIndex] = useState(0);
  const [view, setView] = useState("lightbox"); // "lightbox" | "grid"
  const [zoomed, setZoomed] = useState(false);
  const touchStartX = useRef(null);

  useMobileBackHandler(Boolean(open), () => onClose?.());

  useEffect(() => {
    if (!open) return;
    setIndex(0);
    setView("lightbox");
    setZoomed(false);
  }, [open]);

  useEffect(() => {
    if (index >= shots.length && shots.length > 0) {
      setIndex(0);
    }
  }, [index, shots.length]);

  useEffect(() => {
    if (!open) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
      else if (e.key === "ArrowRight" && view === "lightbox" && shots.length > 1) {
        setZoomed(false);
        setIndex((i) => (i + 1) % shots.length);
      } else if (e.key === "ArrowLeft" && view === "lightbox" && shots.length > 1) {
        setZoomed(false);
        setIndex((i) => (i - 1 + shots.length) % shots.length);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose, view, shots.length]);

  if (!open || !shots.length) return null;

  const current = shots[index] || shots[0];
  const prev = () => {
    setZoomed(false);
    setIndex((i) => (i - 1 + shots.length) % shots.length);
  };
  const next = () => {
    setZoomed(false);
    setIndex((i) => (i + 1) % shots.length);
  };

  return (
    <div
      className="fixed inset-0 z-[720] flex items-center justify-center p-0 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Sample screenshots"
    >
      <div className="absolute inset-0 bg-black/90 backdrop-blur-sm" onClick={onClose} />

      <div className="relative z-10 w-full h-full sm:h-auto sm:max-h-[90vh] sm:max-w-5xl flex flex-col sm:rounded-2xl border border-white/10 bg-[#0b0b10] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-white/[0.08] bg-[#0e0e15]">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-400/25 text-amber-300 flex items-center justify-center shrink-0">
              <Camera className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-bold text-white truncate">
                  {title ? `${title} · Sample Screenshots` : "Sample Screenshots"}
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-white/10 text-[11px] font-bold text-white/85">
                  {view === "lightbox" ? `${index + 1} / ${shots.length}` : `${shots.length} Photos`}
                </span>
              </div>
              <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                {(bundle.prints || []).map((p) => (
                  <span key={p} className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[10px] font-bold uppercase tracking-wider">
                    {p}
                  </span>
                ))}
                {(bundle.sources || []).map((s) => (
                  <span key={s} className="px-1.5 py-0.5 rounded bg-white/[0.07] text-gray-300 text-[10px] font-semibold">
                    {s}
                  </span>
                ))}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {view === "lightbox" && (
              <button
                type="button"
                onClick={() => setZoomed((z) => !z)}
                title={zoomed ? "Reset zoom" : "Zoom in"}
                aria-label={zoomed ? "Reset zoom" : "Zoom in"}
                className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-white/10 bg-white/[0.05] hover:bg-white/10 text-gray-200 flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors"
              >
                {zoomed ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}
                <span className="hidden sm:inline">{zoomed ? "Fit" : "Zoom"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => { setZoomed(false); setView((v) => (v === "lightbox" ? "grid" : "lightbox")); }}
              title={view === "lightbox" ? "View all thumbnails" : "Open slideshow"}
              className="min-h-[44px] px-3.5 rounded-xl border border-white/10 bg-white/[0.05] hover:bg-white/10 text-gray-200 flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors"
            >
              {view === "lightbox" ? <Grid3X3 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              <span>{view === "lightbox" ? "All" : "Viewer"}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close screenshots"
              className="min-h-[44px] min-w-[44px] rounded-xl border border-white/10 bg-white/[0.05] hover:bg-white/15 text-gray-300 hover:text-white flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        {view === "grid" ? (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6">
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {shots.map((shot, idx) => (
                <button
                  key={shot.url}
                  type="button"
                  onClick={() => { setIndex(idx); setView("lightbox"); setZoomed(false); }}
                  className={`group relative aspect-video rounded-xl overflow-hidden border text-left transition-all ${
                    idx === index
                      ? "border-amber-400 ring-2 ring-amber-400/30"
                      : "border-white/10 hover:border-white/30"
                  }`}
                >
                  <ShotImage
                    shot={shot}
                    alt={`${title || "Movie"} sample ${idx + 1}`}
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  <div className="absolute inset-x-0 bottom-0 px-2 py-1.5 bg-gradient-to-t from-black/90 via-black/50 to-transparent flex items-center justify-between gap-1 text-[10px]">
                    <span className="font-bold text-amber-300 truncate">{shot.print}</span>
                    {shot.source && <span className="text-white/75 truncate">{shot.source}</span>}
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            <div
              className="relative flex-1 min-h-[260px] sm:min-h-[420px] bg-black flex items-center justify-center overflow-auto select-none"
              onTouchStart={(e) => { touchStartX.current = e.touches?.[0]?.clientX ?? null; }}
              onTouchEnd={(e) => {
                if (touchStartX.current == null || shots.length < 2) return;
                const dx = (e.changedTouches?.[0]?.clientX ?? 0) - touchStartX.current;
                touchStartX.current = null;
                if (Math.abs(dx) > 45) (dx < 0 ? next : prev)();
              }}
            >
              <ShotImage
                shot={current}
                eager
                alt={`${title || "Movie"} sample screenshot ${index + 1}`}
                onClick={() => setZoomed((z) => !z)}
                className={`transition-transform duration-200 cursor-zoom-in ${
                  zoomed
                    ? "max-w-none max-h-none scale-[1.55] cursor-zoom-out"
                    : "max-w-full max-h-[65dvh] sm:max-h-[62vh] object-contain"
                }`}
              />

              {shots.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={prev}
                    aria-label="Previous screenshot"
                    className="absolute left-2 sm:left-4 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] rounded-full bg-black/70 hover:bg-black border border-white/20 text-white flex items-center justify-center transition-colors shadow-lg"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={next}
                    aria-label="Next screenshot"
                    className="absolute right-2 sm:right-4 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] rounded-full bg-black/70 hover:bg-black border border-white/20 text-white flex items-center justify-center transition-colors shadow-lg"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </>
              )}

              <div className="pointer-events-none absolute left-3 bottom-3 px-2.5 py-1 rounded-lg bg-black/75 border border-white/10 text-[11px] font-semibold text-white/90 flex items-center gap-2">
                <span className="text-amber-300 font-bold">{current.print}</span>
                {current.source && <span className="text-white/70">· {current.source}</span>}
              </div>
            </div>

            {shots.length > 1 && (
              <div className="border-t border-white/[0.08] bg-[#0e0e15] px-4 py-3 flex items-center gap-2.5 overflow-x-auto scrollbar-hide">
                {shots.map((shot, idx) => (
                  <button
                    key={shot.url}
                    type="button"
                    onClick={() => { setIndex(idx); setZoomed(false); }}
                    aria-label={`Screenshot ${idx + 1}`}
                    className={`relative shrink-0 w-24 h-14 rounded-lg overflow-hidden border transition-all ${
                      idx === index
                        ? "border-amber-400 ring-2 ring-amber-400/35 opacity-100"
                        : "border-white/10 opacity-60 hover:opacity-95"
                    }`}
                  >
                    <ShotImage
                      shot={shot}
                      alt=""
                      className="w-full h-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
