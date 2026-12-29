import React from "react";
import { REACTION_EMOJIS } from "../../utils/partyAuth";
import { REACTION_BY_ID } from "./reactionCatalog";
import ReactionArtwork from "./ReactionArtwork";

/**
 * Watch Party reaction popup pill:
 * supports custom catalog IDs (e.g. sports cricket reactions) as well as legacy emojis.
 */
export default function ReactionPicker({
  open = false,
  coolingDown = false,
  reactionIds = null,
  onPick,
}) {
  if (!open) return null;

  const items = Array.isArray(reactionIds) && reactionIds.length > 0
    ? reactionIds
        .map((id) => REACTION_BY_ID[id])
        .filter(Boolean)
    : REACTION_EMOJIS.map((em) => ({ id: em, label: em, emoji: em, legacy: true }));

  return (
    <div
      role="group"
      aria-label="Send reaction"
      onClick={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
      className="anchor-picker-pop absolute bottom-full -right-14 sm:right-0 mb-2 flex items-center gap-1 p-1.5 rounded-full bg-neutral-900/95 border border-white/15 shadow-2xl z-[90]"
    >
      <style>{`
        @keyframes anchorPickerPop {
          0% { opacity: 0; transform: translate3d(0, 6px, 0) scale(0.92); }
          100% { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
        }
        .anchor-picker-pop {
          animation: anchorPickerPop 140ms cubic-bezier(0.2, 1.3, 0.4, 1) both;
        }
      `}</style>
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          data-tv-focus="true"
          disabled={coolingDown}
          aria-label={`React ${item.label}`}
          title={item.label}
          onClick={(e) => {
            e.stopPropagation();
            if (coolingDown) return;
            onPick?.(item.id, 1);
          }}
          className={`min-h-11 min-w-11 flex items-center justify-center rounded-full text-xl sm:text-2xl transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
            coolingDown
              ? "opacity-45 scale-95 cursor-wait"
              : "hover:bg-white/15 hover:scale-110 active:scale-90 cursor-pointer"
          }`}
        >
          {item.legacy ? (
            item.emoji
          ) : (
            <ReactionArtwork id={item.id} className="w-7 h-7" sizePx={28} />
          )}
        </button>
      ))}
    </div>
  );
}
