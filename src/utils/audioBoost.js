export const AUDIO_BOOST_LEVELS = [1, 1.5, 2, 2.5, 3];

/**
 * Clamp and normalize a stored or user-selected audio boost multiplier (1x..3x).
 */
export const clampAudioBoost = (value) => {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 1) return 1;
  if (n >= 3) return 3;
  // Snap cleanly to half-step presets so UI state and gain stay consistent.
  return Math.round(n * 2) / 2;
};

/**
 * Cycle through quick boost presets for single-tap volume bar toggle:
 * 1x (Off) -> 1.5x -> 2x -> 3x -> 1x.
 */
export const nextAudioBoostLevel = (current) => {
  const norm = clampAudioBoost(current);
  const cycle = [1, 1.5, 2, 3];
  const idx = cycle.indexOf(norm);
  if (idx === -1) return norm >= 3 ? 1 : 3;
  return cycle[(idx + 1) % cycle.length];
};

/**
 * Human-readable badge/label for an audio boost gain value.
 */
export const formatAudioBoostLabel = (gain, { short = false } = {}) => {
  const norm = clampAudioBoost(gain);
  if (norm <= 1) return short ? "Boost" : "100%";
  return `${Math.round(norm * 100)}%`;
};

/**
 * Determine whether Web Audio `createMediaElementSource` can read audio frames
 * without CORS silencing (`blob:` MSE streams or same-origin URLs).
 */
export const canUseWebAudioDirectly = (currentSrc, pageOrigin) => {
  if (!currentSrc || typeof currentSrc !== "string") return false;
  if (currentSrc.startsWith("blob:") || currentSrc.startsWith("data:")) return true;
  if (!pageOrigin) return false;
  try {
    return new URL(currentSrc, pageOrigin).origin === pageOrigin;
  } catch {
    return false;
  }
};
