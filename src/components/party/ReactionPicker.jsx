import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LayoutGrid, ChevronDown } from "lucide-react";
import ReactionArtwork from "./ReactionArtwork";
import { REACTION_BY_ID, REACTION_CATALOG, getPickerRowsForGenres } from "./reactionCatalog";

const ReactionPicker = memo(function ReactionPicker({
  open = false,
  genres = [],
  coolingDown = false,
  onPick,
  onClose,
  onInteract,
}) {
  const [showAll, setShowAll] = useState(false);
  const itemRefs = useRef([]);

  const { row1, row2 } = useMemo(() => getPickerRowsForGenres(genres), [genres]);

  useEffect(() => {
    if (!open) {
      setShowAll(false);
      return;
    }
    const id = setTimeout(() => {
      try {
        itemRefs.current[0]?.focus?.({ preventScroll: true });
      } catch {
        /* ignore focus error */
      }
    }, 20);
    return () => clearTimeout(id);
  }, [open]);

  const rows = useMemo(() => {
    if (showAll) {
      const grid = [];
      for (let i = 0; i < REACTION_CATALOG.length; i += 4) {
        grid.push(REACTION_CATALOG.slice(i, i + 4).map((r) => r.id));
      }
      grid.push(["__LESS__"]);
      return grid;
    }
    return [row1, [...row2, "__MORE__"]];
  }, [showAll, row1, row2]);

  const flatEntries = useMemo(() => {
    const out = [];
    rows.forEach((r, rowIdx) => {
      r.forEach((key, colIdx) => {
        out.push({ key, rowIdx, colIdx });
      });
    });
    return out;
  }, [rows]);

  const moveFocusTo = useCallback((flatIdx) => {
    const el = itemRefs.current[flatIdx];
    if (el && typeof el.focus === "function") {
      try {
        el.focus({ preventScroll: true });
      } catch {
        /* ignore */
      }
    }
  }, []);

  const handleMenuKeyDown = useCallback((e, flatIdx) => {
    if (/^[0-9]$/.test(e.key)) {
      return; // number keys seek playback; never hijack them here
    }
    const total = flatEntries.length;
    if (!total) return;

    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose?.();
      return;
    }

    const cur = flatEntries[flatIdx];
    if (!cur) return;

    if (e.key === "ArrowRight") {
      e.preventDefault();
      e.stopPropagation();
      onInteract?.();
      moveFocusTo((flatIdx + 1) % total);
      return;
    }
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      e.stopPropagation();
      onInteract?.();
      moveFocusTo((flatIdx - 1 + total) % total);
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      onInteract?.();
      const dir = e.key === "ArrowDown" ? 1 : -1;
      const nextRowIdx = (cur.rowIdx + dir + rows.length) % rows.length;
      const targetRow = rows[nextRowIdx] || [];
      const targetCol = Math.min(cur.colIdx, Math.max(0, targetRow.length - 1));
      const targetFlat = flatEntries.findIndex(
        (entry) => entry.rowIdx === nextRowIdx && entry.colIdx === targetCol,
      );
      if (targetFlat >= 0) moveFocusTo(targetFlat);
      return;
    }
    if (e.key === "Home") {
      e.preventDefault();
      e.stopPropagation();
      onInteract?.();
      moveFocusTo(0);
      return;
    }
    if (e.key === "End") {
      e.preventDefault();
      e.stopPropagation();
      onInteract?.();
      moveFocusTo(total - 1);
    }
  }, [flatEntries, moveFocusTo, onClose, onInteract, rows]);

  if (!open) return null;

  let flatCursor = -1;
  return (
    <div
      role="menu"
      aria-label="Watch Party reactions"
      onPointerDown={() => onInteract?.()}
      className="absolute bottom-full right-0 mb-2 p-2 rounded-2xl bg-neutral-950/95 backdrop-blur-xl border border-white/15 shadow-2xl z-[90]"
    >
      {showAll ? (
        <div className="space-y-1.5">
          <div className="grid grid-cols-4 gap-1">
            {REACTION_CATALOG.map((item) => {
              flatCursor += 1;
              const idx = flatCursor;
              return (
                <button
                  key={item.id}
                  ref={(el) => { itemRefs.current[idx] = el; }}
                  type="button"
                  role="menuitem"
                  aria-label={item.label}
                  title={item.label}
                  disabled={coolingDown}
                  onKeyDown={(e) => handleMenuKeyDown(e, idx)}
                  onClick={() => onPick?.(item.id, 1)}
                  className={`min-h-11 min-w-11 flex items-center justify-center rounded-xl transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                    coolingDown
                      ? "opacity-45 scale-95 cursor-wait"
                      : "hover:bg-white/15 hover:scale-110 active:scale-90"
                  }`}
                >
                  <ReactionArtwork id={item.id} className="w-7 h-7 sm:w-8 sm:h-8" />
                </button>
              );
            })}
          </div>
          {(() => {
            flatCursor += 1;
            const idx = flatCursor;
            return (
              <button
                ref={(el) => { itemRefs.current[idx] = el; }}
                type="button"
                role="menuitem"
                aria-label="Fewer reactions"
                onKeyDown={(e) => handleMenuKeyDown(e, idx)}
                onClick={() => {
                  onInteract?.();
                  setShowAll(false);
                  setTimeout(() => moveFocusTo(0), 20);
                }}
                className="w-full min-h-11 flex items-center justify-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-white/85 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
              >
                <ChevronDown className="w-4 h-4" />
                <span>Less</span>
              </button>
            );
          })()}
        </div>
      ) : (
        <div className="space-y-1">
          <div className="flex items-center gap-1">
            {row1.map((rid) => {
              const item = REACTION_BY_ID[rid];
              if (!item) return null;
              flatCursor += 1;
              const idx = flatCursor;
              return (
                <button
                  key={item.id}
                  ref={(el) => { itemRefs.current[idx] = el; }}
                  type="button"
                  role="menuitem"
                  aria-label={item.label}
                  title={item.label}
                  disabled={coolingDown}
                  onKeyDown={(e) => handleMenuKeyDown(e, idx)}
                  onClick={() => onPick?.(item.id, 1)}
                  className={`min-h-11 min-w-11 flex items-center justify-center rounded-xl transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                    coolingDown
                      ? "opacity-45 scale-95 cursor-wait"
                      : "hover:bg-white/15 hover:scale-110 active:scale-90"
                  }`}
                >
                  <ReactionArtwork id={item.id} className="w-7 h-7 sm:w-8 sm:h-8" />
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-1 pt-1 border-t border-white/10">
            <div className="flex items-center gap-1">
              {row2.map((rid) => {
                const item = REACTION_BY_ID[rid];
                if (!item) return null;
                flatCursor += 1;
                const idx = flatCursor;
                return (
                  <button
                    key={item.id}
                    ref={(el) => { itemRefs.current[idx] = el; }}
                    type="button"
                    role="menuitem"
                    aria-label={item.label}
                    title={item.label}
                    disabled={coolingDown}
                    onKeyDown={(e) => handleMenuKeyDown(e, idx)}
                    onClick={() => onPick?.(item.id, 1)}
                    className={`min-h-11 min-w-11 flex items-center justify-center rounded-xl transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                      coolingDown
                        ? "opacity-45 scale-95 cursor-wait"
                        : "hover:bg-white/15 hover:scale-110 active:scale-90"
                    }`}
                  >
                    <ReactionArtwork id={item.id} className="w-7 h-7 sm:w-8 sm:h-8" />
                  </button>
                );
              })}
            </div>
            {(() => {
              flatCursor += 1;
              const idx = flatCursor;
              return (
                <button
                  ref={(el) => { itemRefs.current[idx] = el; }}
                  type="button"
                  role="menuitem"
                  aria-label="More reactions"
                  aria-expanded={showAll}
                  title="More reactions"
                  onKeyDown={(e) => handleMenuKeyDown(e, idx)}
                  onClick={() => {
                    onInteract?.();
                    setShowAll(true);
                    setTimeout(() => moveFocusTo(0), 20);
                  }}
                  className="min-h-11 min-w-11 px-2.5 flex items-center justify-center gap-1 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 shrink-0"
                >
                  <LayoutGrid className="w-4 h-4" />
                  <span>More</span>
                </button>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
});

export default ReactionPicker;
