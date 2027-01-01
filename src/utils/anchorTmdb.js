/**
 * AnchorHD for titles we do not host.
 *
 * The StreamX player (m3u8-player) has long resolved a TMDB id into an HLS
 * stream: our own CDN first, then FilmU's sources. This is that same chain,
 * ported here so the result plays in OUR VideoPlayer — which reads the audio
 * languages, qualities and subtitles straight out of the master playlist —
 * instead of inside someone else's iframe.
 *
 * Third-party CDNs answer by Referer, which a browser cannot set, so their
 * streams go through the StreamX worker: it fetches with the right Referer,
 * rewrites every playlist URI (variants, audio tracks, subtitles, segments)
 * back through itself, and sends CORS — which is what hls.js needs.
 */

const WORKER = "https://jtv-proxy.sanjusanjay0444.workers.dev/";
const FILMU_REF = "https://embed.filmu.in/";

const viaWorker = (url, { ref = "", ua = "" } = {}) =>
  WORKER + "?url=" + encodeURIComponent(url)
  + (ref ? "&ref=" + encodeURIComponent(ref) : "")
  + (ua ? "&ua=" + encodeURIComponent(ua) : "");

import { isTamilOnlyTitle } from "./tamilOnly.js";
import { isApkClient, applyApkServerOrder, applyBrowserServerOrder, filterPinnedKeysForClient } from "./streamOrder.js";

export { isTamilOnlyTitle, isApkClient, applyApkServerOrder, applyBrowserServerOrder, filterPinnedKeysForClient };

const MOVIESDA_CACHE_TTL_MS = 45 * 60_000;
const moviesdaMemCache = new Map();
const moviesdaInFlight = new Map();

export async function resolveMoviesdaCached({ title = "", year = "", original = "", languages = [], type = "movie", season = 1, episode = 1, backendUrl = "", purpose = "play" } = {}) {
  if (!backendUrl || !title || !isTamilOnlyTitle({ original, languages })) return null;
  if (purpose !== "download" && !(await getMoviesdaTamilOnly(backendUrl))) return null;
  const tv = type === "tv";
  const normKey = `anchor_moviesda_v1:${tv ? `tv:${season}x${episode}` : "m"}:${String(title).trim().toLowerCase()}:${String(year || "").slice(0, 4)}`;

  const mem = moviesdaMemCache.get(normKey);
  if (mem && Date.now() - mem.at < MOVIESDA_CACHE_TTL_MS) return mem.data;

  try {
    if (typeof sessionStorage !== "undefined") {
      const raw = sessionStorage.getItem(normKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.data && Date.now() - Number(parsed.at || 0) < MOVIESDA_CACHE_TTL_MS) {
          moviesdaMemCache.set(normKey, { at: parsed.at, data: parsed.data });
          return parsed.data;
        }
      }
    }
  } catch { /* ignore storage errors */ }

  if (moviesdaInFlight.has(normKey)) return moviesdaInFlight.get(normKey);

  const qs = new URLSearchParams({
    title,
    ...(year ? { year: String(year) } : {}),
    ...(original ? { original: String(original) } : {}),
    ...(languages?.length ? { languages: Array.isArray(languages) ? languages.join(",") : String(languages) } : {}),
    ...(purpose === "download" ? { purpose: "download" } : {}),
    type: tv ? "tv" : "movie",
    ...(tv ? { season: String(season || 1), episode: String(episode || 1) } : {}),
  });

  const p = getJson(`${backendUrl}/api/moviesda/resolve?${qs}`, 25000)
    .then((d) => {
      if (d?.streams?.length) {
        const now = Date.now();
        moviesdaMemCache.set(normKey, { at: now, data: d });
        try {
          if (typeof sessionStorage !== "undefined") {
            sessionStorage.setItem(normKey, JSON.stringify({ at: now, data: d }));
          }
        } catch { /* ignore storage quota */ }
      }
      return d;
    })
    .finally(() => moviesdaInFlight.delete(normKey));

  moviesdaInFlight.set(normKey, p);
  return p;
}

const getJson = async (url, ms) => {
  const r = await fetch(url, { cache: "no-store", ...(ms ? { signal: AbortSignal.timeout(ms) } : {}) });
  if (!r.ok) return null;
  return r.json();
};

/* FilmU's scrapers take their time — a cold scrape can run well past ten
   seconds, and FilmU's own page gives each one thirty. Cutting them short is
   how a title FilmU plays came back as "nothing found" here. */
const SCRAPE_TIMEOUT = 30000;

/* One of FilmU's extractors: /scrape/<Extractor>/<movie|tv>/<imdb id or
   tmdb<id>>, asked exactly as FilmU's page asks it. The real title and year
   matter — sent as "Stream" with no year, VidRock found nothing for titles it
   does have. Each source names the Referer its own CDN wants. */
const scrape = (extractor, { tmdbId, imdbId, type, season, episode, title, year }, keep = () => true) => async () => {
  const q = new URLSearchParams({ tmdbId: String(tmdbId) });
  if (title) q.set("title", title);
  if (year) q.set("year", String(year));
  if (type === "tv") { q.set("season", String(season)); q.set("episode", String(episode)); }
  const path = `/scrape/${extractor}/${type === "tv" ? "tv" : "movie"}/${imdbId || `tmdb${tmdbId}`}?${q}`;
  const d = await getJson(viaWorker(`https://embed.filmu.in/api/proxy?path=${encodeURIComponent(path)}`, { ref: FILMU_REF }), SCRAPE_TIMEOUT);
  const hls = (d?.sources || []).filter((x) => x.url && (x.type === "m3u8" || x.url.includes(".m3u8")) && keep(x));
  return hls.map((x) => ({
    url: x.url,
    ref: x.headers?.Referer || x.headers?.referer || FILMU_REF,
    ua: x.headers?.["User-Agent"] || x.headers?.["user-agent"] || "",
    name: `FilmU • ${x.name || extractor}`,
  }));
};

/* Singularity first, and given the most patience: its masters carry the
   most audio languages of anything FilmU has, which is why FilmU's own page
   tries it first too.

   It is read the way FilmU reads it. Episodes can come back as { url,
   multilingual_url } — the multilingual one is the master with every
   language, and the one to play. Sources can be paths relative to the `i`
   base, with a "downloads/" prefix that the CDN does not serve.

   It is given a window before anyone else is used: a lot of titles are on
   FilmU and nowhere better, and a Singularity that has not answered yet —
   a 502, a dropped connection, an error while it is still getting a title
   ready — is asked again every few seconds until SINGULARITY_PATIENCE has
   passed. Only NO_MATCH ends that early: FilmU could not match the title at
   all, and waiting does not change it. A slow answer is waited for in full,
   the thirty seconds FilmU's own page allows. */
const SINGULARITY_PATIENCE = 10000;
const SINGULARITY_POLL = 2500;
const singularity = (o) => async () => {
  const api = o.type === "movie"
    ? `https://embed.filmu.in/api/singularity-movie?id=${encodeURIComponent(o.tmdbId)}`
    : `https://embed.filmu.in/api/singularity-tv?tmdb=${encodeURIComponent(o.tmdbId)}&s=${o.season}&e=${o.episode}`;
  const until = Date.now() + SINGULARITY_PATIENCE;
  let d = null;
  for (; ;) {
    try {
      const r = await fetch(viaWorker(api, { ref: FILMU_REF }), { cache: "no-store", signal: AbortSignal.timeout(SCRAPE_TIMEOUT) });
      d = r.ok ? await r.json().catch(() => null) : null;
      if (!r.ok && r.status < 500) return null;    // a 4xx will not change
    } catch { d = null; }                           // timed out or dropped
    if (d && !d.error) break;                       // an answer with a stream
    if (/NO_MATCH/i.test(d?.error || "")) return null;
    if (Date.now() + SINGULARITY_POLL > until) return null;
    await new Promise((res) => setTimeout(res, SINGULARITY_POLL));
  }
  const name = "FilmU • Singularity";
  if (d.url) return { url: d.multilingual && d.multilingual_url ? d.multilingual_url : d.url, ref: FILMU_REF, name };
  const base = String(d.i || d._base || "").replace(/\/$/, "");
  const abs = (u) => (/^https?:/i.test(u) ? u : `${base}/${String(u).replace(/^\/?(downloads\/)?/, "")}`);
  const list = (d.sources || []).filter((x) => x?.url).map((x) => ({ url: abs(x.url), ref: FILMU_REF, name }));
  if (!list.length && d.m3u8_path) list.push({ url: abs(d.m3u8_path), ref: FILMU_REF, name });
  return list.length ? list : null;
};

