import React, { useEffect, useMemo, useRef } from "react";
import MatchCard from "./MatchCard";
import { isTvDevice, TV_MODE_EVENT } from "../../utils/tvMode";

/**
 * Job 2 + Job 8: Horizontally scrolling "Live now" strip placed directly under the Hero.
 * Shows every live match across all sports (already deduplicated), with a
 * red opacity-pulse dot and live count. 85% wide snap cards on phones,
 * left-anchor focus scrolling & first-focus priority in TV mode.
 */
export default function LiveNowCarousel({
  matches = [],
  onWatch,
  onPlayHighlight,
  remindedMap = {},
  onToggleRemind,
}) {
  const list = useMemo(
    () => (Array.isArray(matches) ? matches.filter((m) => m && m.status === "live") : []),
    [matches]
  );
  const firstFocusAppliedRef = useRef(false);
  const scrollerRef = useRef(null);

  useEffect(() => {
    if (!list.length || typeof document === "undefined") return undefined;

    const focusFirstLive = () => {
      if (firstFocusAppliedRef.current) return;
      const tvActive = document.documentElement.classList.contains("is-tv") || isTvDevice();
      if (!tvActive) return;
      const scroller = scrollerRef.current;
      if (!scroller) return;
      const cardWrap = scroller.querySelector('[data-tv-live-first="true"]');
      if (!cardWrap) return;
      const firstEl = cardWrap.querySelector("button, a[href], [tabindex='0']");
      if (firstEl && typeof firstEl.focus === "function") {
        firstFocusAppliedRef.current = true;
        try { firstEl.focus({ preventScroll: true }); } catch { firstEl.focus(); }
      }
    };

    const rafId = requestAnimationFrame(focusFirstLive);
    const retryId = setTimeout(focusFirstLive, 120);
    window.addEventListener(TV_MODE_EVENT, focusFirstLive);
    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(retryId);
      window.removeEventListener(TV_MODE_EVENT, focusFirstLive);
    };
  }, [list.length]);

  if (!list.length) return null;

  return (
    <section
      id="sports-sec-live"
      aria-label="Live now"
      className="mt-6 sm:mt-8 mb-6 sm:mb-8"
    >
      <div className="flex items-center justify-between gap-3 mb-3 sm:mb-4">
        <h2 className="flex items-center gap-2.5 text-lg sm:text-[22px] tv:text-2xl font-bold text-white tracking-tight">
          <span
            className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse motion-reduce:animate-none shrink-0"
            aria-hidden="true"
          />
          <span>Live now</span>
          <span className="inline-flex items-center rounded-full bg-red-600/20 border border-red-500/35 px-2.5 py-0.5 text-xs tv:text-sm font-extrabold text-red-300 tabular-nums">
            {list.length} live
          </span>
        </h2>
      </div>

      <div
        ref={scrollerRef}
        data-tv-row="true"
        className="flex gap-3 sm:gap-4 overflow-x-auto pb-2 snap-x snap-mandatory scrollbar-none"
        style={{ WebkitOverflowScrolling: "touch" }}
      >
        {list.map((match, idx) => (
          <div
            key={match.id}
            data-tv-live-first={idx === 0 ? "true" : undefined}
            className="w-[85%] max-w-[330px] sm:w-[345px] lg:w-[360px] shrink-0 snap-start"
          >
            <MatchCard
              match={match}
              lazyImages={false}
              onWatch={onWatch}
              onPlayHighlight={onPlayHighlight}
              isReminded={Boolean(remindedMap[match.id])}
              onToggleRemind={onToggleRemind}
              className="h-full"
            />
          </div>
        ))}
      </div>
    </section>
  );
}
