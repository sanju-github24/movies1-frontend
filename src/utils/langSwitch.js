/**
 * Picks a safe small forward jump when switching HLS audio tracks leaves a brief
 * MSE DTS discontinuity gap right at `currentTime`.
 */
export function pickAudioGapNudge(buffered, currentTime) {
  if (!buffered || !Number.isFinite(currentTime) || !buffered.length) return null;
  for (let i = 0; i < buffered.length; i++) {
    const start = buffered.start(i);
    const end = buffered.end(i);
    if (start <= currentTime + 0.05 && end > currentTime + 0.35) {
      return null; // Already comfortably inside a buffered range.
    }
  }
  for (let i = 0; i < buffered.length; i++) {
    const start = buffered.start(i);
    const end = buffered.end(i);
    if (start > currentTime + 0.05 && start <= currentTime + 2.5 && end > start + 0.25) {
      return Number((start + 0.04).toFixed(3));
    }
  }
  return null;
}

/**
 * Returns up to `max` alternative HLS playlist URLs to pre-warm so switching
 * languages (solo or in Watch Party) starts from hot cache. Never pre-fetches
 * full binary downloads like MKVs or MP4s.
 */
export function collectWarmableLangUrls(versions = [], activeUrl = "", max = 4) {
  if (!Array.isArray(versions) || !versions.length) return [];
  const out = [];
  const seen = new Set(activeUrl ? [activeUrl] : []);
  for (const v of versions) {
    const u = v?.url;
    if (!u || typeof u !== "string" || seen.has(u)) continue;
    if (!/\.m3u8(?:[?#]|$)|\/api\/(?:hdplay4u\/(?:proxy|master|playlist)|hls-proxy)/i.test(u)) continue;
    seen.add(u);
    out.push(u);
    if (out.length >= max) break;
  }
  return out;
}