/* MoviBox, first after our own CDN: every language of a title as audio
   tracks of ONE HLS stream, built by our backend (/api/mbhls) from MoviBox's
   DASH. Each segment comes straight from MoviBox's CDN to the viewer — the
   playlists carry its CloudFront signature — so nothing heavy passes through
   our servers, and switching language does not reload. Versions cut
   differently (a shorter dub) come as their own stream, named by their
   languages so the player can still offer them. HEVC only: a browser that
   cannot decode it skips this and goes on to Singularity. */
/* Exactly the codec MoviBox's DASH carries — hev1, parameters in band.
   Safari and iPhones decode HEVC only as hvc1, so asking for either let them
   pick a stream they then failed on, and fall to a one-language source; now
   they take the per-language MP4s, every language still offered. */
/* iPhone, iPad and Safari answer yes for hev1 all the same, then play the
   sound over a black picture: Apple's decoder renders HEVC only as hvc1. So
   an Apple device is never offered an hev1 stream, whatever it says. Every
   iPhone browser is Safari underneath (CriOS, FxiOS…). */
const APPLE = () => {
  try {
    const ua = navigator.userAgent || "";
    return /iPhone|iPad|iPod/.test(ua)
      || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
      || (/Macintosh/.test(ua) && /AppleWebKit/.test(ua) && !/Chrome|Chromium|Edg|Firefox|OPR/.test(ua));
  } catch { return false; }
};
const HEVC_OK = () => {
  if (APPLE()) return false;
  try {
    const MS = globalThis.ManagedMediaSource || globalThis.MediaSource || null;   // iPhone has the managed one
    return !!MS && MS.isTypeSupported('video/mp4; codecs="hev1.1.6.L93.90"');
  } catch { return false; }
};
export const isMovieboxUrl = (u) => {
  if (!u) return false;
  const s = String(u);
  let decoded = s;
  try { decoded = decodeURIComponent(s); } catch { /* keep as-is */ }
  const check = (v) =>
    /\/api\/mbhls\//i.test(v)
    || /\/api\/movibox\b/i.test(v)
    || /hakunaymatata\.com/i.test(v)
    || /aoneroom\.com/i.test(v)
    || /movibox\./i.test(v)
    || /flonub\.com/i.test(v);
  return check(s) || (decoded !== s && check(decoded));
};

export const isNoticeUrl = (u) => {
  if (!u) return false;
  const s = String(u);
  /* Also decode the URL: worker-wrapped URLs carry the original inside an
     encoded query parameter (e.g. ?url=…%2Findex_405.m3u8…), and a plain
     regex on the outer string would miss it. */
  let decoded = s;
  try { decoded = decodeURIComponent(s); } catch { /* keep as-is */ }
  /* Only match clearly synthetic notice/piracy clip paths — NOT generic words
     like "trailer", "sample", "preview" that appear in legitimate movie URLs. */
  const check = (v) =>
    /index_4\d\d\.m3u8/i.test(v)
    || /flonub\.com/i.test(v)
    || /(?:\/notice\/|\/anti[_-]?piracy\/|\/interstitial\/|[?&]type=notice)/i.test(v)
    || /hls_mps\/[a-f0-9]{20,}\//i.test(v)
    || /55518dd33236404e200a606811ea4da4/i.test(v)
    || /(?:^|\.)aoneroom\.com\/other\//i.test(v)
    || (/macdn\.aoneroom\.com/i.test(v) && /\/other\//i.test(v))
    || /\/other\/\d{4}\/\d{2}\/\d{2}\/.*\.mp4/i.test(v);
  return check(s) || (decoded !== s && check(decoded));
};

/* Probes media (MP4/direct video) metadata offscreen to find real duration in seconds.
   Returns duration in seconds or null if timed out / metadata unavailable. */
export function probeMediaDuration(url, timeoutMs = 5000) {
  return new Promise((resolve) => {
    if (!url || typeof document === "undefined") return resolve(null);
    let done = false;
    const v = document.createElement("video");
    v.preload = "metadata";
    let timer = null;
    const finish = (val) => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      v.onloadedmetadata = null;
      v.ondurationchange = null;
      v.onerror = null;
      v.removeAttribute("src");
      v.load();
      resolve(val);
    };
    timer = setTimeout(() => finish(null), timeoutMs);
    const check = () => {
      const d = v.duration;
      if (Number.isFinite(d) && d > 0) finish(d);
    };
    v.onloadedmetadata = check;
    v.ondurationchange = check;
    v.onerror = () => finish(null);
    v.src = url;
  });
}

/* Validates whether a candidate stream URL is real and ≥ 30 seconds.
   Only used as a secondary gate for streams NOT already scored by manifestScore.
   - For M3U8 streams: re-runs manifestScore (which already ran in tmdbStreams, so
     avoid calling this on M3U8s that went through the normal scoring path).
   - For MP4/file: probeMediaDuration. Backend relay/CDN URLs return null (CORS),
     which we treat as "assume OK" — better to try and fail in the player than
     block a valid stream before it loads. */
export async function verifyStreamDuration(url) {
  if (!url) return { valid: false, reason: "empty_url", duration: 0 };
  if (isMovieboxUrl(url) && !_skipShortCache) return { valid: true, duration: null };
  if (isNoticeUrl(url)) return { valid: false, reason: "notice_url", duration: 0 };

  const isM3u8 = url.includes(".m3u8");
  if (isM3u8) {
    const score = await manifestScore(url);
    if (score < 0) return { valid: false, reason: "m3u8_unplayable_or_too_short", duration: 0 };
    return { valid: true, duration: null };
  }

  // MP4 or direct file — probe only if the URL is likely directly playable in the browser.
  // Backend relay/redirect URLs (api/*, ?u=*, ?url=*) cannot be probed due to CORS/redirect;
  // they return null and we allow them through rather than blocking valid streams.
  const dur = await probeMediaDuration(url, 5000);
  if (dur !== null) {
    // Only block very short clips (< 30s); 30–180s films are legitimate short films.
    if (dur < 30) return { valid: false, reason: "mp4_duration_under_30s", duration: dur };
    return { valid: true, duration: dur };
  }

  // Probe timed out or was blocked (CORS/redirect) — assume valid if not a notice URL
  return { valid: true, reason: "probe_timeout_assumed_ok", duration: null };
}

/* A dub MoviBox has only as an H.264 MP4 (The Raja Saab's Tamil, Kannada,
   Malayalam) comes as its own stream after it, offered in the language
   menu beside the stream's tracks; on a browser without HEVC every language
   comes that way. The MP4s too play straight off MoviBox's CDN. */
const absSubtitles = (subs, backendUrl) => (Array.isArray(subs) ? subs : [])
  .filter((s) => s?.url)
  .map((s) => ({
    ...s,
    url: /^https?:\/\//i.test(s.url) ? s.url : `${backendUrl}${s.url.startsWith("/") ? "" : "/"}${s.url}`,
  }));

