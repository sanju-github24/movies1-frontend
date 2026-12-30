// Non-blocking parallel range prefetcher for direct MKV/MP4 playback via stream.1anchormovies.*.
// Cache HITs serve in ~1ms from RAM; Cache MISSes stream bytes immediately (zero buffering stall)
// while prefetching the next chunks and tail Matroska Cues concurrently in the background.

const CHUNK_BYTES = 1 * 1024 * 1024; // 1 MiB aligned chunks (fast first byte + crisp seeks)
const PREFETCH_AHEAD = 3;            // keep next 3 MiB pre-fetched over parallel Drive sockets
const MAX_CACHED_CHUNKS = 32;        // ~32 MiB rolling RAM cap

const chunkCache = new Map();        // key -> { buf, chunkStart, total, contentType }
const inflight = new Map();          // key -> Promise
const latestUrlForFile = new Map();  // fileKey -> latest signed URL

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

function isAcceleratedStream(url) {
  return /^stream\.1anchormovies\.(?:buzz|live)$/i.test(url.hostname)
    && /^\/(?:b2\/)?(?:drive|downloads)\//.test(url.pathname);
}

function touchCache(key, val) {
  if (chunkCache.has(key)) chunkCache.delete(key);
  chunkCache.set(key, val);
  while (chunkCache.size > MAX_CACHED_CHUNKS) {
    const oldest = chunkCache.keys().next().value;
    chunkCache.delete(oldest);
  }
}

function parseContentRange(cr, fallbackStart, fallbackLen) {
  const m = String(cr || "").match(/^bytes\s+(\d+)-(\d+)\/(\d+|\*)/i);
  const actualStart = m ? Number(m[1]) : fallbackStart;
  const actualEnd = m ? Number(m[2]) : (actualStart + Math.max(0, fallbackLen - 1));
  const total = m && m[3] !== "*" ? Number(m[3]) : (actualEnd + 1);
  return { actualStart, actualEnd, total };
}

async function prefetchChunk(fileKey, idx) {
  const key = `${fileKey}:${idx}`;
  const hit = chunkCache.get(key);
  if (hit) {
    touchCache(key, hit);
    return hit;
  }
  if (inflight.has(key)) return inflight.get(key);

  const fetchUrl = latestUrlForFile.get(fileKey);
  if (!fetchUrl) return null;

  const start = idx * CHUNK_BYTES;
  const end = start + CHUNK_BYTES - 1;
  const p = (async () => {
    const res = await fetch(fetchUrl, {
      method: "GET",
      mode: "cors",
      headers: { Range: `bytes=${start}-${end}` },
    });
    if (!res.ok && res.status !== 206) return null;
    const buf = await res.arrayBuffer();
    const { actualStart, total } = parseContentRange(res.headers.get("content-range"), start, buf.byteLength);
    const entry = {
      buf,
      chunkStart: actualStart,
      total,
      contentType: res.headers.get("content-type") || "video/x-matroska",
    };
    if (buf.byteLength > 0) touchCache(key, entry);
    return entry;
  })().catch(() => null).finally(() => inflight.delete(key));

  inflight.set(key, p);
  return p;
}

function schedulePrefetch(fileKey, idx, total) {
  if (!total || total <= CHUNK_BYTES) return;
  const maxIdx = Math.floor((total - 1) / CHUNK_BYTES);
  for (let i = 1; i <= PREFETCH_AHEAD; i++) {
    if (idx + i <= maxIdx) prefetchChunk(fileKey, idx + i);
  }
  // Pre-fetch tail chunks containing Matroska Cues seek index when starting chunk 0
  if (idx === 0 && maxIdx > PREFETCH_AHEAD) {
    prefetchChunk(fileKey, maxIdx);
    if (maxIdx - 1 > PREFETCH_AHEAD) prefetchChunk(fileKey, maxIdx - 1);
  }
}

function makeRangeResponse(body, start, outEnd, total, contentType, byteLength) {
  return new Response(body, {
    status: 206,
    statusText: "Partial Content",
    headers: {
      "Content-Type": contentType || "video/x-matroska",
      "Content-Length": String(byteLength),
      "Content-Range": `bytes ${start}-${outEnd}/${total}`,
      "Accept-Ranges": "bytes",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Expose-Headers": "Content-Length, Content-Range, Accept-Ranges",
      "Cache-Control": "no-store",
    },
  });
}

