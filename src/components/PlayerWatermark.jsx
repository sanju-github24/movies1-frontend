import React from "react";

const VALID_POSITIONS = new Set(["top-right", "top-left", "bottom-right"]);

/**
 * Subtle Hotstar-style brand corner watermark rendered inside the player
 * container so it tracks fullscreen, iPhone CSS rotation, and TV overscan.
 * Animates only opacity; uses no CSS filters, backdrop-blur, or blend modes.
 */
export default function PlayerWatermark({
  visible = true,
  position = "top-right",
  src = "/brand/watermark.svg",
  opacity = 0.45,
  isLive = false,
  liveTopOffset = "18%",
  partyActive = false,
}) {
  const pos = VALID_POSITIONS.has(position) ? position : "top-right";
  const clampedOpacity = Math.max(0, Math.min(1, Number(opacity) || 0.45));
  const partyShiftPx = partyActive && pos !== "bottom-right" ? 28 : 0;

  // On live streams the top-right 22% x 18% corner often holds the broadcaster's
  // bug (e.g. WILLOW LIVE), so default top offset drops cleanly below that zone.
  const liveExtraPct = isLive && pos === "top-right" ? liveTopOffset : "";

  const posStyle = {};
  if (pos === "top-right" || pos === "top-left") {
    const baseTop = liveExtraPct
      ? `calc(var(--tv-safe-y, max(16px, env(safe-area-inset-top))) + ${liveExtraPct}${partyShiftPx ? ` + ${partyShiftPx}px` : ""})`
      : `calc(var(--tv-safe-y, max(16px, env(safe-area-inset-top)) + 2%)${partyShiftPx ? ` + ${partyShiftPx}px` : ""})`;
    posStyle.top = baseTop;
    if (pos === "top-right") {
      posStyle.right = "var(--tv-safe-x, calc(max(16px, env(safe-area-inset-right)) + 2%))";
    } else {
      posStyle.left = "var(--tv-safe-x, calc(max(16px, env(safe-area-inset-left)) + 2%))";
    }
  } else {
    posStyle.bottom = "var(--tv-safe-y, calc(max(16px, env(safe-area-inset-bottom)) + 2%))";
    posStyle.right = "var(--tv-safe-x, calc(max(16px, env(safe-area-inset-right)) + 2%))";
  }

  return (
    <div
      aria-hidden="true"
      data-watermark-position={pos}
      className="pointer-events-none select-none absolute z-[25] transition-opacity duration-200 motion-reduce:transition-none motion-reduce:duration-0 tv-low:transition-none tv-low:duration-0"
      style={{
        ...posStyle,
        opacity: visible ? clampedOpacity : 0,
      }}
    >
      <div className="relative inline-flex items-center">
        {/* Soft radial scrim keeps white vector legible on bright sky/snow frames without CSS filters */}
        <div
          className="pointer-events-none absolute -inset-x-3 -inset-y-1.5"
          style={{
            background: "radial-gradient(ellipse at center, rgba(0, 0, 0, 0.22) 0%, rgba(0, 0, 0, 0.08) 52%, rgba(0, 0, 0, 0) 76%)",
          }}
        />
        <img
          src={src || "/brand/watermark.svg"}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="relative w-auto object-contain h-[clamp(18px,2.2vw,34px)] tv:h-[36px] pointer-events-none select-none"
        />
      </div>
    </div>
  );
}