const moviboxHls = (o) => async () => {
  if (!o.backendUrl || !o.tmdbId) return null;
  const skipShort = await getMovieboxSkipShort(o.backendUrl);
  const hevc = HEVC_OK();
  const tv = o.type === "tv";
  const qs = new URLSearchParams({
    tmdb: String(o.tmdbId), type: tv ? "tv" : "movie",
    ...(tv ? { se: String(o.season), ep: String(o.episode) } : {}),
    ...(o.refresh ? { refresh: "1" } : {}),
  });
  const d = await getJson(`${o.backendUrl}/api/mbhls/title?${qs}`, 30000);
  const fastStart = Boolean(d?.pinned || d?.cached);
  const titleSubs = absSubtitles(d?.subtitles, o.backendUrl);
  const out = hevc ? (d?.streams || []).filter((s) => !skipShort || !isNoticeUrl(s.url)).map((s, i) => {
    const subs = absSubtitles(s.subtitles, o.backendUrl);
    return {
      url: `${o.backendUrl}${s.url}`, own: true, isMoviebox: true,
      ...(fastStart ? { fastStart: true, score: 50 - i / 1000 } : {}),
      ...(subs.length ? { subtitles: subs } : (titleSubs.length ? { subtitles: titleSubs } : {})),
      name: `MoviBox • ${(s.languages || []).map((l) => l.name).join(", ")} ${s.height ? `${s.height}p` : ""}`.trim(),
    };
  }) : [];
  (d?.mp4 || []).filter((m) => (!hevc || !m.inStream) && (!skipShort || !isNoticeUrl(m.url))).forEach((m, i) => {
    /* `web`: a version the TV app's API has nothing for, found through
       MoviBox's website API as AnchorMB does. Its CDN wants movibox.net as the
       Referer, which a browser cannot send — only the download relay can — so
       it plays through that, and is left out where no relay is set. */
    if (m.web && !RELAY) return;
    out.push({
      url: m.web ? `${RELAY}?u=${encodeURIComponent(m.url)}&play=1&n=${encodeURIComponent(`${o.title || "video"} ${m.name} ${m.resolution}.mp4`)}` : m.url,
      own: true, file: true, isMoviebox: true,
      ...(titleSubs.length ? { subtitles: titleSubs } : {}),
      name: `MoviBox • ${m.name} ${m.resolution ? `${m.resolution}p` : ""}`.trim(),
      score: 1 - i / 1000,   // after the multi-audio stream, which the manifest scores above 1
    });
  });
  return out.length ? out : null;
};

/* Bingr's direct servers, right after Singularity, in bingr's own order.
   Asked through our backend (/api/bingr/stream): bingr's API answers only
   bingr.one's origin. They match a title by its name and year as well as its
   TMDB id. Polaris and Bastion send one stream per language and quality
   ("Hindi — 1080p"), the others a single master; each is named "Polaris •
   Hindi 1080p", so the player's language menu offers them. The streams play
   through our worker with bingr.one as the Referer — their hosts refuse any
   other site. MP4 copies and foreign subbed versions ("Arabic sub") are left
   out: the player wants HLS, and the menu is for audio languages. */
const BINGR_REF = "https://bingr.one/";
const BINGR = [["s40", "Aphelion"], ["s70", "Polaris"], ["s80", "Moscow"], ["s81", "Novo"],
["s62", "Bastion"], ["s30", "Nova"], ["s61", "Corvus"], ["s31", "Orion"]];
const bingr = (o, srv, name) => async () => {
  if (!o.backendUrl || !o.title) return null;
  const tv = o.type === "tv";
  const qs = new URLSearchParams({
    srv, t: tv ? "tv" : "movie", id: String(o.tmdbId), title: o.title, year: o.year || "",
    ...(tv ? { season: String(o.season), episode: String(o.episode) } : {})
  });
  const d = await getJson(`${o.backendUrl}/api/bingr/stream?${qs}`, 45000);
  const out = (d?.sources || []).filter((x) => !x.isMP4 && !/\bsub\b/i.test(x.language || "")).map((x) => {
    // "Hindi" / "1080p", or Corvus's language "Original" with quality "720p | English"
    const [qPart, qLang] = String(x.quality || "").split("|").map((t) => t.trim());
    const lang = String(x.language || "").replace(/^original$/i, "").trim() || qLang || "";
    const q = qPart && !/^auto$/i.test(qPart) ? qPart : "";
    return { url: x.url, ref: BINGR_REF, name: `${name} • ${[lang, q].filter(Boolean).join(" ") || "Auto"}` };
  });
  return out.length ? out : null;
};

/* MoviBox posts each language of a film as its own title, each with h264
   MP4s (and an HEVC DASH manifest, which hls.js cannot play and most
   browsers cannot decode, so it is left to anchor-ingest). Our backend finds
   them all by TMDB id (/api/movibox). Its CDN wants movibox.net as the
   Referer, which only a relay can send — the download relay, asked to serve
   for playing. Named "MoviBox • Tamil 1080p", the player reads the language
   from the name and offers each as a choice in its language menu. */
const RELAY = import.meta.env.VITE_DL_RELAY || "";
const LANG_NAME = {
  ta: "Tamil", te: "Telugu", hi: "Hindi", kn: "Kannada", ml: "Malayalam", en: "English",
  bn: "Bengali", mr: "Marathi", pa: "Punjabi", gu: "Gujarati", ur: "Urdu", or: "Odia"
};
const moviBox = (o) => async () => {
  if (!RELAY || !o.backendUrl) return null;
  const skipShort = await getMovieboxSkipShort(o.backendUrl);
  const qs = new URLSearchParams({ tmdb: String(o.tmdbId), type: o.type, ...(o.type === "tv" ? { se: String(o.season), ep: String(o.episode) } : {}) });
  const d = await getJson(`${o.backendUrl}/api/movibox?${qs}`, 40000);
  const subs = absSubtitles(d?.subtitles, o.backendUrl);
  const out = [];
  for (const l of d?.languages || []) {
    const lang = LANG_NAME[l.code] || String(l.language || "").replace(/\s*dub$/i, "");
    const lSubs = absSubtitles(l.subtitles, o.backendUrl);
    const useSubs = lSubs.length ? lSubs : subs;
    for (const f of l.mp4 || []) {
      if (skipShort && isNoticeUrl(f.url)) continue;
      out.push({
        name: `MoviBox • ${lang} ${f.resolution}${l.original ? " (original)" : ""}`,
        url: `${RELAY}?u=${encodeURIComponent(f.url)}&play=1&n=${encodeURIComponent(`${o.title || "video"} ${lang} ${f.resolution}.mp4`)}`,
        own: true, file: true, isMoviebox: true,
        ...(useSubs.length ? { subtitles: useSubs } : {}),
      });
    }
  }
  // The original language first, then the rest; best quality first within each.
  return out.length ? out.sort((a, b) => Number(/original/.test(b.name)) - Number(/original/.test(a.name))) : null;
};

/* India4Movies, second after MoviBox: a regional film is often there, and
   many of its posts are multi-audio ("Hindi + Multi Audio", "Hindi (ORG) +
   Tamil"). Each language is otherwise its own post. Newer posts' files play
   off MultiCloudLinks' CDN (/api/i4m/play?v=); older ones (2024 and before)
   from their HubCloud copy (/api/i4m/play?url=) — both found at play time,
   since the links last hours. Only x264 + AAC (the backend marks them); the
   post's own "Watch Online" file first, then its other qualities. Named
   "India4Movies • Kannada 720p · HDTC", so the player offers each language;
   a multi-audio file offers every language inside it, through the relay
   (see mkvLanguages), and the title's own language is named "(original)".

   A series is posted a season at a time, each quality a list of episodes
   with a file each: the episode picked is taken from every quality's list
   of the post for its season. */
