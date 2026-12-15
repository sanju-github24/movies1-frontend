import React, { useEffect, useState } from "react";

const CF_IMG_PROXY = "https://jtv-proxy.sanjusanjay0444.workers.dev/";
const PROXY_HOST_RE = /(?:^|\.)(?:phncdn\.com|xhmediacdn\.com|pornhao\.com|downloaddirect\.xyz|pornhub\.com|pornhub\.org|xhamster\.com|dropmms\.com|dropmms\.net|imagehaha\.com|imagetwist\.com)$/i;

const prefetchedUrls = new Set();

export function fastPosterUrl(rawUrl) {
  const s = String(rawUrl || "").trim();
  if (!s) return "";
  if (s.startsWith("/") || s.startsWith("data:") || s.startsWith(CF_IMG_PROXY)) return s;
  try {
    const u = new URL(s);
    if (PROXY_HOST_RE.test(u.hostname)) {
      return `${CF_IMG_PROXY}?url=${encodeURIComponent(s)}`;
    }
  } catch {
    // ignore malformed URL
  }
  return s;
}

export function prefetchPosterBatch(urls, limit = 20) {
  if (typeof window === "undefined" || !Array.isArray(urls)) return;
  let queued = 0;
  for (const raw of urls) {
    if (queued >= limit) break;
    const proxied = fastPosterUrl(raw);
    if (!proxied || prefetchedUrls.has(proxied)) continue;
    prefetchedUrls.add(proxied);
    if (prefetchedUrls.size > 600) {
      prefetchedUrls.delete(prefetchedUrls.values().next().value);
    }
    const img = new Image();
    img.referrerPolicy = "no-referrer";
    img.decoding = "async";
    img.src = proxied;
    queued++;
  }
}

export default function FastPosterImg({
  src,
  alt = "",
  className = "",
  priority = false,
  fallback = null,
}) {
  const proxiedSrc = fastPosterUrl(src);
  const [imgSrc, setImgSrc] = useState(proxiedSrc);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setImgSrc(proxiedSrc);
    setLoaded(false);
    setFailed(!proxiedSrc);
  }, [proxiedSrc]);

  if (!src || failed) {
    return fallback;
  }

  return (
    <>
      {!loaded && (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-br from-white/[0.06] via-white/[0.03] to-white/[0.01] animate-pulse"
        />
      )}
      <img
        src={imgSrc}
        alt={alt}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        decoding="async"
        referrerPolicy="no-referrer"
        className={`${className} transition-opacity duration-200 ${loaded ? "opacity-100" : "opacity-0"}`}
        onLoad={() => setLoaded(true)}
        onError={() => {
          if (imgSrc !== src && src) {
            setImgSrc(src);
          } else {
            setFailed(true);
          }
        }}
      />
    </>
  );
}
