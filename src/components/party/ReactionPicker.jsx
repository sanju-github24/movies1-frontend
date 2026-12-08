import React from "react";
import { REACTION_EMOJIS } from "../../utils/partyAuth";

/**
 * Classic Watch Party emoji popup pill:
 * compact frosted bar docked above the reaction button with instant click/tap feedback.
 */
export default function ReactionPicker({
  open = false,
  coolingDown = false,
  onPick,
  onInteract,
}) {
  if (!open) return null;

  return (
    <div
      role="group"
      aria-label="Send reaction"
      onClick={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
      className="absolute bottom-full right-0 mb-2 flex items-center gap-1 p-1.5 rounded-full bg-neutral-900/95 backdrop-blur-xl border border-white/15 shadow-2xl animate-in fade-in slide-in-from-bottom-2 duration-150 z-[90]"
    >
      {REACTION_EMOJIS.map((em) => (
        <button
          key={em}
          type="button"
          disabled={coolingDown}
          aria-label={`React ${em}`}
          onClick={(e) => {
            e.stopPropagation();
            if (coolingDown) return;
            onPick?.(em, 1);
            onInteract?.();
          }}
          className={`min-h-11 min-w-11 flex items-center justify-center rounded-full text-xl sm:text-2xl transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
            coolingDown
              ? "opacity-45 scale-95 cursor-wait"
              : "hover:bg-white/15 hover:scale-110 active:scale-90 cursor-pointer"
          }`}
        >
          {em}
        </button>
      ))}
    </div>
  );
}