const I4M_CAM = /HDTC|HDTS|HDCAM|CAMRip|PreDVD|Pre-?HD|DVDScr/i;
const india4movies = (o) => async () => {
  if (!o.backendUrl || !o.title || !MKV_OK()) return null;   // MKV: not on Safari/iPhone
  const tv = o.type === "tv";
  const qs = new URLSearchParams({ q: o.title, year: o.year || "", ...(tv ? { type: "tv" } : {}) });
  // A season's lists are read one page at a time the first time it is asked.
  const d = await getJson(`${o.backendUrl}/api/i4m/files?${qs}`, tv ? 45000 : 30000);
  const ep = Number(o.episode) || 1;
  const posts = (d?.posts || []).filter((p) => !tv || (p.season || 1) === (Number(o.season) || 1))
    // Clean prints first: a WEB-DL post, then the cam print it replaced.
    .sort((a, b) => Number(I4M_CAM.test(a.print)) - Number(I4M_CAM.test(b.print)));
  const out = [], seen = new Set(), multi = [];
  const orig = MKV_LANG[String(o.original || "").toLowerCase()] || "";
  for (const p of posts) {
    const lang = String(p.lang || "").split(/\s*[+&,]\s*/)[0].replace(/\s*\(.*$/, "") || "Original";
    const isMulti = /[+&,]|multi/i.test(p.lang || "");
    let files, watch;
    if (tv) {
      watch = (p.watchEpisodes || []).find((x) => x.ep === ep)?.code || "";
      files = p.files.filter((f) => f.playable && f.code)
        .map((f) => ({ quality: f.quality, code: (f.episodes || []).find((x) => x.ep === ep)?.code || "" }))
        .filter((f) => f.code);
    } else {
      watch = p.watch;
      files = p.files.filter((f) => f.playable);
    }
    files.sort((a, b) => Number(b.code === watch) - Number(a.code === watch));
    if (watch && !files.some((f) => f.code === watch)) files.unshift({ code: watch, quality: "720p" });
    for (const f of files) {
      const id = f.code || f.hub;
      const k = `${lang}|${f.quality}`;
      if (seen.has(k) || seen.has(id)) continue;
      seen.add(k); seen.add(id);
      const url = f.code ? `${o.backendUrl}/api/i4m/play?v=${encodeURIComponent(f.code)}`
        : `${o.backendUrl}/api/i4m/play?url=${encodeURIComponent(f.hub)}`;
      const entry = {
        name: `India4Movies • ${lang} ${f.quality || ""}${lang === orig ? " (original)" : ""}${p.print ? ` · ${p.print}` : ""}`.replace(/\s+/g, " "),
        url, own: true, file: true, lang, print: p.print
      };
      // A multi-audio file is opened below, for every language in it.
      if (isMulti && RELAY && multi.length < 4) multi.push({ entry, quality: f.quality || "" });
      else out.push(entry);
    }
  }
  /* Each multi-audio file: its real tracks, a choice per language. If the
     relay cannot read one, it still plays its first language as listed. */
  const opened = await Promise.all(multi.map((m) => mkvLanguages(m.entry.url, "India4Movies", m.quality, { original: o.original, min: 1 }).catch(() => null)));
  multi.forEach((m, i) => {
    const langs = opened[i];
    if (!langs) { out.push(m.entry); return; }
    for (const c of langs) out.push({ ...c, name: `${c.name}${m.entry.print ? ` · ${m.entry.print}` : ""}`, own: true, file: true });
  });
  // The title's own language first, then the order the posts came in.
  out.sort((a, b) => Number(b.lang === orig) - Number(a.lang === orig));
  return out.length ? out : null;
};

/* India4Movies, HDHub4u and 1TamilMV, in the order this title deserves.
   All three are MKV sites whose multi-audio files the relay opens a language
   at a time, but not equally rich for every film: 418 is a Telugu-only post
   on India4Movies and one five-language file on HDHub4u. So all three are
   asked together (each capped, so none holds back the sources after them)
   and the one offering the most languages goes first, the rest after it in
   the same way; on a tie, India4Movies, then HDHub4u, then 1TamilMV. Three
   slots of the provider list, sharing one lookup. */
const langCount = (list) => new Set((list || []).map((c) => c.lang).filter(Boolean)).size;
const tamilmv = (o) => async () => {
  if (!o.backendUrl || !MKV_OK()) return null;           // MKV: not on Safari/iPhone
  const { out } = await tamilmvFiles(o);
  return out.length ? out.map((c) => ({ ...c, own: true, file: true })) : null;
};
const byLanguages = (o) => {
  let all = null;
  const ask = (provider, ms) => withTimeout(Promise.resolve().then(provider(o)).catch(() => null), ms);
  const ranked = () => all || (all = Promise.all([ask(india4movies, 25000), ask(hdhub4u, 20000), ask(tamilmv, 25000)])
    // Array.sort is stable, so a tie keeps the order asked in.
    .then((lists) => lists.map((list, i) => ({ list, i })).sort((a, b) => langCount(b.list) - langCount(a.list) || a.i - b.i).map((x) => x.list)));
  return [0, 1, 2].map((k) => () => ranked().then((r) => r[k]));
};

/* Each provider returns a candidate, a list of them, or null. In FilmU's own
   order of preference: Singularity's masters carry the most languages; the
   extractors behind it are what FilmU's page falls back to. */
/* Castle (IndiaA), right after MoviBox: a CDN-direct, multi-language HLS source
   resolved by title (and SxEy for series) via /api/castle/resolve. Its OSS/
   Cloudflare CDN sends CORS and needs no Referer, so the m3u8 plays straight —
   own:true, no relay/worker, no VPS bandwidth. Free tier only (<=720p); a
   VIP/locked title just returns nothing and the next provider takes over. */
const castle = (o) => async () => {
  if (!o.backendUrl || !o.title) return null;
  const qs = new URLSearchParams({
    title: o.title, ...(o.year ? { year: String(o.year) } : {}),
    ...(o.tmdbId ? { tmdb: String(o.tmdbId) } : {}),
    type: o.type || "movie",
    ...(o.type === "tv" ? { season: String(o.season), episode: String(o.episode) } : {}),
    ...(o.refresh ? { refresh: "1" } : {}),
  });
  const d = await getJson(`${o.backendUrl}/api/castle/resolve?${qs}`, 20000);
  if (!d?.ok || !Array.isArray(d.servers)) return null;
  const fastStart = Boolean(d.pinned || d.cached);
  const subs = absSubtitles(d.subtitles, o.backendUrl);
  return d.servers
    .filter((s) => s?.url)
    // "Castle • Hindi 720p" — the player reads the language (SOURCE_LANG) and the
    // quality (\d+p) from the name; Castle's playlist carries neither itself.
    .map((s, i) => ({
      name: `Castle • ${String(s.label || "HD").replace(/^Castle\s*/i, "")} ${s.quality || ""}`.replace(/\s+/g, " ").trim(),
      url: s.url, own: true,
      ...(subs.length ? { subtitles: subs } : {}),
      ...(fastStart ? { fastStart: true, score: 50 - i / 1000 } : {}),
    }));
};

/* HDPlay4u (hdplay4u.tv): multi-language (in-manifest audio tracks) + multi-quality
   (up to 4K) + subtitles HLS streams, resolved by IMDb/TMDB/title via /api/hdplay4u/resolve.
   Its CDNs require Referer: hdplay4u.tv and serve manifests with decoy extensions
   (.jpg/.css/.html/.png/.js), so /api/hdplay4u/proxy rewrites playlists and streams segments. */
const hdplay4u = (o) => async () => {
  if (!o.backendUrl || (!o.imdbId && !o.tmdbId && !o.title)) return null;
  const qs = new URLSearchParams({
    ...(o.imdbId ? { imdb: o.imdbId } : {}),
    ...(o.tmdbId ? { tmdb: String(o.tmdbId) } : {}),
    ...(o.title ? { title: o.title } : {}),
    ...(o.year ? { year: String(o.year) } : {}),
    type: o.type || "movie",
    ...(o.type === "tv" ? { season: String(o.season), episode: String(o.episode) } : {}),
    ...(o.refresh ? { refresh: "1" } : {}),
  });
  const d = await getJson(`${o.backendUrl}/api/hdplay4u/resolve?${qs}`, 20000);
  if (!d?.ok || !Array.isArray(d.streams) || !d.streams.length) return null;
  const fastStart = Boolean(d.pinned || d.cached);
  return d.streams
    .filter((s) => s?.url)
    .map((s, i) => {
      const langs = (s.languages || []).map((l) => l.name || l.code).filter(Boolean);
      const topQ = s.qualities?.[0]?.label || "";
      const label = s.label && !/^Stream \d+$/i.test(s.label) ? s.label : "";
      const desc = langs.slice(0, 4).join(", ");
      return {
        name: `HDPlay4u • ${[label, desc, topQ].filter(Boolean).join(" ")}`.replace(/\s+/g, " ").trim(),
        url: s.url,
        own: true,
        ...(s.thumbsVttUrl ? { thumbsVttUrl: s.thumbsVttUrl } : {}),
        ...(s.thumbsSpriteUrl ? { thumbsSpriteUrl: s.thumbsSpriteUrl } : {}),
        ...(fastStart ? { fastStart: true, score: 50 - i / 1000 } : {}),
      };
    });
};

/* Moviesda (direct Tamil MP4s): used directly for strictly Tamil-only titles
   without waiting on global server order. */
const moviesda = (o) => async () => {
  if (!o.backendUrl || !o.title) return null;
  const d = await resolveMoviesdaCached({
    title: o.title,
    year: o.year || "",
    original: o.original || "",
    languages: o.languages || [],
    type: o.type || "movie",
    season: o.season || 1,
    episode: o.episode || 1,
    backendUrl: o.backendUrl,
  });
  const streams = (d?.streams || []).filter((s) => s?.directUrl || s?.playPath).map((s, i) => ({
    name: s.name || "Moviesda • Tamil",
    url: s.directUrl || `${o.backendUrl}${s.playPath}`,
    own: true,
    file: true,
    lang: "Tamil",
    score: 120 - i,
  }));
  return streams.length ? streams : null;
};

// Our own CDN. A title can be on it without this page's row knowing it.
const ownStream = (o) => async () => {
  const qs = new URLSearchParams({ tmdbId: String(o.tmdbId), type: o.type, season: String(o.season), episode: String(o.episode) });
  const d = await getJson(`${o.backendUrl}/api/own-stream?${qs}`);
  return d?.success && d.url ? { url: d.url, name: "AnchorHD • our CDN", own: true } : null;
};

/* The AnchorHD sources as keyed groups, so the admin page can reorder/disable
   them (GET/PUT /api/anchor-servers). DEFAULT_SERVER_ORDER is the built-in order
   — Castle first, then MoviBox — used when no admin order is set. Each key may
   expand to several providers (languages = India4Movies/HDHub4u/1TamilMV). */
export const SERVER_DEFS = [
  { key: "own", label: "AnchorHD · our CDN" },
  { key: "moviebox", label: "MoviBox · multi-language" },
  { key: "castle", label: "Castle · multi-language" },
  { key: "hdplay4u", label: "HDPlay4u · multi-language & 4K" },
  { key: "languages", label: "India4Movies / HDHub4u / 1TamilMV" },
  { key: "singularity", label: "Singularity" },
  { key: "bingr", label: "BingR servers" },
  { key: "filmu", label: "FilmU (Bastion · RiveStream · MeowTV · VidRock)" },
];
export const DEFAULT_SERVER_ORDER = SERVER_DEFS.map((s) => s.key);

const providersForKey = (o, key) => {
  switch (key) {
    case "own": return [ownStream(o)];
    case "castle": return [castle(o)];
    case "moviebox": return [moviboxHls(o)];
    case "hdplay4u": return [hdplay4u(o)];
    case "languages": return byLanguages(o);
    case "singularity": return [singularity(o)];
    case "bingr": return BINGR.map(([srv, name]) => bingr(o, srv, name));
    case "filmu": return [scrape("Bastion", o), scrape("RiveStream", o), scrape("MeowTV", o), scrape("VidRock", o)];
    default: return [];
  }
};

// Build the provider list for the given order (array of enabled keys), tagging
// each ask fn with its server key so only `own` uses the short CDN timeout.
const providers = (o, order) => {
  const keys = Array.isArray(order) && order.length ? order : DEFAULT_SERVER_ORDER;
  const out = [];
  for (const key of keys) {
    for (const fn of providersForKey(o, key)) out.push({ key, fn });
  }
  return out;
};

// Reorder saved server keys so any admin-pinned provider(s) for this title play
// first (keeping their relative saved order); otherwise strictly follow `order`.
export function prioritizePinnedOrder(savedOrder, pinnedKeys = []) {
  const base = Array.isArray(savedOrder) && savedOrder.length ? savedOrder : DEFAULT_SERVER_ORDER;
  const known = new Set(DEFAULT_SERVER_ORDER);
  const pinned = (Array.isArray(pinnedKeys) ? pinnedKeys : []).filter((k) => known.has(k));
  if (!pinned.length) return base;
  const pinnedOrdered = [
    ...base.filter((k) => pinned.includes(k)),
    ...pinned.filter((k) => !base.includes(k)),
  ];
  const pinnedSet = new Set(pinnedOrdered);
  return [...pinnedOrdered, ...base.filter((k) => !pinnedSet.has(k))];
}

// Admin-set order + feature toggles, fetched once and cached ~a minute (public GET).
let _orderCache = null, _skipShortCache = false, _moviesdaTamilOnlyCache = false, _orderAt = 0;
async function fetchAnchorConfig(backendUrl) {
  if (_orderCache && Date.now() - _orderAt < 60000) {
    return { order: _orderCache, movieboxSkipShort: _skipShortCache, moviesdaTamilOnly: _moviesdaTamilOnlyCache };
  }
  if (!backendUrl) return { order: null, movieboxSkipShort: _skipShortCache, moviesdaTamilOnly: _moviesdaTamilOnlyCache };
  try {
    const d = await getJson(`${backendUrl}/api/anchor-servers`, 5000);
    if (d && Array.isArray(d.order)) {
      _orderCache = d.order;
      _skipShortCache = !!d.movieboxSkipShort;
      _moviesdaTamilOnlyCache = !!d.moviesdaTamilOnly;
      _orderAt = Date.now();
      return { order: _orderCache, movieboxSkipShort: _skipShortCache, moviesdaTamilOnly: _moviesdaTamilOnlyCache };
    }
  } catch { /* use the default order */ }
  return { order: null, movieboxSkipShort: _skipShortCache, moviesdaTamilOnly: _moviesdaTamilOnlyCache };
}
export function getCachedMovieboxSkipShort() {
  return _skipShortCache;
}
export async function getMovieboxSkipShort(backendUrl) {
  const cfg = await fetchAnchorConfig(backendUrl);
  return !!cfg.movieboxSkipShort;
}
export function getCachedMoviesdaTamilOnly() {
  return _moviesdaTamilOnlyCache;
}
export async function getMoviesdaTamilOnly(backendUrl) {
  const cfg = await fetchAnchorConfig(backendUrl);
  return !!cfg.moviesdaTamilOnly;
}
/** Call after the admin saves a new server order or toggle so the
 *  player picks it up immediately instead of waiting up to 60 s for the cache to expire. */
export function clearServerOrderCache() { _orderCache = null; _skipShortCache = false; _moviesdaTamilOnlyCache = false; _orderAt = 0; }


/* "It answered" and "it plays" are different things — a provider will hand
   back a URL on a host that no longer resolves, or its sample clip: a single
   ≤720p tiles.m3u8 with no audio or subtitle tracks beside it, the same clip
   for every title. A real master carries the languages. So the master is
   read before the player is given it, and scored: more audio languages and
   more qualities is what our menus are for. Returns -1 for unplayable. */
const manifestScore = async (url, { isMoviebox = false, skipShort = true } = {}) => {
  try {
    const enforceSkip = !isMoviebox || skipShort;
    if (enforceSkip && isNoticeUrl(url)) return -1;
    const r = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(20000) });
    if (!r.ok) return -1;
    const m = await r.text();
    if (!m.trimStart().startsWith("#EXTM3U")) return -1;
    const variants = m.match(/#EXT-X-STREAM-INF[^\n]*\n[^\n]+/g) || [];
    // Every picture hev1: black on an Apple device (see APPLE) — the next server instead.
    if (APPLE() && variants.length && variants.every((v) => /CODECS="[^"]*\bhev1\./i.test(v))) return -1;
    const audio = (m.match(/#EXT-X-MEDIA:TYPE=AUDIO/g) || []).length;
    if (variants.length === 1 && !/#EXT-X-MEDIA:/.test(m)) {
      const h = Number((variants[0].match(/RESOLUTION=\d+x(\d+)/) || [])[1]) || 0;
      if (/tiles\.m3u8/.test(variants[0]) && h && h <= 720) return -1;
    }
    // Single media playlist (no variants): filter out short notice/warning clips (< 30s)
    // Note: a 180s threshold is too aggressive — a short film or trailer is legitimate.
    if (!variants.length) {
      const segDurs = [...m.matchAll(/#EXTINF:\s*(-?[\d.]+)/g)].map((x) => Number(x[1]) || 0);
      const totalSec = segDurs.reduce((a, b) => a + b, 0);
      if (enforceSkip && segDurs.length > 0 && totalSec < 30) return -1;
    }
    /* Master playlist with variants: fetch the first variant to check its
       duration. A notice master wraps a 25 s media playlist inside a normal-
       looking multi-variant manifest, so checking only the outer manifest
       misses it. Only one extra request per candidate.
       IMPORTANT: for a live/chunked HLS stream, the first variant playlist
       only holds the last ~3-4 segments (~30s). Only block if totalSec < 30 —
       a live stream with normal segment lengths passes, a 25s notice does not. */
    if (variants.length > 0) {
      const firstUri = variants[0].split("\n").pop()?.trim();
      if (firstUri) {
        try {
          const variantUrl = firstUri.startsWith("http") ? firstUri : new URL(firstUri, url).href;
          // Notice URLs hiding inside a variant
          if (enforceSkip && isNoticeUrl(variantUrl)) return -1;
          const vr = await fetch(variantUrl, { cache: "no-store", signal: AbortSignal.timeout(15000) });
          if (vr.ok) {
            const vm = await vr.text();
            const segDurs = [...vm.matchAll(/#EXTINF:\s*(-?[\d.]+)/g)].map((x) => Number(x[1]) || 0);
            const totalSec = segDurs.reduce((a, b) => a + b, 0);
            /* Only block genuinely short clips (< 30s), not live streams where
               the playlist window is a rolling 3-4 segments. */
            if (enforceSkip && segDurs.length > 0 && totalSec < 30) return -1;
          }
        } catch { /* variant fetch failed — let the score stand */ }
      }
    }
    return audio * 10 + variants.length;
  } catch { return -1; }
};

// Our backend sleeps on Render; past this a cold start is not worth waiting for.
const OWN_TIMEOUT = 2500;
const withTimeout = (p, ms) => Promise.race([p, new Promise((res) => setTimeout(() => res(null), ms))]);

/**
 * Yields playable HLS URLs for a TMDB title, best first. Every provider is
 * asked up front and taken in order; within one provider its sources are
 * checked together and the richest master goes first.
 *   { url, name } — url is ready for hls.js (worker-wrapped where needed)
 */
/* Shorter forms of a title, tried in turn when the full one finds nothing. A
   long descriptive title ("Aadarsha Kutumbam House No 47 AK47") is listed by the
   sources under a shorter name ("Aadarsha Kutumbam"), so the full string matches
   nobody. Full first, then a version without a trailing acronym/number tail, then
   the first three and first two words. Only used as a fallback, so a precise full
   title is never traded for a looser one. */
function titleVariants(title) {
  const t = String(title || "").trim();
  if (!t) return [""];
  const out = [t];
  const noTail = t.replace(/[\s,–—-]+(?:no\.?\s*\d+|[A-Za-z]*\d+[A-Za-z]*|[A-Z]{2,})\s*$/i, "").trim();
  if (noTail && noTail !== t) out.push(noTail);
  const w = t.split(/\s+/).filter(Boolean);
  if (w.length > 3) out.push(w.slice(0, 3).join(" "));
  if (w.length > 2) out.push(w.slice(0, 2).join(" "));
  return [...new Set(out.filter((x) => x && x.length >= 2))];
}

export async function warmAnchor({ tmdbId, imdbId = "", type = "movie", title = "", year = "", season = 1, episode = 1, onlyIfCached = true, backendUrl }) {
  if (!backendUrl || (!tmdbId && !imdbId && !title)) return { ok: false, hasCached: false };
  try {
    const r = await fetch(`${backendUrl}/api/anchor/warm`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tmdbId, imdbId, type, title, year, season, episode, onlyIfCached }),
      keepalive: true,
    });
    return r.ok ? await r.json() : { ok: false, hasCached: false };
  } catch {
    return { ok: false, hasCached: false };
  }
}

export function signalAnchorProvider({ tmdbId, type = "movie", title = "", year = "", provider, ok, reason = "", backendUrl }) {
  if (!backendUrl || !provider || (!tmdbId && !title)) return;
  fetch(`${backendUrl}/api/anchor/signal`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tmdbId, type, title, year, provider, ok: !!ok, reason }),
    keepalive: true,
  }).catch(() => {});
}

