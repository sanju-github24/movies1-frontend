import React, { memo, useEffect, useMemo, useRef, useState } from "react";
import { findThumbCue, spriteBgStyle } from "../utils/thumbSprites";

const formatProgressTime = (seconds) => {
  if (isNaN(seconds) || seconds === Infinity) return "00:00";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  return `${m}:${s.toString().padStart(2, "0")}`;
};

/* Extracted into a memoized component so hover-scrub moves don't re-render the
   entire player, and unrelated HUD/state updates don't re-render the timeline. */
const PlayerProgressBar = memo(function PlayerProgressBar({
  src,
  currentTime,
  duration,
  bufferedEnd,
  segmentMarkers,
  thumbCues = [],
  backdrop,
  poster,
  previewRef,
  previewHasFrame,
  onPreviewReady,
  ensurePreview,
  previewSeekTimer,
  alongPlayer,
  onBumpControls,
  onSeekTo,
}) {
  const progressBarRef = useRef(null);
  const scrubbingRef = useRef(false);
  const loadedSpritesRef = useRef(new Set());
  const [hoverTime, setHoverTime] = useState(null);
  const [hoverPct, setHoverPct] = useState(0);
  const [spriteDims, setSpriteDims] = useState({});

  useEffect(() => {
    setHoverTime(null);
  }, [src]);

  const hoverCue = useMemo(() => {
    if (hoverTime == null || !thumbCues.length) return null;
    return findThumbCue(thumbCues, hoverTime);
  }, [hoverTime, thumbCues]);

  useEffect(() => {
    if (!hoverCue?.url) return;
    const urls = [hoverCue.url];
    const idx = thumbCues.indexOf(hoverCue);
    if (idx >= 0) {
      for (let k = idx + 1; k < Math.min(thumbCues.length, idx + 8); k++) {
        const u = thumbCues[k]?.url;
        if (u && !urls.includes(u)) { urls.push(u); break; }
      }
    }
    for (const u of urls) {
      if (loadedSpritesRef.current.has(u)) continue;
      loadedSpritesRef.current.add(u);
      const img = new Image();
      img.decoding = "async";
      img.onload = () => {
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          setSpriteDims((prev) => (prev[u]?.w === img.naturalWidth && prev[u]?.h === img.naturalHeight
            ? prev
            : { ...prev, [u]: { w: img.naturalWidth, h: img.naturalHeight } }));
        }
      };
      img.onerror = () => { loadedSpritesRef.current.delete(u); };
      img.src = u;
    }
  }, [hoverCue, thumbCues]);

  const hoverSpriteStyle = useMemo(() => {
    if (!hoverCue) return null;
    return spriteBgStyle(hoverCue, spriteDims[hoverCue.url]);
  }, [hoverCue, spriteDims]);

  const hoverSegment = useMemo(() => {
    if (hoverTime == null || !segmentMarkers.length || !(duration > 0)) return null;
    const pad = Math.max(1, duration * 0.005);
    return segmentMarkers.find((m) => hoverTime >= m.start - pad && hoverTime <= m.end + pad) || null;
  }, [hoverTime, segmentMarkers, duration]);

  const pctFromEvent = (pt) => {
    const rect = progressBarRef.current?.getBoundingClientRect();
    if (!rect) return 0;
    const { pos, len } = alongPlayer(pt, rect);
    return len ? Math.min(1, Math.max(0, pos / len)) : 0;
  };

  const showScrubAt = (pt) => {
    if (!duration) return;
    const pct = pctFromEvent(pt);
    const t = pct * duration;
    setHoverPct(pct * 100);
    setHoverTime(t);
    if (thumbCues.length) return;
    ensurePreview();
    if (previewSeekTimer.current) clearTimeout(previewSeekTimer.current);
    previewSeekTimer.current = setTimeout(() => {
      const pv = previewRef.current;
      if (pv) { try { pv.currentTime = Math.max(0, Math.min(t, (pv.duration || duration) - 0.2)); } catch { /* ignore */ } }
    }, 140);
  };

  const pct = duration ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const bufPct = duration ? Math.min(100, Math.max(0, (bufferedEnd / duration) * 100)) : 0;

  return (
    <div className="relative mb-2 sm:mb-4 touch-land:mb-1">
      {/* Scrub thumbnail preview (like Netflix/Hotstar) */}
      <div
        className="absolute bottom-7 -translate-x-1/2 pointer-events-none z-10 transition-opacity duration-100"
        style={{ left: `clamp(4.5rem, ${hoverPct}%, calc(100% - 4.5rem))`, opacity: hoverTime != null ? 1 : 0 }}
      >
        <div
          className={`relative w-32 sm:w-44 ${hoverCue?.w && hoverCue?.h ? "" : "aspect-video"} rounded-lg overflow-hidden border border-white/25 bg-black shadow-2xl`}
          style={hoverCue?.w && hoverCue?.h ? { aspectRatio: `${hoverCue.w} / ${hoverCue.h}` } : undefined}
        >
          {(backdrop || poster) && <img src={backdrop || poster} alt="" className="absolute inset-0 w-full h-full object-cover" onError={(e) => { e.currentTarget.style.display = "none"; }} />}
          {hoverSpriteStyle ? (
            <div className="absolute inset-0 w-full h-full" style={hoverSpriteStyle} />
          ) : (
            <video ref={previewRef} muted playsInline className="absolute inset-0 w-full h-full object-cover transition-opacity duration-150" style={{ opacity: previewHasFrame ? 1 : 0 }}
              onSeeked={onPreviewReady} onLoadedData={onPreviewReady} />
          )}
        </div>
        <div className="text-center text-[11px] font-black text-white mt-1 drop-shadow whitespace-nowrap">
          {formatProgressTime(hoverTime || 0)}
          {hoverSegment && <span className="ml-1.5 text-amber-300 font-bold">· {hoverSegment.label}</span>}
        </div>
      </div>
      <div className="flex justify-between text-[10px] font-semibold mb-1.5 px-1 text-white/70">
        <span>{formatProgressTime(currentTime)}</span>
        <span>{formatProgressTime(duration)}</span>
      </div>
      <div ref={progressBarRef} className="relative py-3.5 sm:py-2.5 touch-land:py-3 cursor-pointer group/progress"
        style={{ touchAction: "none" }}
        onPointerDown={(e) => {
          if (e.pointerType === "mouse" && e.button !== 0) return;
          scrubbingRef.current = true;
          try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
          onBumpControls(true);
          showScrubAt(e);
        }}
        onPointerMove={(e) => {
          if (scrubbingRef.current) onBumpControls(true);
          if (scrubbingRef.current || e.pointerType === "mouse") showScrubAt(e);
        }}
        onPointerUp={(e) => {
          if (!scrubbingRef.current) return;
          scrubbingRef.current = false;
          if (duration) onSeekTo(pctFromEvent(e) * duration);
          if (e.pointerType !== "mouse") setHoverTime(null);
        }}
        onPointerCancel={() => { scrubbingRef.current = false; setHoverTime(null); }}
        onMouseLeave={() => { if (!scrubbingRef.current) setHoverTime(null); }}>
        <div className="relative h-[4px] group-hover/progress:h-[6px] w-full bg-white/25 rounded-full transition-all">
          <div className="absolute inset-y-0 left-0 rounded-full bg-white/45 transition-[width] duration-200" style={{ width: `${bufPct}%` }} />
          {segmentMarkers.map((seg) => (
            <div
              key={seg.kind}
              aria-hidden="true"
              className="absolute inset-y-0 bg-amber-300/75 rounded-sm pointer-events-none z-[1]"
              style={{ left: `${seg.leftPct}%`, width: `${seg.widthPct}%` }}
            />
          ))}
          <div className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-[#1f80e0] to-[#2ba4ff] z-[2]" style={{ width: `${pct}%` }} />
          {hoverTime != null && <div className="absolute inset-y-0 w-px bg-white/70 z-[3]" style={{ left: `${hoverPct}%` }} />}
          <div className="absolute top-1/2 -translate-y-1/2 w-3.5 h-3.5 -ml-[7px] rounded-full bg-white shadow-[0_1px_4px_rgba(0,0,0,0.5)] group-hover/progress:scale-110 transition-transform z-[4]"
            style={{ left: `${pct}%` }} />
        </div>
      </div>
    </div>
  );
});

export default PlayerProgressBar;
