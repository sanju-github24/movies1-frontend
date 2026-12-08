import React, { useState } from "react";
import { REACTION_BY_ID, NATIVE_EMOJI_MAP, reactionArtworkSrc } from "./reactionCatalog";

/**
 * Renders self-hosted SVG reaction artwork with accessible alt text and graceful
 * native-emoji fallback if the SVG image fails to load.
 */
export default function ReactionArtwork({ id, className = "w-7 h-7", sizePx }) {
  const [failed, setFailed] = useState(false);
  const meta = REACTION_BY_ID[id];
  const label = meta?.label || "Reaction";
  const nativeEmoji = NATIVE_EMOJI_MAP[id] || meta?.emoji || "👍";

  if (failed) {
    return (
      <span
        role="img"
        aria-label={label}
        className={`inline-flex items-center justify-center leading-none select-none ${className}`}
        style={sizePx ? { fontSize: `${Math.round(sizePx * 0.82)}px` } : undefined}
      >
        {nativeEmoji}
      </span>
    );
  }

  return (
    <img
      src={reactionArtworkSrc(id)}
      alt={label}
      width={sizePx}
      height={sizePx}
      draggable={false}
      decoding="sync"
      onError={() => setFailed(true)}
      className={`inline-block select-none object-contain ${className}`}
      style={sizePx ? { width: `${sizePx}px`, height: `${sizePx}px` } : undefined}
    />
  );
}
