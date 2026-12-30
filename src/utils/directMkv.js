// Helpers for fast, zero-VPS-bandwidth playback of direct raw .mkv/.mp4 links
// (especially https://dl.1anchormovies.buzz/d/... -> https://stream.1anchormovies.buzz/drive/...).

const preconnectedOrigins = new Set();
const resolvedRedirectCache = new Map();
const warmedDirectUrls = new Set();
const RESOLVE_CACHE_TTL_MS = 30 * 60_000;
let swRegPromise = null;

/**
 * Registers the parallel MKV range prefetcher service worker on supported
 * origins so Chrome/WebView reads stream.1anchormovies.* Drive MKVs over 4
 * parallel connections instead of a single throttled Google Drive socket.
 */
export function ensureMkvPrefetchWorker(waitMs = 600) {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return Promise.resolve(false);
  }
  if (navigator.serviceWorker.controller) return Promise.resolve(true);
  if (!swRegPromise) {
    swRegPromise = navigator.serviceWorker
      .register("/mkv-prefetch-sw.js", { scope: "/" })
      .then((reg) => {
        if (navigator.serviceWorker.controller) return true;
        return new Promise((resolve) => {
          let done = false;
          const finish = (ok) => { if (!done) { done = true; resolve(ok); } };
          navigator.serviceWorker.addEventListener("controllerchange", () => finish(true), { once: true });
          const worker = reg.installing || reg.waiting;
          if (worker) {
            worker.addEventListener("statechange", () => {
              if (worker.state === "activated") finish(Boolean(navigator.serviceWorker.controller));
            });
          }
          setTimeout(() => finish(Boolean(navigator.serviceWorker.controller)), 1500);
        });
      })
      .catch(() => false);
  }
  if (waitMs <= 0) return swRegPromise;
  return Promise.race([
    swRegPromise,
    new Promise((resolve) => setTimeout(() => resolve(Boolean(navigator.serviceWorker.controller)), waitMs)),
  ]);
}

export function isDirectMediaUrl(url) {
  if (!url || typeof url !== "string") return false;
  const s = url.trim();
  if (!/^https?:/i.test(s)) return false;
  try {
    const parsed = new URL(s);
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase();
    if (/\.(m3u8|mkv|mp4|m4v|webm)$/.test(path)) return true;
    if (/(^|\.)1anchormovies\.(buzz|live)$/.test(host)) return true;
    return false;
  } catch {
    return /\.(m3u8|mkv|mp4|m4v|webm)(\?|$)/i.test(s);
  }
}

export function isRedirectorDirectUrl(url) {
  if (!url || typeof url !== "string") return false;
  try {
    const parsed = new URL(url.trim());
    const host = parsed.hostname.toLowerCase();
    // Resolve dl.1anchormovies.*/d/... redirects AND refresh timed stream.1anchormovies.* links
    // or /api/permanent/... links so stored Drive/R2 URLs never expire.
    if (/^dl\.1anchormovies\.(buzz|live)$/i.test(host) && parsed.pathname.startsWith("/d/")) return true;
    if (/^stream\.1anchormovies\.(buzz|live)$/i.test(host) && /^\/(?:b2\/)?(?:drive|downloads)\//.test(parsed.pathname)) return true;
    if (parsed.pathname.startsWith("/api/permanent/")) return true;
    return false;
  } catch {
    return false;
  }
}

export function isCorsMediaHost(url) {
  if (!url || typeof url !== "string") return false;
  try {
    const host = new URL(url.trim()).hostname.toLowerCase();
    return (
      /^stream\.1anchormovies\.(buzz|live)$/.test(host)
      || /\.r2\.dev$/.test(host)
      || /\.workers\.dev$/.test(host)
      || /\.cloudflarestorage\.com$/.test(host)
      || (typeof window !== "undefined" && host === window.location.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

/**
 * Only probe track metadata via the download relay for hosts where multi-audio
 * MKVs are split across tracks and the relay allows the host. Single-language
 * Drive/direct files (or dl/stream.1anchormovies.*) start immediately instead.
 */
export function canRelayProbeMkv(url) {
  if (!url || typeof url !== "string") return false;
  try {
    const parsed = new URL(url.trim());
    const host = parsed.hostname.toLowerCase();
    if (/(^|\.)1anchormovies\.(buzz|live)$/.test(host)) return false;
    return /\.mkv$/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

export function preconnectMediaOrigin(url) {
  if (typeof document === "undefined" || !url) return;
  const origins = [];
  try {
    const u = new URL(url, window.location.href);
    if (u.protocol === "http:" || u.protocol === "https:") origins.push(u.origin);
    if (/^dl\.1anchormovies\.(buzz|live)$/i.test(u.hostname)) {
      const tld = u.hostname.endsWith(".live") ? "live" : "buzz";
      origins.push(`https://stream.1anchormovies.${tld}`);
    }
  } catch {
    return;
  }
  for (const origin of origins) {
    if (!origin || preconnectedOrigins.has(origin)) continue;
    preconnectedOrigins.add(origin);
    try {
      const link = document.createElement("link");
      link.rel = "preconnect";
      link.href = origin;
      link.crossOrigin = "anonymous";
      document.head.appendChild(link);
    } catch { /* ignore DOM errors in non-DOM envs */ }
  }
}

/**
 * Resolves a redirector URL (like dl.1anchormovies.buzz/d/...) to its final
 * Cloudflare CDN stream URL using backend /api/resolve-direct (reads only the
 * 302 Location header — 0 video bytes touch the VPS). Always falls back cleanly
 * to the original URL so playback never fails if resolution times out.
 */
export async function resolveDirectMediaUrl(url, backendUrl) {
  const clean = String(url || "").trim();
  if (!clean) return clean;
  preconnectMediaOrigin(clean);
  if (!isRedirectorDirectUrl(clean) || !backendUrl) return clean;

  const cached = resolvedRedirectCache.get(clean);
  if (cached) {
    if (cached.url && Date.now() - cached.at < RESOLVE_CACHE_TTL_MS) return cached.url;
    if (cached.promise) return cached.promise;
  }

  const req = fetch(`${backendUrl.replace(/\/$/, "")}/api/resolve-direct?url=${encodeURIComponent(clean)}`, {
    signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(2500) : undefined,
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      const target = data?.success && data?.url && /^https:\/\//i.test(data.url) ? data.url : clean;
      if (target !== clean) {
        preconnectMediaOrigin(target);
        resolvedRedirectCache.set(clean, { url: target, at: Date.now() });
      } else {
        resolvedRedirectCache.delete(clean);
      }
      return target;
    })
    .catch(() => {
      resolvedRedirectCache.delete(clean);
      return clean;
    });

  resolvedRedirectCache.set(clean, { promise: req, at: Date.now() });
  return req;
}

/**
 * Silently warms the edge worker isolate, Drive token, and initial MKV header
 * byte range once per session before Play is clicked (never touches VPS).
 */
export function warmDirectMediaRange(url) {
  const clean = String(url || "").trim();
  if (!clean || !isCorsMediaHost(clean) || /\.m3u8(\?|$)/i.test(clean)) return;
  if (warmedDirectUrls.has(clean)) return;
  warmedDirectUrls.add(clean);
  preconnectMediaOrigin(clean);
  ensureMkvPrefetchWorker(500).then(() => {
    try {
      fetch(clean, {
        method: "GET",
        mode: "cors",
        headers: { Range: "bytes=0-262143" },
        signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
      }).catch(() => {});
    } catch { /* ignore */ }
  });
}
