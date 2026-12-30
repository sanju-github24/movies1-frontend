import React, { useEffect, useRef, useState } from "react";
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

const DOT_LEGEND = "Status dots: green = playing, amber = slow, red = failed, grey = untested";

/**
 * Single-row server selector (40px desktop, 44px touch/TV) that fits cleanly on
 * wide viewports and scrolls horizontally with a right-edge fade whenever it overflows.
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
  const [overflows, setOverflows] = useState(false);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return undefined;
    const measure = () => setOverflows(scroller.scrollWidth > scroller.clientWidth + 2);
    measure();
    let ro = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(measure);
      ro.observe(scroller);
    }
    window.addEventListener("resize", measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [sources.length]);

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
      className={`mt-2 touch-land:mt-1 flex flex-nowrap items-center gap-1.5 sm:max-w-[70%] overflow-x-auto scrollbar-hide snap-x snap-mandatory pointer-events-auto ${
        overflows ? "pr-6 [mask-image:linear-gradient(to_right,black_88%,transparent_100%)]" : ""
      }`}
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
        const chipTitle = `${titleAttr} (${STATUS_WORD[st]}). ${DOT_LEGEND}`;
        return (
          <button
            key={key}
            ref={(el) => { chipRefs.current[i] = el; }}
            type="button"
            role="tab"
            aria-selected={active}
            aria-label={`${titleAttr}, status: ${STATUS_WORD[st]}`}
            title={chipTitle}
            data-tv-focus="chip"
            onFocus={() => onFocusChange?.(true)}
            onBlur={() => onFocusChange?.(false)}
            onClick={(e) => { e.stopPropagation(); onSelect?.(i); }}
            className={`snap-start shrink-0 min-h-11 h-11 sm:min-h-10 sm:h-10 touch-land:min-h-11 touch-land:h-11 tv:min-h-11 tv:h-11 px-2.5 tv:px-3.5 py-1 rounded-full inline-flex items-center gap-1.5 text-[11px] tv:text-xs font-black uppercase tracking-wider transition-colors tv-low:transition-none focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
              active
                ? "bg-white text-black"
                : st === "red"
                  ? "bg-white/10 text-white/55 hover:bg-white/20"
                  : "bg-white/15 text-white hover:bg-white/25"
            }`}
          >
            <span className={`w-2 h-2 rounded-full shrink-0 ${DOT_COLOR[st]}`} aria-hidden="true" />
            <span className="sr-only">Status: {STATUS_WORD[st]}</span>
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
