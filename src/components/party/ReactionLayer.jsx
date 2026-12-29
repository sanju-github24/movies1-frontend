import React, { memo } from "react";
import { userColorFromId, userInitials } from "../../utils/partyAuth";
import { NATIVE_EMOJI_MAP } from "./reactionCatalog";
import ReactionArtwork from "./ReactionArtwork";

const REACTION_CSS = `
.anchor-reaction-layer {
  container-type: size;
}

@keyframes anchorReactionRise {
  0% {
    opacity: 0;
    transform: translate3d(0, 0, 0) scale(0.5);
  }
  8% {
    opacity: 1;
    transform: translate3d(0, -18px, 0) scale(1.2);
  }
  16% {
    opacity: 1;
    transform: translate3d(0, -34px, 0) scale(1);
  }
  72% {
    opacity: 1;
    transform: translate3d(0, -165px, 0) scale(1);
  }
  100% {
    opacity: 0;
    transform: translate3d(0, -220px, 0) scale(0.95);
  }
}

@supports (transform: translate3d(0, -10cqh, 0)) {
  @keyframes anchorReactionRise {
    0% {
      opacity: 0;
      transform: translate3d(0, 0, 0) scale(0.5);
    }
    8% {
      opacity: 1;
      transform: translate3d(0, -6cqh, 0) scale(1.2);
    }
    16% {
      opacity: 1;
      transform: translate3d(0, -12cqh, 0) scale(1);
    }
    72% {
      opacity: 1;
      transform: translate3d(0, -56cqh, 0) scale(1);
    }
    100% {
      opacity: 0;
      transform: translate3d(0, -74cqh, 0) scale(0.95);
    }
  }
}

@keyframes anchorReactionSway {
  0%, 100% {
    transform: translate3d(-12px, 0, 0) rotate(-12deg);
  }
  50% {
    transform: translate3d(12px, 0, 0) rotate(12deg);
  }
}

@keyframes anchorReactionReduced {
  0% { opacity: 0; }
  15% { opacity: 1; }
  80% { opacity: 1; }
  100% { opacity: 0; }
}

.anchor-reaction-sprite {
  animation-name: anchorReactionRise;
  animation-timing-function: cubic-bezier(0.22, 1, 0.36, 1);
  animation-fill-mode: forwards;
  will-change: transform, opacity;
}

.anchor-reaction-sway {
  animation-name: anchorReactionSway;
  animation-duration: 1.9s;
  animation-timing-function: ease-in-out;
  animation-iteration-count: infinite;
  will-change: transform;
}

@media (prefers-reduced-motion: reduce) {
  .anchor-reaction-sprite {
    animation-name: anchorReactionReduced;
    animation-duration: 1.2s !important;
    animation-timing-function: linear;
  }
  .anchor-reaction-sway {
    animation: none !important;
  }
}
`;

const ReactionLayer = memo(function ReactionLayer({
  sprites = [],
  currentUserId = "",
  visible = true,
  onSpriteEnd,
}) {
  if (!visible || sprites.length === 0) return null;

  return (
    <div
      aria-hidden="true"
      className="anchor-reaction-layer absolute inset-0 overflow-hidden pointer-events-none z-[55]"
    >
      <style>{REACTION_CSS}</style>
      {sprites.map((sp) => {
        const isOwn = Boolean(currentUserId && sp.userId === currentUserId);
        const displayEmoji = sp.emoji || NATIVE_EMOJI_MAP[sp.id] || "👍";
        const isHeart = displayEmoji === "❤️" || sp.id === "love";
        const combo = (sp.count || 1) > 1;
        return (
          <div
            key={sp.key}
            className="anchor-reaction-sprite absolute bottom-[16%]"
            style={{
              left: `${sp.xPct}%`,
              animationDuration: `${sp.durationMs || 3000}ms`,
            }}
            onAnimationEnd={(e) => {
              if (e.target === e.currentTarget) {
                onSpriteEnd?.(sp.key);
              }
            }}
          >
            <div className="anchor-reaction-sway flex items-center gap-1.5">
              <span
                className={`leading-none select-none inline-flex items-center justify-center ${combo ? "scale-125" : ""}`}
                style={{
                  fontSize: "clamp(28px, 5vw, 54px)",
                  filter: isHeart
                    ? "drop-shadow(0 0 18px rgba(244,63,94,0.65)) drop-shadow(0 4px 12px rgba(0,0,0,0.65))"
                    : "drop-shadow(0 4px 12px rgba(0,0,0,0.65))",
                }}
              >
                {sp.id === "cricket" ? (
                  <ReactionArtwork id="cricket" className="w-9 h-9 sm:w-12 sm:h-12" sizePx={44} />
                ) : (
                  displayEmoji
                )}
              </span>
              {combo && (
                <span className="px-2 py-0.5 rounded-full bg-black/80 border border-white/25 text-white text-xs sm:text-sm font-black shadow-lg">
                  ×{sp.count}
                </span>
              )}
              <span
                title={sp.name}
                style={{ backgroundColor: userColorFromId(sp.userId) }}
                className={`w-6 h-6 rounded-full text-[10px] font-bold text-white flex items-center justify-center shadow-md ${
                  isOwn ? "ring-2 ring-white/90" : "ring-1 ring-black/40"
                }`}
              >
                {userInitials(sp.name)}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
});

export default ReactionLayer;
