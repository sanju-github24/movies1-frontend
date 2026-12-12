import React, { useState } from "react";
import { Play } from "lucide-react";
import { useContinueLogo } from "../utils/continueLogos";
import { bcp47FromCode, hasVisibleAudioLabel, THUMBNAIL_AUDIO_LABEL_STYLE } from "../utils/audioLabels";

const BLOCK_BACKDROP_STYLE = {
  background: "radial-gradient(ellipse at center, rgba(0, 0, 0, 0.28) 0%, rgba(0, 0, 0, 0) 72%)",
};

/**
 * Shared Hotstar-style thumbnail overlay for Continue Watching cards:
 * bottom-to-top inside the 16:9 wrapper -> bottom 60% dark gradient,
 * centered logo (or bold title fallback) + centered native audio label beneath,
 * and bottom-left play icon. Pointer-events-none so card clicks and menus work.
 */
export default function ContinueCardOverlay({
  item,
  movies = [],
  showPlay = true,
  compact = false,
}) {
  const resolvedLogo = useContinueLogo(item, movies);
  const [failedLogoSrc, setFailedLogoSrc] = useState("");
  const showLogoImg = Boolean(resolvedLogo && failedLogoSrc !== resolvedLogo);
  const showLang = hasVisibleAudioLabel(item);

  const logoSizeClass = compact
    ? "max-h-[30px] sm:max-h-[38px]"
    : "max-h-[38px] sm:max-h-[54px]";
  const titleSizeClass = compact
    ? "text-xs sm:text-sm"
    : "text-sm sm:text-lg";

  return (
    <>
      <span
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 h-[60%] bg-gradient-to-t from-black/75 via-black/30 to-transparent pointer-events-none"
      />

      <span
        className="absolute left-1/2 -translate-x-1/2 bottom-[16%] w-[56%] sm:w-[62%] px-2 py-0.5 flex flex-col items-center gap-1 pointer-events-none z-10"
        style={BLOCK_BACKDROP_STYLE}
      >
        {showLogoImg ? (
          <img
            src={resolvedLogo}
            alt={item?.title || ""}
            loading="lazy"
            className={`max-w-full ${logoSizeClass} w-auto object-contain`}
            onError={() => setFailedLogoSrc(resolvedLogo)}
          />
        ) : (
          <span
            aria-hidden="true"
            className={`line-clamp-2 max-w-full text-center ${titleSizeClass} font-extrabold leading-tight tracking-normal normal-case text-white`}
            style={THUMBNAIL_AUDIO_LABEL_STYLE}
          >
            {item?.title || ""}
          </span>
        )}

        {showLang && (
          <span
            aria-hidden="true"
            lang={bcp47FromCode(item.audioLang)}
            className="max-w-full truncate text-center font-semibold text-[13px] sm:text-base leading-none tracking-normal normal-case text-white"
            style={THUMBNAIL_AUDIO_LABEL_STYLE}
          >
            {item.audioLabel}
          </span>
        )}
      </span>

      {showPlay && (
        <span
          aria-hidden="true"
          className="absolute bottom-2.5 sm:bottom-3 left-2.5 sm:left-3 flex items-center pointer-events-none z-20"
        >
          <Play className="w-4 h-4 sm:w-5 sm:h-5 text-white shrink-0" fill="white" />
        </span>
      )}
    </>
  );
}
