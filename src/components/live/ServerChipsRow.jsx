import React, { useEffect, useRef } from "react";
import { parseServerMeta } from "../../utils/livePlayerHelpers";

const DOT_COLOR = {
  green: "bg-emerald-400",
  amber: "bg-amber-400",
  red: "bg-red-500",
  grey: "bg-white/35",
};

const STATUS_WORD = {
  green: "healthy",
  amber: "stalled or slow",
  red: "failed",
  grey: "untested",
};

/**
 * Horizontal snap-scrolling server selector on phones (with right-edge mask) that
 * wraps cleanly on desktop while staying left-aligned out of the top-right logo zone.
 */
export default function ServerChipsRow({
  sources = [],
  activeIndex = 0,
  healthMap = {},
  onSelect,
  onFocusChange,
}) {
  const scrollerRef = useRef(null);
  const chipRefs = useRef([]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    const chip = chipRefs.current[activeIndex];
    if (!scroller || !chip) return;
    if (scroller.scrollWidth <= scroller.clientWidth) return;
    const targetLeft = Math.max(0, chip.offsetLeft - scroller.clientWidth / 2 + chip.clientWidth / 2);
    try {
      scroller.scrollTo({ left: targetLeft, behavior: "smooth" });
    } catch {
      scroller.scrollLeft = targetLeft;
    }
  }, [activeIndex, sources.length]);

  if (!sources.length) return null;

  return (
      <div
      ref={scrollerRef}
      role="tablist"
      aria-label="Live stream servers"
      className="mt-2 touch-land:mt-1 flex flex-nowrap sm:flex-wrap items-center gap-2 touch-land:gap-1.5 sm:max-w-[70%] overflow-x-auto sm:overflow-visible scrollbar-hide snap-x snap-mandatory pointer-events-auto pr-6 sm:pr-0 [mask-image:linear-gradient(to_right,black_86%,transparent_100%)] sm:[mask-image:none]"
      onTouchMove={(e) => e.stopPropagation()}
    >
      {sources.map((s, i) => {
        const key = s.src || String(i);
        const rec = healthMap[key];
        let st = rec?.status || "grey";
        if (st === "green" && rec?.lastOkAt && Date.now() - rec.lastOkAt > 120_000) {
          st = "grey";
        }
        const { label, secondary, titleAttr } = parseServerMeta(s);
        const active = i === activeIndex;
        return (
          <button
            key={key}
            ref={(el) => { chipRefs.current[i] = el; }}
            type="button"
            role="tab"
            aria-selected={active}
            aria-label={`${titleAttr}, status: ${STATUS_WORD[st]}`}
            title={titleAttr}
            data-tv-focus="chip"
            onFocus={() => onFocusChange?.(true)}
            onBlur={() => onFocusChange?.(false)}
            onClick={(e) => { e.stopPropagation(); onSelect?.(i); }}
            className={`snap-start shrink-0 min-h-11 sm:min-h-[34px] touch-land:min-h-9 tv:min-h-12 px-3 tv:px-4 py-1.5 rounded-full inline-flex items-center gap-1.5 text-[11px] tv:text-xs font-black uppercase tracking-wider transition-colors tv-low:transition-none focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
              active
                ? "bg-white text-black"
                : st === "red"
                  ? "bg-white/10 text-white/55 hover:bg-white/20"
                  : "bg-white/15 text-white hover:bg-white/25"
            }`}
          >
            <span className={`w-2 h-2 rounded-full shrink-0 ${DOT_COLOR[st]}`} aria-hidden="true" />
            <span className="sr-only">({STATUS_WORD[st]})</span>
            <span className="truncate max-w-[140px]">{label}</span>
            {secondary && (
              <span className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded ${active ? "bg-black/10 text-black/75" : "bg-white/10 text-white/75"}`}>
                {secondary}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