async function handleRangeRequest(request, url) {
  const rangeHdr = request.headers.get("range") || "";
  const m = rangeHdr.match(/^bytes=(\d+)-(\d*)$/i);
  if (!m) return fetch(request);

  const start = Number(m[1]);
  const reqEnd = m[2] ? Number(m[2]) : null;
  if (!Number.isFinite(start) || start < 0 || (reqEnd !== null && reqEnd < start)) {
    return fetch(request);
  }

  const fileKey = `${url.origin}${url.pathname}`;
  latestUrlForFile.set(fileKey, url.toString());

  const chunkIdx = Math.floor(start / CHUNK_BYTES);
  const cacheKey = `${fileKey}:${chunkIdx}`;

  // 1) Fast path: serve from RAM immediately and kick next read-ahead chunks
  const hit = chunkCache.get(cacheKey);
  if (hit && start >= hit.chunkStart && start < hit.chunkStart + hit.buf.byteLength) {
    touchCache(cacheKey, hit);
    schedulePrefetch(fileKey, chunkIdx, hit.total);
    const offset = start - hit.chunkStart;
    const chunkActualEnd = hit.chunkStart + hit.buf.byteLength - 1;
    const outEnd = reqEnd !== null ? Math.min(reqEnd, chunkActualEnd) : chunkActualEnd;
    const slice = hit.buf.slice(offset, outEnd - hit.chunkStart + 1);
    return makeRangeResponse(slice, start, outEnd, hit.total, hit.contentType, slice.byteLength);
  }

  // 2) Streaming miss: stream a bounded slice progressively without buffering first,
  // while simultaneously prefetching ahead + tail Cues in background.
  const chunkStart = chunkIdx * CHUNK_BYTES;
  const chunkEndLimit = chunkStart + CHUNK_BYTES - 1;
  const fetchEnd = reqEnd !== null ? Math.min(reqEnd, chunkEndLimit) : chunkEndLimit;

  try {
    const up = await fetch(url.toString(), {
      method: "GET",
      mode: "cors",
      headers: { Range: `bytes=${start}-${fetchEnd}` },
      signal: request.signal,
    });
    if (!up.ok && up.status !== 206) return up;

    const cr = up.headers.get("content-range") || "";
    const parsed = parseContentRange(cr, start, Number(up.headers.get("content-length")) || 0);
    const total = parsed.total;
    const cType = up.headers.get("content-type") || "video/x-matroska";

    schedulePrefetch(fileKey, chunkIdx, total);
    // If a small pre-warm (e.g. bytes=0-262143) triggered chunk 0, also warm full chunk 0
    if (chunkIdx === 0 && fetchEnd < chunkEndLimit) prefetchChunk(fileKey, 0);

    // Only cache when response covers the full aligned chunk (not a tiny sub-probe)
    const coversFullChunk = start === chunkStart && (parsed.actualEnd >= chunkEndLimit || (total > 0 && parsed.actualEnd >= total - 1));
    if (up.body && coversFullChunk && up.status === 206) {
      const [clientBody, cacheBody] = up.body.tee();
      new Response(cacheBody).arrayBuffer().then((buf) => {
        if (buf.byteLength > 0) {
          touchCache(cacheKey, { buf, chunkStart, total, contentType: cType });
        }
      }).catch(() => {});
      return makeRangeResponse(
        clientBody,
        parsed.actualStart,
        parsed.actualEnd,
        total,
        cType,
        up.headers.get("content-length") || String(parsed.actualEnd - parsed.actualStart + 1)
      );
    }

    return makeRangeResponse(
      up.body,
      parsed.actualStart,
      parsed.actualEnd,
      total,
      cType,
      up.headers.get("content-length") || String(parsed.actualEnd - parsed.actualStart + 1)
    );
  } catch {
    return fetch(request);
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || !req.headers.has("range")) return;
  let url;
  try { url = new URL(req.url); } catch { return; }
  if (!isAcceleratedStream(url)) return;
  event.respondWith(handleRangeRequest(req, url));
});