export async function* tmdbStreams({ tmdbId, imdbId = "", type = "movie", season = 1, episode = 1, title = "", year = "", original = "", languages = [], backendUrl }) {
  const seen = new Set();
  const base = { tmdbId, imdbId: /^tt\d+$/.test(imdbId || "") ? imdbId : "", type, season, episode, year: String(year || "").slice(0, 4), original, languages, backendUrl };
  const isTamilOnly = isTamilOnlyTitle({ original, languages });
  const apkClient = isApkClient();
  const [cfg, warm] = await Promise.all([
    fetchAnchorConfig(backendUrl),
    withTimeout(warmAnchor({ tmdbId, type, title, year: base.year, season, episode, onlyIfCached: true, backendUrl }), 2500),
  ]);
  const tamilOnlyDirect = isTamilOnly && !!cfg.moviesdaTamilOnly;
  const pinnedForClient = filterPinnedKeysForClient(warm?.pinned, { apkClient });
  const adminOrder = prioritizePinnedOrder(cfg.order, pinnedForClient);
  // APK clients keep own -> hdplay4u -> moviebox -> castle (native segment bypass).
  // Website browsers always try moviebox & castle before falling back to hdplay4u.
  const effectiveOrder = apkClient ? applyApkServerOrder(adminOrder) : applyBrowserServerOrder(adminOrder);

  /* Ask every provider for one title, best first. Shared across the title
     fallbacks so a stream already seen is never offered twice. */
  async function* askFor(o) {
    const mbSkipShort = await getMovieboxSkipShort(o.backendUrl);
    const providerList = tamilOnlyDirect
      // When enabled in Admin panel, Tamil-only titles hit Moviesda direct first, keeping fallback behind it.
      ? [{ key: "moviesda", fn: moviesda(o) }, ...providers(o, effectiveOrder)]
      : providers(o, effectiveOrder);
    const asked = providerList.map(({ key, fn }) => {
      const p = Promise.resolve().then(fn).catch(() => null);
      return key === "own" ? withTimeout(p, OWN_TIMEOUT) : p;
    });
    for (const pending of asked) {
      const got = await pending;
      const fresh = (Array.isArray(got) ? got : [got])
        .filter((c) => c?.url && !seen.has(c.url) && seen.add(c.url))
        .slice(0, 16)
        .map((c) => ({
          name: c.name,
          file: c.file,
          score: c.score,
          fastStart: !!c.fastStart,
          isMoviebox: Boolean(c.isMoviebox || /^MoviBox\b/i.test(c.name || "") || isMovieboxUrl(c.url)),
          ...(c.subtitles?.length ? { subtitles: c.subtitles } : {}),
          ...(c.thumbsVttUrl ? { thumbsVttUrl: c.thumbsVttUrl } : {}),
          ...(c.thumbsSpriteUrl ? { thumbsSpriteUrl: c.thumbsSpriteUrl } : {}),
          url: c.own ? c.url : viaWorker(c.url, { ref: c.ref, ua: c.ua }),
        }));
      const scored = await Promise.all(fresh.map(async (c, i) => {
        const enforceSkip = !c.isMoviebox || mbSkipShort;
        if (enforceSkip && isNoticeUrl(c.url)) return { ...c, score: -1 };
        if (c.fastStart && c.score != null) return c; // play-first for verified DB-cached mappings
        if (c.file) {
          if (enforceSkip) {
            const dur = await probeMediaDuration(c.url, 4000);
            if (dur !== null && dur < 30) return { ...c, score: -1 };
          }
          return { ...c, score: c.score ?? (100 - i) };
        }
        return { ...c, score: c.score ?? (await manifestScore(c.url, { isMoviebox: c.isMoviebox, skipShort: mbSkipShort })) };
      }));
      for (const c of scored.filter((c) => c.score >= 0).sort((a, b) => b.score - a.score)) {
        yield {
          url: c.url,
          name: c.name,
          ...(c.subtitles?.length ? { subtitles: c.subtitles } : {}),
          ...(c.thumbsVttUrl ? { thumbsVttUrl: c.thumbsVttUrl } : {}),
          ...(c.thumbsSpriteUrl ? { thumbsSpriteUrl: c.thumbsSpriteUrl } : {}),
          ...(c.isMoviebox ? { isMoviebox: true } : {}),
        };
      }
    }
  }

  // Full title first; only if it yields nothing do we try shorter forms.
  for (const t of titleVariants(title)) {
    let any = false;
    for await (const s of askFor({ ...base, title: t })) { any = true; yield s; }
    if (any) return;
  }
}

