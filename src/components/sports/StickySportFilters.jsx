import React, { useEffect, useRef, useState } from "react";

const STATUS_PILLS = [
  { id: "all", label: "All" },
  { id: "live", label: "Live" },
  { id: "today", label: "Today" },
  { id: "upcoming", label: "Upcoming" },
  { id: "finished", label: "Finished" },
];

const SECTION_SPORT_MAP = {
  "sports-sec-live": "all",
  "sports-sec-series": "cricket",
  "sports-sec-cricket": "cricket",
  "sports-sec-football": "football",
  "sports-sec-nba": "basketball",
  "sports-sec-other": "other",
};

/**
 * Job 4: Single sticky filter system for /sports.
 * Combines dynamic sport tabs (with live counts) + status quick filters,
 * persists state in localStorage, tracks visible sections via IntersectionObserver,
 * and scrolls horizontally with own scrollLeft math (never scrollIntoView).
 */
export default function StickySportFilters({
  tabs = [],
  sportFilter = "all",
  statusFilter = "all",
  onSportChange,
  onStatusChange,
  containerRef = null,
}) {
  const sportScrollerRef = useRef(null);
  const statusScrollerRef = useRef(null);
  const barRef = useRef(null);
  const [observedSport, setObservedSport] = useState("all");

  // Keep active sport tab scrolled cleanly within its own horizontal scroller
  useEffect(() => {
    const scroller = sportScrollerRef.current;
    if (!scroller) return;
    const btn = scroller.querySelector(`[data-sport-tab="${sportFilter}"]`);
    if (!btn) return;
    const targetLeft = btn.offsetLeft - Math.max(0, (scroller.clientWidth - btn.offsetWidth) / 2);
    scroller.scrollTo({ left: Math.max(0, targetLeft), behavior: "smooth" });
  }, [sportFilter, tabs.length]);

  // Keep active status pill visible inside its horizontal scroller
  useEffect(() => {
    const scroller = statusScrollerRef.current;
    if (!scroller) return;
    const btn = scroller.querySelector(`[data-status-pill="${statusFilter}"]`);
    if (!btn) return;
    const targetLeft = btn.offsetLeft - Math.max(0, (scroller.clientWidth - btn.offsetWidth) / 2);
    scroller.scrollTo({ left: Math.max(0, targetLeft), behavior: "smooth" });
  }, [statusFilter]);

  // Highlight sport tab matching section currently in view when viewing "All"
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return undefined;
    const ids = Object.keys(SECTION_SPORT_MAP);
    const ratios = new Map();

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          ratios.set(entry.target.id, entry.isIntersecting ? entry.intersectionRatio : 0);
        }
        let bestId = "";
        let bestScore = 0;
        for (const id of ids) {
          const score = ratios.get(id) || 0;
          if (score > bestScore) {
            bestScore = score;
            bestId = id;
          }
        }
        if (bestId && SECTION_SPORT_MAP[bestId]) {
          setObservedSport(SECTION_SPORT_MAP[bestId]);
        }
      },
      { rootMargin: "-15% 0px -55% 0px", threshold: [0, 0.25, 0.5, 0.75] }
    );

    for (const id of ids) {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [tabs, sportFilter, statusFilter]);

  const scrollToBarTopIfBelow = () => {
    const anchor = containerRef?.current || barRef.current;
    if (!anchor || typeof window === "undefined") return;
    const scroller = document.scrollingElement || document.documentElement;
    const rect = anchor.getBoundingClientRect();
    const absTop = rect.top + (scroller ? scroller.scrollTop : window.scrollY);
    if ((scroller?.scrollTop ?? window.scrollY) > absTop + 12) {
      window.scrollTo({ top: Math.max(0, absTop - 8), behavior: "smooth" });
    }
  };

  if (!tabs || tabs.length === 0) return null;

  return (
    <div
      ref={barRef}
      id="sports-sticky-filters"
      role="region"
      aria-label="Filter sports and match status"
      className="sticky top-0 z-30 -mx-4 px-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8 2xl:-mx-12 2xl:px-12 py-2.5 bg-black/95 border-b border-white/[0.08] space-y-2"
    >
      {/* Sport Tabs Row */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2">
        <div
          ref={sportScrollerRef}
          role="tablist"
          aria-label="Sports categories"
          className="flex items-center gap-2 overflow-x-auto scrollbar-none snap-x pr-6 tv:gap-3"
          style={{
            WebkitOverflowScrolling: "touch",
            maskImage: "linear-gradient(to right, black 92%, transparent 100%)",
            WebkitMaskImage: "linear-gradient(to right, black 92%, transparent 100%)",
          }}
        >
          {tabs.map((tab) => {
            const selected = sportFilter === tab.id;
            const inView = sportFilter === "all" && observedSport === tab.id && tab.id !== "all";
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                data-sport-tab={tab.id}
                data-tv-focus="true"
                onClick={() => {
                  onSportChange?.(tab.id);
                  scrollToBarTopIfBelow();
                }}
                className={`min-h-11 sm:min-h-[40px] tv:min-h-12 flex-none inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-[13px] tv:text-base font-bold border whitespace-nowrap snap-start transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                  selected
                    ? "bg-white text-black border-white"
                    : inView
                      ? "bg-white/[0.11] text-white border-white/35"
                      : "bg-white/[0.04] text-gray-300 border-white/[0.09] hover:bg-white/[0.1] hover:text-white"
                }`}
              >
                <span>{tab.label}</span>
                {tab.live > 0 && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums ${
                      selected
                        ? "bg-red-600 text-white"
                        : "bg-red-500/20 text-red-300 border border-red-500/35"
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${selected ? "bg-white" : "bg-red-400"}`}
                      aria-hidden="true"
                    />
                    {tab.live}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Quick Status Filters Row */}
        <div
          ref={statusScrollerRef}
          role="group"
          aria-label="Quick status filters"
          className="flex items-center gap-1.5 overflow-x-auto scrollbar-none snap-x pr-5 shrink-0"
          style={{
            WebkitOverflowScrolling: "touch",
            maskImage: "linear-gradient(to right, black 94%, transparent 100%)",
            WebkitMaskImage: "linear-gradient(to right, black 94%, transparent 100%)",
          }}
        >
          {STATUS_PILLS.map((pill) => {
            const active = statusFilter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                aria-pressed={active}
                data-status-pill={pill.id}
                data-tv-focus="true"
                onClick={() => {
                  onStatusChange?.(pill.id);
                  scrollToBarTopIfBelow();
                }}
                className={`min-h-11 sm:min-h-[38px] tv:min-h-11 flex-none px-3 py-1.5 rounded-full text-xs tv:text-sm font-bold border whitespace-nowrap snap-start transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                  active
                    ? "bg-sky-500 border-sky-400 text-white"
                    : "bg-white/[0.03] border-white/[0.08] text-gray-300 hover:bg-white/[0.09] hover:text-white"
                }`}
              >
                {pill.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
