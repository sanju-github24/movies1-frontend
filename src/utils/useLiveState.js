import { useEffect, useState } from "react";

export const LIVE_EDGE_THRESHOLD_SEC = 4;
export const MIN_DVR_WINDOW_SEC = 30;
export const STALL_AUTO_SWITCH_SEC = 10;
export const CATCH_UP_TRIGGER_SEC = 10;
export const MANUAL_CHIP_LOCK_SEC = 30;
export const LIVE_PAUSE_STOP_LOAD_SEC = 30;
export const NO_DVR_RESUME_JUMP_SEC = 10;

export function formatLiveDelay(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  return `${m}:${String(rem).padStart(2, "0")}`;
}

export function getLiveEdgeTarget(video, engine) {
  const sk = video?.seekable;
  const hasSeekable = Boolean(sk && sk.length > 0);
  const seekEnd = hasSeekable ? sk.end(sk.length - 1) : 0;

  if (engine?.kind === "hls" && engine.inst) {
    const syncPos = Number(engine.inst.liveSyncPosition);
    if (Number.isFinite(syncPos) && syncPos > 0) return syncPos;
  }
  if (engine?.kind === "dash" && engine.inst && typeof engine.inst.seekRange === "function") {
    try {
      const range = engine.inst.seekRange();
      if (Number.isFinite(range?.end) && range.end > 0) {
        return Math.max(range.start || 0, range.end - 2);
      }
    } catch { /* ignore */ }
  }
  return hasSeekable ? Math.max(sk.start(0), seekEnd - 2) : 0;
}

export function computeLiveState({
  video = null,
  engine = null,
  engineIsLive = null,
  playlistEnded = false,
  scheduled = false,
  ended = false,
  stalled = false,
} = {}) {
  const sk = video?.seekable;
  let seekableStart = 0;
  let liveEdge = 0;

  if (engine?.kind === "dash" && engine.inst && typeof engine.inst.seekRange === "function") {
    try {
      const sr = engine.inst.seekRange();
      if (Number.isFinite(sr?.start) && Number.isFinite(sr?.end) && sr.end > sr.start) {
        seekableStart = sr.start;
        liveEdge = sr.end;
      }
    } catch { /* ignore */ }
  }

  if (liveEdge <= seekableStart && sk && sk.length > 0) {
    seekableStart = sk.start(0);
    liveEdge = sk.end(sk.length - 1);
  }

  const windowSeconds = Math.max(0, liveEdge - seekableStart);
  const durInf = video?.duration === Infinity;
  const detectedLive = Boolean(
    engineIsLive === true
    || (engine?.kind === "hls" && engine?.inst?.levels?.[engine.inst.currentLevel]?.details?.live)
    || (engine?.kind === "dash" && engine?.inst?.isLive?.())
    || durInf
  );
  const isLive = Boolean(!scheduled && !ended && !playlistEnded && (engineIsLive !== null ? engineIsLive : true) && (detectedLive || engineIsLive !== false));

  const hasDvr = Boolean(isLive && !ended && !playlistEnded && windowSeconds >= MIN_DVR_WINDOW_SEC);
  const cur = Number(video?.currentTime);
  const rawBehind = liveEdge > 0 && Number.isFinite(cur)
    ? Math.max(0, liveEdge - cur)
    : 0;

  // When HLS sits at its own liveSyncPosition (~4s behind written tip), clamp tiny offset cleanly
  const behindSeconds = hasDvr ? rawBehind : (rawBehind <= LIVE_EDGE_THRESHOLD_SEC ? 0 : rawBehind);
  const atLiveEdge = behindSeconds <= LIVE_EDGE_THRESHOLD_SEC;

  let status = "live";
  if (ended || playlistEnded) status = "ended";
  else if (scheduled) status = "scheduled";
  else if (stalled) status = "stalled";

  return {
    isLive,
    hasDvr,
    seekableStart,
    liveEdge,
    windowSeconds,
    behindSeconds,
    atLiveEdge,
    status,
  };
}

/**
 * Shared live-playback state hook backed by the active <video>, HLS/Shaka engine,
 * and stream lifecycle flags. All live controls and overlays read from this.
 */
export function useLiveState(videoRef, engineRef, options = {}) {
  const {
    engineIsLive = null,
    playlistEnded = false,
    scheduled = false,
    ended = false,
    stalled = false,
    sampleMs = 500,
  } = options;

  const [snap, setSnap] = useState(() => computeLiveState({
    video: videoRef?.current,
    engine: engineRef?.current,
    engineIsLive,
    playlistEnded,
    scheduled,
    ended,
    stalled,
  }));

  useEffect(() => {
    const refresh = () => {
      setSnap(computeLiveState({
        video: videoRef?.current,
        engine: engineRef?.current,
        engineIsLive,
        playlistEnded,
        scheduled,
        ended,
        stalled,
      }));
    };
    refresh();
    const timer = setInterval(refresh, sampleMs);
    const v = videoRef?.current;
    v?.addEventListener("timeupdate", refresh);
    v?.addEventListener("seeked", refresh);
    v?.addEventListener("durationchange", refresh);
    return () => {
      clearInterval(timer);
      v?.removeEventListener("timeupdate", refresh);
      v?.removeEventListener("seeked", refresh);
      v?.removeEventListener("durationchange", refresh);
    };
  }, [videoRef, engineRef, engineIsLive, playlistEnded, scheduled, ended, stalled, sampleMs]);

  return snap;
}