/**
 * MoviBox's languages for a TMDB title, as its own server: the same player,
 * fed only these — one MP4 per language and quality, the original first.
 *   { url, name } — name "MoviBox • Tamil 1080p"; url plays through the relay
 */
export async function* moviboxStreams({ tmdbId, type = "movie", season = 1, episode = 1, title = "", backendUrl }) {
  const [skipShort, list] = await Promise.all([
    getMovieboxSkipShort(backendUrl),
    moviBox({ tmdbId, type, season, episode, title, backendUrl })().catch(() => null),
  ]);
  for (const c of list || []) {
    // Only skip known notice CDN paths when the admin MovieBox skip option is enabled.
    if (skipShort && isNoticeUrl(c.url)) continue;
    yield {
      url: c.url,
      name: c.name,
      ...(c.subtitles?.length ? { subtitles: c.subtitles } : {}),
      isMoviebox: true,
    };
  }
}

/**
 * HDPlay4u's streams for an IMDb / TMDB title, as its own dedicated server:
 * yields scored multi-language / multi-quality (up to 4K) proxied HLS masters.
 */
export async function* hdplay4uStreams({ tmdbId, imdbId = "", type = "movie", season = 1, episode = 1, title = "", year = "", backendUrl }) {
  const list = await hdplay4u({ tmdbId, imdbId, type, season, episode, title, year, backendUrl })().catch(() => null);
  const candidates = (list || []).filter((c) => c?.url);
  if (!candidates.length) return;
  // Fast-path: DB-cached or admin-pinned matches play immediately without redundant manifest round-trips
  if (candidates.every((c) => c.fastStart)) {
    for (const c of candidates) {
      yield {
        url: c.url,
        name: c.name,
        ...(c.thumbsVttUrl ? { thumbsVttUrl: c.thumbsVttUrl } : {}),
        ...(c.thumbsSpriteUrl ? { thumbsSpriteUrl: c.thumbsSpriteUrl } : {}),
      };
    }
    return;
  }
  const scored = await Promise.all(
    candidates.map(async (c, i) => ({
      ...c,
      score: c.fastStart ? (50 - i / 1000) : await manifestScore(c.url, { isMoviebox: false, skipShort: true }),
    }))
  );
  for (const c of scored.filter((x) => x.score >= 0).sort((a, b) => b.score - a.score)) {
    yield {
      url: c.url,
      name: c.name,
      ...(c.thumbsVttUrl ? { thumbsVttUrl: c.thumbsVttUrl } : {}),
      ...(c.thumbsSpriteUrl ? { thumbsSpriteUrl: c.thumbsSpriteUrl } : {}),
    };
  }
}

