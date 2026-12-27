/**
 * Compute persistent MSE-safe HLS buffer parameters for a playback session.
 * - Keeps a lean watched back-buffer (15-25s) so MSE SourceBuffer memory never hits
 *   Chrome/Android WebView QuotaExceededError after ~20 minutes of playback.
 * - Gives worker/proxy-offloaded HLS (e.g. HDPlay4u, BingR) a deep ahead buffer (75-300s)
 *   instead of starving at 20s, so upstream CDN hiccups never interrupt playback.
 */
export const computeBufferProfile = ({ proxied = false, smallScreen = false, saveData = false } = {}) => {
  if (saveData) {
    return {
      tier: "saveData",
      maxBufLen: 20,
      maxMaxBufLen: 45,
      maxBufSizeMb: 24,
      backBufferLength: 10,
    };
  }
  if (proxied) {
    return smallScreen
      ? { tier: "proxied", maxBufLen: 75, maxMaxBufLen: 150, maxBufSizeMb: 85, backBufferLength: 15 }
      : { tier: "proxied", maxBufLen: 150, maxMaxBufLen: 300, maxBufSizeMb: 150, backBufferLength: 25 };
  }
  return smallScreen
    ? { tier: "direct", maxBufLen: 120, maxMaxBufLen: 240, maxBufSizeMb: 110, backBufferLength: 15 }
    : { tier: "direct", maxBufLen: 240, maxMaxBufLen: 480, maxBufSizeMb: 190, backBufferLength: 25 };
};

/**
 * Cap Auto ABR at 720p on small screens or on HDPlay4u streams (whose upstream CDN
 * currently throttles around 1-2 Mbps); users can still manually select 1080p/4K.
 */
export const shouldCapAutoQuality720 = ({ src = "", smallScreen = false } = {}) =>
  Boolean(smallScreen || /\/api\/hdplay4u\//i.test(src || ""));

/**
 * Determine how many seconds of media remain buffered continuously ahead of `currentTime`.
 */
export const getBufferAheadSeconds = (buffered, currentTime) => {
  if (!buffered || !buffered.length) return 0;
  const t = Number(currentTime) || 0;
  for (let i = 0; i < buffered.length; i += 1) {
    const start = buffered.start(i);
    const end = buffered.end(i);
    if (t >= start - 0.5 && t <= end + 0.25) {
      return Math.max(0, end - t);
    }
  }
  return 0;
};

/**
 * Return true when an active VOD playback loop has stopped preloading ahead and should be revived.
 */
export const shouldRevivePreload = ({
  paused = false,
  seeking = false,
  ended = false,
  loadStopped = false,
  fragInFlight = false,
  currentTime = 0,
  duration = 0,
  bufferAhead = 0,
  minAheadSeconds = 18,
} = {}) => {
  if (paused || seeking || ended || loadStopped || fragInFlight) return false;
  const rem = Number.isFinite(duration) && duration > 0 ? duration - currentTime : Infinity;
  if (rem <= 25) return false;
  return bufferAhead < minAheadSeconds;
};
