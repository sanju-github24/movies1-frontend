export const QUALITY_PREF_KEY = "preferred_video_quality_v2";

/**
 * Normalize a stored or user-chosen quality preference.
 * Defaults to "auto" (fast start + smooth ABR climb as playing), or a numeric
 * height (e.g. 1080, 720, 480) when manually chosen by the user.
 */
export function normalizeQualityPref(raw) {
  if (!raw || raw === "auto" || raw === "highest" || raw === "best") return "auto";
  const num = Number(String(raw).replace(/p$/i, "").trim());
  if (Number.isFinite(num) && num >= 144 && num <= 4320) return num;
  return "auto";
}

export function getSavedQualityPref() {
  try {
    return normalizeQualityPref(localStorage.getItem(QUALITY_PREF_KEY) || "auto");
  } catch {
    return "auto";
  }
}

export function saveQualityPref(pref) {
  const norm = normalizeQualityPref(pref);
  try {
    localStorage.setItem(QUALITY_PREF_KEY, String(norm));
  } catch { /* ignore storage errors */ }
  return norm;
}

/**
 * Check whether browser MSE can cleanly decode a level's video codec (e.g. skip
 * hvc1/HEVC on browsers lacking hardware HEVC support).
 */
export function canPlayVideoCodec(videoCodec, { isTypeSupported } = {}) {
  if (!videoCodec) return true;
  const checker = typeof isTypeSupported === "function"
    ? isTypeSupported
    : (typeof MediaSource !== "undefined" && typeof MediaSource.isTypeSupported === "function"
      ? (mime) => MediaSource.isTypeSupported(mime)
      : null);
  if (!checker) return true;
  try {
    return Boolean(checker(`video/mp4; codecs="${videoCodec}"`));
  } catch {
    return true;
  }
}

/**
 * Sort HLS manifest levels highest resolution first, then highest bitrate.
 */
export function rankHlsLevels(levels, { isTypeSupported } = {}) {
  if (!Array.isArray(levels) || !levels.length) return [];
  const all = levels.map((l, index) => ({
    index,
    height: Number(l?.height) || 0,
    bitrate: Number(l?.bitrate) || 0,
    videoCodec: l?.videoCodec || l?.attrs?.CODECS || "",
  }));
  const supported = all.filter((l) => canPlayVideoCodec(l.videoCodec, { isTypeSupported }));
  const pool = supported.length ? supported : all;
  return pool.sort((a, b) => (b.height - a.height) || (b.bitrate - a.bitrate));
}

/**
 * Pick the HLS level index matching the user's saved manual quality preference.
 * Returns -1 when adaptive ABR ("auto", the default) should start fast and climb.
 */
export function pickPreferredLevelIndex(levels, pref = "auto", { saveData = false, isTypeSupported } = {}) {
  const ranked = rankHlsLevels(levels, { isTypeSupported });
  if (!ranked.length) return -1;

  const norm = normalizeQualityPref(pref);
  if (norm === "auto") return -1;
  void saveData;

  const exact = ranked.find((x) => x.height === norm);
  if (exact) return exact.index;

  const belowOrEqual = ranked.find((x) => x.height > 0 && x.height <= norm);
  if (belowOrEqual) return belowOrEqual.index;

  return ranked[ranked.length - 1].index;
}

/**
 * Pick the matching stream entry from multi-URL `streamQualities` when the user
 * manually picked a resolution; returns null in "auto" mode so the default loads untouched.
 */
export function pickPreferredStreamVersion(streamQualities, pref = "auto") {
  if (!Array.isArray(streamQualities) || !streamQualities.length) return null;
  const norm = normalizeQualityPref(pref);
  if (norm === "auto" || typeof norm !== "number") return null;

  const ranked = [...streamQualities].sort((a, b) => (Number(b?.height) || 0) - (Number(a?.height) || 0));
  const exact = ranked.find((v) => Number(v?.height) === norm);
  if (exact) return exact;

  const belowOrEqual = ranked.find((v) => Number(v?.height) > 0 && Number(v?.height) <= norm);
  if (belowOrEqual) return belowOrEqual;

  return ranked[ranked.length - 1];
}

/**
 * Compute a small forward nudge target when switching HLS audio tracks in
 * high quality leaves a tiny DTS alignment gap right after `currentTime`.
 * Accepts TimeRanges-like `{ length, start(i), end(i) }` or array of `[start, end]`.
 */
export function pickAudioSwitchRecoveryTime(buffered, currentTime) {
  const t = Number(currentTime) || 0;
  if (!buffered) return null;

  const ranges = [];
  if (Array.isArray(buffered)) {
    for (const r of buffered) {
      if (Array.isArray(r) && r.length >= 2) ranges.push([Number(r[0]), Number(r[1])]);
    }
  } else if (typeof buffered.length === "number") {
    for (let i = 0; i < buffered.length; i++) {
      ranges.push([buffered.start(i), buffered.end(i)]);
    }
  }

  for (const [start, end] of ranges) {
    if (start <= t + 0.02 && end > t + 0.25) return null; // already covered continuously
  }
  for (const [start, end] of ranges) {
    if (start > t && start <= t + 1.5 && end > start + 0.15) {
      return Math.round((start + 0.05) * 1000) / 1000;
    }
  }
  return null;
}