/**
 * Re-mint fresh signed stream URLs for an active provider (hdplay4u / castle / moviebox)
 * when mid-movie playback hits token expiration (~15-30m), keeping the same provider & language.
 */
export async function refreshProviderStream(o, failedItem) {
  if (!o?.backendUrl || !failedItem) return null;
  const label = String(failedItem.name || "");
  const provider = /^HDPlay4u\b/i.test(label) ? "hdplay4u"
    : /^Castle\b/i.test(label) ? "castle"
    : (failedItem.isMoviebox || /^MoviBox\b/i.test(label) || isMovieboxUrl(failedItem.url)) ? "moviebox"
    : "";
  if (!provider) return null;

  const opts = { ...o, refresh: true };
  const fetcher = provider === "hdplay4u" ? hdplay4u(opts)
    : provider === "castle" ? castle(opts)
    : moviboxHls(opts);
  const freshList = await fetcher().catch(() => null);
  if (!Array.isArray(freshList) || !freshList.length) return null;

  const wantName = label.toLowerCase();
  const sameFileKind = (x) => Boolean(x.file) === Boolean(failedItem.file);
  const pool = freshList.filter((x) => x?.url && sameFileKind(x));
  const candidates = pool.length ? pool : freshList.filter((x) => x?.url);
  if (!candidates.length) return null;

  return candidates.find((x) => String(x.name || "").toLowerCase() === wantName)
    || candidates[0];
}

/* ── 1TamilMV, as its own server ─────────────────────────────────────────
   A film there is posted once per language, each language's files on a
   direct link (an MKV the viewer's browser streams from 1TamilMV's CDN —
   nothing passes through us). Only what a browser can play: x264 video and
   AAC audio — DD+/AC3/Atmos play silent, HEVC on few devices. Single-language
   files first; a multi-language one is used only for a language no single
   file covers, since a browser plays a file's first audio track only.
   Named "1TamilMV • Tamil 720p", so the player's language menu offers them,
   and a switch carries on from the same second. The link behind each is
   found when it plays (/api/fresh/play redirects to it): they last hours. */
/* ── A multi-audio MKV, one choice per language ─────────────────────────
   A browser plays an MKV's first audio track and nothing else. The download
   relay can serve the same file with any one of its tracks as the only audio
   (?a=k — it edits a byte per track in the header, nothing is converted), so
   a five-language file becomes five choices in the player's language menu,
   named "<label> • Tamil 720p", and a switch carries on from the same second.
   null when the file has fewer than two named languages, or no relay is set. */
const MKV_LANG = {
  hi: "Hindi", hin: "Hindi", te: "Telugu", tel: "Telugu", ta: "Tamil", tam: "Tamil",
  ml: "Malayalam", mal: "Malayalam", kn: "Kannada", kan: "Kannada", en: "English", eng: "English",
  bn: "Bengali", ben: "Bengali", mr: "Marathi", mar: "Marathi", pa: "Punjabi", pan: "Punjabi",
  gu: "Gujarati", guj: "Gujarati", ur: "Urdu", urd: "Urdu", or: "Odia", ori: "Odia", ory: "Odia"
};
export const isMkvLink = (u) => { try { return /\.mkv$/i.test(new URL(u).pathname); } catch { return false; } };
/* What a browser decodes. A file's Dolby (AC3 / E-AC3 / TrueHD) or DTS
   tracks play silent — 1TamilMV's Moana 1080p carries its Tamil, Telugu and
   Hindi as E-AC3 and only its English as AAC — so those are not offered; and
   HEVC video plays on few devices, so such a file is skipped altogether. */
const PLAYABLE_AUDIO = /^A_(AAC|OPUS|VORBIS|MPEG\/L3|FLAC)/i;
/* opts: quality ("720p", else read from the link), original (the title's
   ISO 639-1 language, e.g. "ta" — that track is named "(original)" and
   listed first, as MoviBox's are), min (fewest languages worth listing). */
export async function mkvLanguages(link, label = "AnchorHD", quality = "", { original = "", min = 2 } = {}) {
  if (!RELAY || !link) return null;
  const d = await getJson(`${RELAY}?u=${encodeURIComponent(link)}&play=1&tracks=1`, 20000).catch(() => null);
  if ((d?.video || []).some((c) => /HEVC|MPEGH|V_AV1/i.test(c))) return null;
  const q = quality || (decodeURIComponent(link).match(/\b(2160|1080|720|576|480)p\b/i) || [])[0] || "";
  const orig = MKV_LANG[String(original || "").toLowerCase()] || "";
  const seen = new Set();
  const out = (d?.audio || []).map((t) => {
    if (!PLAYABLE_AUDIO.test(t.codec || "")) return null;
    const lang = MKV_LANG[String(t.lang || "").toLowerCase().split("-")[0]];
    if (!lang || seen.has(lang)) return null;
    seen.add(lang);
    return {
      name: `${label} • ${lang}${q ? ` ${q}` : ""}${lang === orig ? " (original)" : ""}`,
      url: `${RELAY}?u=${encodeURIComponent(link)}&play=1&a=${t.a}`, lang, original: lang === orig
    };
  }).filter(Boolean).sort((a, b) => Number(b.original) - Number(a.original));
  return out.length >= min ? out : null;
}

