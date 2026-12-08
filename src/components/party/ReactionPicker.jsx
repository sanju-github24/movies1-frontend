import { useState, useRef, useEffect, useMemo, useCallback } from "react";
import {
  REACTION_CATALOG,
  REACTION_BY_ID,
  HOLD_DELAY_MS,
  CHARGE_FILL_MS,
  getPickerRowsForGenres,
} from "./reactionCatalog";
import ReactionArtwork from "./ReactionArtwork";

const RING_RADIUS = 18;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function intensityFromHoldElapsed(elapsedMs) {
  if (elapsedMs < HOLD_DELAY_MS) return 1;
  const fillProgress = Math.min(1, (elapsedMs - HOLD_DELAY_MS) / CHARGE_FILL_MS);
  return fillProgress >= 0.6 ? 3 : 2;
}

/**
 * Genre-aware, accessible Watch Party reaction picker with hold-to-charge intensity.
 * - Quick tap / Enter -> intensity 1
 * - Hold >= 350 ms -> ring fills over 900 ms (<60% -> 2, >=60% -> 3)
 * - Leaving pointer / cancel / blur / Escape / closing cancels without sending
 * - Supports pointer/touch and TV remote arrow navigation without number shortcuts
 */
export default function ReactionPicker({
  open = false,
  genres = [],
  coolingDown = false,
  onPick,
  onClose,
  onInteract,
  onHoldStart,
}) {
  const [showAll, setShowAll] = useState(false);
  const [charging, setCharging] = useState(null); // { id, progress } | null
  const containerRef = useRef(null);
  const itemRefs = useRef([]);

  const holdRef = useRef(null); // { id, mode: "pointer" | "keyboard", startedAt, delayTimer, rafId }
  const suppressClickRef = useRef(false);
  const prevOpenRef = useRef(open);

  const { row1, row2 } = useMemo(() => getPickerRowsForGenres(genres), [genres]);

  const orderedIds = useMemo(() => {
    if (showAll) return REACTION_CATALOG.map((r) => r.id);
    return [...row1, ...row2];
  }, [showAll, row1, row2]);

  const columns = showAll ? 4 : Math.max(row1.length, row2.length);

  const cancelCharge = useCallback(
    (resumeTimer = true) => {
      const active = holdRef.current;
      if (active) {
        if (active.delayTimer) clearTimeout(active.delayTimer);
        if (active.rafId) cancelAnimationFrame(active.rafId);
        holdRef.current = null;
      }
      setCharging(null);
      if (resumeTimer) {
        onInteract?.();
      }
    },
    [onInteract]
  );

  // Reset grid & active charge cleanly on close; focus first item on open
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setShowAll(false);
      cancelCharge(false);
      requestAnimationFrame(() => {
        itemRefs.current[0]?.focus?.();
      });
    } else if (!open && prevOpenRef.current) {
      setShowAll(false);
      cancelCharge(false);
    }
    prevOpenRef.current = open;
  }, [open, cancelCharge]);

  // Cancel active charge if cooldown activates or component unmounts
  useEffect(() => {
    if (coolingDown) cancelCharge(false);
  }, [coolingDown, cancelCharge]);

  useEffect(() => {
    return () => {
      const active = holdRef.current;
      if (active) {
        if (active.delayTimer) clearTimeout(active.delayTimer);
        if (active.rafId) cancelAnimationFrame(active.rafId);
        holdRef.current = null;
      }
    };
  }, []);

  const beginHold = useCallback(
    (id, mode) => {
      if (coolingDown) return;
      cancelCharge(false);
      onHoldStart?.();

      const startedAt = performance.now();
      const entry = { id, mode, startedAt, delayTimer: null, rafId: null };

      entry.delayTimer = setTimeout(() => {
        if (holdRef.current !== entry) return;
        const tick = () => {
          if (holdRef.current !== entry) return;
          const elapsed = performance.now() - entry.startedAt - HOLD_DELAY_MS;
          const progress = Math.max(0, Math.min(1, elapsed / CHARGE_FILL_MS));
          setCharging({ id, progress });
          if (progress < 1) {
            entry.rafId = requestAnimationFrame(tick);
          } else {
            entry.rafId = null;
          }
        };
        setCharging({ id, progress: 0 });
        entry.rafId = requestAnimationFrame(tick);
      }, HOLD_DELAY_MS);

      holdRef.current = entry;
    },
    [coolingDown, cancelCharge, onHoldStart]
  );

  const finishHold = useCallback(
    (id, mode) => {
      const active = holdRef.current;
      if (!active || active.id !== id || active.mode !== mode) return false;
      const elapsedMs = performance.now() - active.startedAt;
      cancelCharge(false);
      const intensity = intensityFromHoldElapsed(elapsedMs);
      if (!coolingDown) {
        onPick?.(id, intensity);
      }
      return true;
    },
    [cancelCharge, coolingDown, onPick]
  );

  const handleContainerKeyDown = useCallback(
    (e) => {
      if (!open) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        cancelCharge(false);
        onClose?.();
        return;
      }
      onInteract?.();

      const totalItems = orderedIds.length + 1; // reactions + toggle button ("More" / "Less")
      const activeIdx = itemRefs.current.findIndex((el) => el === document.activeElement);
      if (activeIdx === -1) return;

      let nextIdx = -1;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        e.stopPropagation();
        cancelCharge(true);
        nextIdx = (activeIdx + 1) % totalItems;
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        e.stopPropagation();
        cancelCharge(true);
        nextIdx = (activeIdx - 1 + totalItems) % totalItems;
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        e.stopPropagation();
        cancelCharge(true);
        if (!showAll && activeIdx < row1.length) {
          nextIdx = Math.min(row1.length + activeIdx, orderedIds.length);
        } else {
          nextIdx = Math.min(activeIdx + columns, totalItems - 1);
        }
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        cancelCharge(true);
        if (!showAll && activeIdx >= row1.length && activeIdx < orderedIds.length) {
          nextIdx = Math.min(activeIdx - row1.length, row1.length - 1);
        } else if (!showAll && activeIdx === orderedIds.length) {
          nextIdx = row1.length;
        } else {
          nextIdx = Math.max(0, activeIdx - columns);
        }
      } else if (e.key === "Home") {
        e.preventDefault();
        e.stopPropagation();
        nextIdx = 0;
      } else if (e.key === "End") {
        e.preventDefault();
        e.stopPropagation();
        nextIdx = totalItems - 1;
      }

      if (nextIdx >= 0) {
        itemRefs.current[nextIdx]?.focus?.();
      }
    },
    [open, orderedIds.length, row1.length, columns, showAll, cancelCharge, onClose, onInteract]
  );

  if (!open) return null;

  const renderReactionButton = (id, refIdx) => {
    const meta = REACTION_BY_ID[id];
    if (!meta) return null;
    const isChargingThis = charging?.id === id;
    const progress = isChargingThis ? charging.progress : 0;
    const isMaxCharge = isChargingThis && progress >= 0.6;
    const dashOffset = RING_CIRCUMFERENCE * (1 - progress);

    return (
      <button
        key={id}
        ref={(el) => {
          itemRefs.current[refIdx] = el;
        }}
        type="button"
        role="menuitem"
        aria-label={meta.label}
        disabled={coolingDown}
        onPointerDown={(e) => {
          if (e.button !== undefined && e.button !== 0) return;
          suppressClickRef.current = false;
          beginHold(id, "pointer");
        }}
        onPointerUp={() => {
          if (holdRef.current?.id === id && holdRef.current?.mode === "pointer") {
            suppressClickRef.current = true;
            setTimeout(() => {
              suppressClickRef.current = false;
            }, 0);
            finishHold(id, "pointer");
          }
        }}
        onPointerLeave={() => {
          if (holdRef.current?.id === id && holdRef.current?.mode === "pointer") {
            suppressClickRef.current = true;
            setTimeout(() => {
              suppressClickRef.current = false;
            }, 0);
            cancelCharge(true);
          }
        }}
        onPointerCancel={() => {
          if (holdRef.current?.id === id && holdRef.current?.mode === "pointer") {
            cancelCharge(true);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.stopPropagation();
            if (e.repeat) return;
            beginHold(id, "keyboard");
          }
        }}
        onKeyUp={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            e.stopPropagation();
            finishHold(id, "keyboard");
          }
        }}
        onBlur={() => {
          if (holdRef.current?.id === id) {
            cancelCharge(false);
          }
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (suppressClickRef.current) {
            suppressClickRef.current = false;
            return;
          }
          if (!coolingDown) {
            onPick?.(id, 1);
          }
        }}
        className={`relative min-w-[44px] min-h-[44px] w-11 h-11 rounded-full flex items-center justify-center transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 active:scale-95 ${
          coolingDown ? "opacity-45 cursor-not-allowed" : "hover:bg-white/15 cursor-pointer"
        }`}
        style={
          isChargingThis
            ? { transform: `scale(${(1 + progress * 0.16).toFixed(3)})` }
            : undefined
        }
        title={`${meta.label} (hold to charge)`}
      >
        {isChargingThis && (
          <svg
            viewBox="0 0 44 44"
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 w-full h-full -rotate-90"
          >
            <circle
              cx="22"
              cy="22"
              r={RING_RADIUS}
              fill="none"
              stroke="rgba(255,255,255,0.2)"
              strokeWidth="3"
            />
            <circle
              cx="22"
              cy="22"
              r={RING_RADIUS}
              fill="none"
              stroke={isMaxCharge ? "#f97316" : "#fbbf24"}
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={dashOffset}
            />
          </svg>
        )}
        <ReactionArtwork id={id} sizePx={24} className="w-6 h-6" />
      </button>
    );
  };

  itemRefs.current = [];

  return (
    <div
      ref={containerRef}
      role="menu"
      aria-label="Watch party reactions"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={handleContainerKeyDown}
      onPointerMove={() => {
        if (!holdRef.current) onInteract?.();
      }}
      className="absolute bottom-full right-0 mb-2.5 p-2 rounded-2xl bg-neutral-900/95 border border-white/15 shadow-2xl z-30 min-w-[260px]"
    >
      {showAll ? (
        <div className="grid grid-cols-4 gap-1">
          {orderedIds.map((id, idx) => renderReactionButton(id, idx))}
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-1">
            {row1.map((id, idx) => renderReactionButton(id, idx))}
          </div>
          {row2.length > 0 && (
            <div className="flex items-center gap-1">
              {row2.map((id, idx) => renderReactionButton(id, row1.length + idx))}
            </div>
          )}
        </div>
      )}

      <div className="mt-1.5 pt-1.5 border-t border-white/10 flex items-center justify-between gap-2">
        <span className="text-[10px] text-white/50 px-1.5 select-none">
          {charging
            ? charging.progress >= 0.6
              ? "Max ×3!"
              : "Charging ×2…"
            : "Hold to boost"}
        </span>
        <button
          ref={(el) => {
            itemRefs.current[orderedIds.length] = el;
          }}
          type="button"
          role="menuitem"
          onClick={(e) => {
            e.stopPropagation();
            cancelCharge(true);
            setShowAll((prev) => !prev);
            onInteract?.();
          }}
          className="min-w-[44px] min-h-[44px] px-3 rounded-xl text-xs font-medium text-white/85 hover:text-white hover:bg-white/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        >
          {showAll ? "Less" : "More"}
        </button>
      </div>
    </div>
  );
}