/* HDHub4u's files, in AnchorHD after MoviBox: its posts are one MKV per
   quality with every language inside ("418 (2026) [Hindi-Telugu-Tamil-
   Malay-Kannada]"), so each file becomes a choice per language through the
   relay. /api/hdhub/play finds the file's current link on its file servers
   each time it is opened. x264 only — HEVC and remux labels are left out
   before anything is asked, and the track list has the last word. */
/* 720p first: half 1080p's bitrate, so it keeps ahead on a file server
   having a slow minute. 1080p is still in the quality menu. */
const HD_RANK = { "720p": 4, "1080p": 3, "540p": 2, "480p": 1 };
const hdhub4u = (o) => async () => {
  if (!o.backendUrl || !RELAY || !o.title || o.type === "tv" || !MKV_OK()) return null;
  const qs = new URLSearchParams({ q: o.title, year: o.year || "", ...(o.imdbId ? { imdb: o.imdbId } : {}) });
  const d = await getJson(`${o.backendUrl}/api/hdhub/files?${qs}`, 30000);
  const files = (d?.files || [])
    .filter((f) => !f.series && f.links?.[0]?.url && !/HEVC|x265|10\s*bit|HQ-?Rip|REMUX|\b4K\b|2160p/i.test(f.label || ""))
    .sort((a, b) => (HD_RANK[b.quality] || 0) - (HD_RANK[a.quality] || 0))
    .slice(0, 3);
  const lists = await Promise.all(files.map((f) => mkvLanguages(
    `${o.backendUrl}/api/hdhub/play?link=${encodeURIComponent(f.links[0].url)}`, "HDHub4u", f.quality || "",
    { original: o.original, min: 1 }).catch(() => null)));
  const out = lists.flatMap((l) => l || []);
  return out.length ? out.map((c) => ({ ...c, own: true, file: true })) : null;
};

const MKV_OK = () => {
  try { return !!document.createElement("video").canPlayType('video/x-matroska; codecs="avc1.64001f, mp4a.40.2"'); }
  catch { return false; }
};
export const canPlayMkv = MKV_OK;

const I4M_WAIT = 8000;
/* 1TamilMV's playable files for a title (or the one episode picked), one
   per language and quality: { out: [{ name, url, lang }], covered } —
   covered being the languages it has. Shared by AnchorTMV and AnchorHD. */
async function tamilmvFiles({ tmdbId, type = "movie", season = 1, episode = 1, title = "", year = "", original = "", backendUrl }) {
  const { releaseLabel } = await import("../components/TamilmvDownloads.jsx");
  const qs = new URLSearchParams({ tmdb: `${type === "tv" ? "tv" : "movie"}:${tmdbId}`, title: title || "", year: String(year || "") });
  const d = await getJson(`${backendUrl}/api/fresh/files?${qs}`, 60000).catch(() => null);
  const playable = (n) => /\b(x264|AVC|H\.?264)\b/i.test(n) && !/\b(HEVC|x265|H\.?265|10\s*bit)\b/i.test(n)
    && /\bAAC\b/i.test(n) && !/\bDD\+?|\bAC-?3\b|ATMOS|\bDTS\b|EAC3|E-AC-3/i.test(n);
  const CAM = /PreDVD|PreHD|HDTC|HDTS|HDCAM|DVDScr/i;
  const rank = { "2160p": 4, "1080p": 3, "720p": 2, "480p": 1 };
  /* A multi-language file's name often leaves its audio out ("[Tam + Tel +
     Hin] - HQ Clean"); its real track list is read below, so only its video
     is judged by name. */
  const videoOk = (n) => /\b(x264|AVC|H\.?264)\b/i.test(n) && !/\b(HEVC|x265|H\.?265|10\s*bit)\b/i.test(n);
  const multiName = (n) => /\[[^\]]*\+[^\]]*\]/.test(n);
  const files = (d?.files || []).filter((f) => f.direct && (playable(f.name) || (RELAY && multiName(f.name) && videoOk(f.name)))).map((f) => {
    const l = releaseLabel(f.name);
    const m = l.episode.match(/^S(\d+) EP(\d+)$/);   // a single episode, not a range
    return { f, l, se: m ? Number(m[1]) : 0, ep: m ? Number(m[2]) : 0 };
  }).filter((x) => (type === "tv" ? x.se === Number(season) && x.ep === Number(episode) : !x.l.episode))
    // Clean prints first, then the best quality.
    .sort((a, b) => Number(CAM.test(a.l.print)) - Number(CAM.test(b.l.print)) || (rank[b.f.quality] || 0) - (rank[a.f.quality] || 0));
  const seen = new Set(), covered = new Set();
  const out = [];
  /* A language with a clean print (WEB-DL, HDRip, BluRay…) never offers its
     PreDVD: the camera copy is only for a language that has nothing better. */
  const cleanLangs = new Set(files.filter((x) => !CAM.test(x.l.print)).flatMap((x) => x.l.langs.slice(0, 1)));
  const take = (x, lang) => {
    if (CAM.test(x.l.print) && cleanLangs.has(lang)) return;
    const q = x.f.quality || "480p";
    const k = `${lang}|${q}`;
    if (seen.has(k)) return;
    seen.add(k); covered.add(lang);
    out.push({
      name: `1TamilMV • ${lang} ${q}${x.l.print ? ` · ${x.l.print}` : ""}`,
      url: `${backendUrl}/api/fresh/play?key=${encodeURIComponent(x.f.direct)}`, lang
    });
  };
  files.filter((x) => x.l.langs.length === 1).forEach((x) => take(x, x.l.langs[0]));
  /* A multi-language file: each of its languages no single file covers, as
     its own choice — the relay serves it with that track as the audio. Its
     real track list decides, not the release name. If the relay cannot read
     it, the file still plays its first language, as before. */
  const multi = files.filter((x) => x.l.langs.length > 1 && x.l.langs.some((l) => !covered.has(l))).slice(0, 4);
  const expanded = await Promise.all(multi.map((x) => mkvLanguages(
    `${backendUrl}/api/fresh/play?key=${encodeURIComponent(x.f.direct)}`, "1TamilMV", x.f.quality || "", { original, min: 1 }).catch(() => null)));
  multi.forEach((x, i) => {
    const langs = expanded[i];
    if (!langs) { if (!covered.has(x.l.langs[0]) && playable(x.f.name)) take(x, x.l.langs[0]); return; }
    for (const c of langs) {
      if (CAM.test(x.l.print) && cleanLangs.has(c.lang)) continue;
      const k = `${c.lang}|${x.f.quality || "480p"}`;
      if (seen.has(k)) continue;
      seen.add(k); covered.add(c.lang);
      out.push({ ...c, name: `${c.name}${x.l.print ? ` · ${x.l.print}` : ""}` });
    }
  });
  return { out, covered };
}

export async function* tamilmvStreams({ tmdbId, type = "movie", season = 1, episode = 1, title = "", year = "", original = "", backendUrl }) {
  if (!backendUrl || !MKV_OK()) return;
  // India4Movies' language posts are asked beside, for a language 1TamilMV lacks.
  const i4m = india4movies({ type, season, episode, backendUrl, title, year: String(year || "").slice(0, 4) })().catch(() => null);
  const { out, covered } = await tamilmvFiles({ tmdbId, type, season, episode, title, year, original, backendUrl });
  /* Then India4Movies, for a language 1TamilMV does not have at all: every
     quality of it, in the same player. Waited for (a while) before anything
     plays, so the language bar the player shows on start, and the saved
     language it starts in, include them. Later than that, they still reach
     the Audio menu when they come. */
  const extra = (c) => !covered.has(c.lang);
  const early = await withTimeout(i4m, I4M_WAIT);
  // The title's own language first (the first single-language one listed), then the rest.
  for (const c of out) yield c;
  for (const c of (early || (await i4m) || []).filter(extra)) yield { name: c.name, url: c.url };
}