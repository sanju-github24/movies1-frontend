/* What it takes to play one thing, worked out before the player sees it.
 *
 * Ported from player.html, which has been playing these for weeks: the rules
 * below are its rules, and where they differ from what seems obvious it is
 * because the obvious version was tried there and failed. Each note says which
 * failure it is avoiding, so it is not undone here by someone who has not seen
 * it happen.
 *
 * The result is a source descriptor the player can act on without knowing
 * which publisher it came from:
 *
 *   { kind: "hls" | "dash", url, drm?: { keyId, key },
 *     proxy?: { base, cookie, ref, ua },   // every request goes through it
 *     jioCookie? }                          // appended to Jio CDN requests
 */

import { langCode, baseId, langName } from "./langs";
import { fetchTgTvStream } from "./tgTv";
import { fetchSportlinkCricket } from "./sportlink";

const WORKER = "https://jtv-proxy.sanjusanjay0444.workers.dev/";
const ALLROUNDER_SPORTS_URL =
  "https://raw.githubusercontent.com/dilzyking/allrounder2.0/refs/heads/main/api/sports.json";

/* The live relay on the Delhi VPS (m3u8-player/live-relay). SonyLiv and
   Hotstar refuse every datacenter, that one included, so it borrows Indian
   home addresses — but it keeps them proven in the background and shares one
   fetch between viewers, which the old Vercel function (Mumbai, cold-started,
   hunting a proxy per request: ~20 s to a first playlist) could not. FanCode
   it serves direct. Same ?url=&cookie=&ref=&ua= as before, with CORS. */
export const PROXY = "https://live.1anchormovies.buzz/";
const VERCEL_PROXY = "https://m3u8-player-orcin.vercel.app/api/live-proxy";

const isDash = (u) => /\.mpd(\?|$)/i.test(String(u || ""));

/* Feeds are cached for ten minutes. Every source in them carries a token that
   expires in hours, and the worker never caches them, so a page left open all
   day still reads a token that works. A stream that dies anyway calls
   forgetFeeds() and is looked up again from scratch. */
const FEED_TTL = 10 * 60_000;
const cache = new Map();          // q -> { p, at }

export async function safeFetchJson(url, options = {}) {
  const r = await fetch(url, options);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const text = await r.text();
  const trimmed = text.trimStart();
  if (!trimmed || trimmed.startsWith("<")) {
    throw new Error("Feed returned non-JSON response");
  }
  try {
    return JSON.parse(trimmed);
  } catch {
    throw new Error("Feed returned invalid JSON");
  }
}

export function stripPipeHeaders(rawUrl) {
  const s = String(rawUrl || "").trim();
  const pipe = s.indexOf("|");
  if (pipe === -1) return { url: s, headers: {} };
  const url = s.slice(0, pipe).trim();
  const rawMeta = s.slice(pipe + 1).trim();
  const headers = {};
  for (const part of rawMeta.split("&")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const k = part.slice(0, eq).trim().toLowerCase();
    let v = part.slice(eq + 1).trim();
    try { v = decodeURIComponent(v); } catch { /* keep raw */ }
    if (k === "user-agent") headers.ua = v;
    else if (k === "referer" || k === "referrer") headers.ref = v;
    else if (k === "origin") headers.origin = v;
    else if (k === "cookie") headers.cookie = v;
  }
  return { url, headers };
}

export function parseLicenseKey(rawLic, fallbackKeyId = "") {
  const raw = String(rawLic || "").trim();
  if (!raw || /^(null|undefined)$/i.test(raw)) return {};
  if (/^https?:\/\//i.test(raw)) {
    try {
      const u = new URL(raw);
      const kid = (u.searchParams.get("keyid") || u.searchParams.get("keyId") || "").replace(/-/g, "").toLowerCase().trim();
      const key = (u.searchParams.get("key") || "").replace(/-/g, "").toLowerCase().trim();
      if (kid && key) return { keyId: kid, key };
    } catch { /* ignore malformed URL */ }
    return { licenseUrl: raw };
  }
  const pairs = {};
  let firstKid = "";
  let firstKey = "";
  for (const entry of raw.split(",")) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    if (trimmed.includes(":")) {
      const [kid = "", k = ""] = trimmed.split(":");
      const nk = kid.replace(/-/g, "").toLowerCase().trim();
      const nv = k.replace(/-/g, "").toLowerCase().trim();
      if (nk && nv) {
        if (!firstKid) { firstKid = nk; firstKey = nv; }
        pairs[nk] = nv;
      }
    } else if (fallbackKeyId) {
      const nk = String(fallbackKeyId).replace(/-/g, "").toLowerCase().trim();
      const nv = trimmed.replace(/-/g, "").toLowerCase().trim();
      if (nk && nv) {
        if (!firstKid) { firstKid = nk; firstKey = nv; }
        pairs[nk] = nv;
      }
    }
  }
  if (!firstKid) return {};
  return {
    keyId: firstKid,
    key: firstKey,
    ...(Object.keys(pairs).length > 1 ? { clearKeys: pairs } : {}),
  };
}

export function parseM3uFeed(text) {
  const rawText = String(text || "");
  const m3uIdx = rawText.indexOf("#EXTM3U");
  if (m3uIdx === -1) return [];
  const rows = [];
  let cur = null;
  const nowSec = Date.now() / 1000;

  for (const raw of rawText.slice(m3uIdx).split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#EXTINF")) {
      const attr = (name) => (new RegExp(`${name}="([^"]*)"`, "i").exec(line)?.[1] || "").trim();
      const tail = line.slice(line.lastIndexOf("\"") + 1);
      const commaName = tail.includes(",") ? tail.slice(tail.indexOf(",") + 1).trim() : "";
      const name = commaName || attr("tvg-name") || "Channel";
      cur = {
        channel_id: attr("tvg-id"),
        channel_name: name,
        channel_logo: attr("tvg-logo"),
        channel_group: attr("group-title").replace(/^Sportlink\s*I\s*/i, "").trim(),
        tvg_language: attr("tvg-language"),
        keyId: "",
        key: "",
        clearKeys: null,
        license_url: "",
        user_agent: "",
        cookie: "",
        referer: "",
      };
      continue;
    }
    if (!cur) continue;

    if (line.includes("license_key=")) {
      const rawLic = (line.split("license_key=")[1] || "").trim();
      const parsed = parseLicenseKey(rawLic, cur.keyId);
      if (parsed.keyId) cur.keyId = parsed.keyId;
      if (parsed.key) cur.key = parsed.key;
      if (parsed.clearKeys) cur.clearKeys = parsed.clearKeys;
      if (parsed.licenseUrl) cur.license_url = parsed.licenseUrl;
      continue;
    }
    if (line.startsWith("#EXTVLCOPT:http-user-agent=")) {
      cur.user_agent = line.slice("#EXTVLCOPT:http-user-agent=".length).trim();
      continue;
    }
    if (line.startsWith("#EXTVLCOPT:http-referrer=")) {
      cur.referer = line.slice("#EXTVLCOPT:http-referrer=".length).trim();
      continue;
    }
    if (line.startsWith("#EXTVLCOPT:http-cookie=")) {
      cur.cookie = line.slice("#EXTVLCOPT:http-cookie=".length).trim();
      continue;
    }
    if (line.startsWith("#EXTHTTP:")) {
      try {
        const meta = JSON.parse(line.slice("#EXTHTTP:".length).trim());
        if (meta?.Cookie && !cur.cookie) cur.cookie = String(meta.Cookie);
        if (meta?.Referer && !cur.referer) cur.referer = String(meta.Referer);
      } catch { /* ignore invalid EXTHTTP JSON */ }
      continue;
    }
    if (line.includes("stream_headers=")) {
      const mCookie = /__hdnea__=[^&\s"']+/.exec(line);
      if (mCookie && !cur.cookie) cur.cookie = mCookie[0];
      continue;
    }
    if (line.startsWith("#")) continue;

    const { url: cleanUrl, headers } = stripPipeHeaders(line);
    if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) { cur = null; continue; }
    const cookie = cur.cookie || headers.cookie || (/(__hdnea__=[^&\s"']+)/.exec(cleanUrl) || [])[1] || "";
    const expMatch = /(?:^|[=~&?])exp=(\d{10})/.exec(cookie || cleanUrl);
    const exp = expMatch ? Number(expMatch[1]) : 0;
    if (exp > 0 && exp <= nowSec) { cur = null; continue; }

    cur.channel_url = cleanUrl;
    cur.cookie = cookie;
    if (!cur.user_agent && headers.ua) cur.user_agent = headers.ua;
    if (!cur.referer && headers.ref) cur.referer = headers.ref;
    if (exp) cur.expire_time = String(exp);
    rows.push(cur);
    cur = null;
  }
  return rows;
}

async function feed(q) {
  const hit = cache.get(q);
  if (hit && Date.now() - hit.at < FEED_TTL) return hit.p;
  const p = safeFetchJson(`${WORKER}${q}${q.includes("?") ? "&" : "?"}_=${Date.now()}`)
    .catch((e) => { cache.delete(q); throw e; });
  cache.set(q, { p, at: Date.now() });
  return p;
}

export function forgetFeeds() { cache.clear(); }

/* hls.js is half a megabyte, and it is fetched when someone presses play —
   so the first thing every viewer waits for is a download that could have
   happened while they were reading the fixture list. Started when the browser
   is idle, it is in cache before it is wanted, and a visitor who never presses
   play has paid for it out of spare time rather than out of their first frame.
   Called by the live pages; safe to call as often as you like. */
let warmedPlayer = false;
export function warmPlayer() {
  if (warmedPlayer || typeof window === "undefined") return;
  warmedPlayer = true;
  warmProxy();
  const go = () => import("hls.js").catch(() => { warmedPlayer = false; });
  if ("requestIdleCallback" in window) window.requestIdleCallback(go, { timeout: 4000 });
  else setTimeout(go, 1500);
}

/* The proxy is a different origin, and its DNS, TCP and TLS are most of the
   first request's time. Opened as soon as anything asks to play, it is ready
   by the time the feed has said what to play. */
let warmed = false;
function warmProxy() {
  if (warmed || typeof document === "undefined") return;
  warmed = true;
  const l = document.createElement("link");
  l.rel = "preconnect";
  l.href = new URL(PROXY).origin;
  l.crossOrigin = "anonymous";
  document.head.appendChild(l);
}

const DIRECT_HOSTS = ["bia-cf.live.pv-cdn.net"];
function isDirectHost(url) {
  try {
    const h = new URL(url).hostname;
    return DIRECT_HOSTS.some((d) => h === d || h.endsWith("." + d));
  } catch {
    return false;
  }
}

/* A fixture from the feeds already carries its URL. It is HLS, and it goes
   through the proxy because neither CDN sends CORS headers and both refuse
   hosted addresses outside India. */
function fixtureSource(tabKey, item, srv) {
  if (!item?.url) throw new Error("This one has not started — nothing to play yet");
  if (tabKey === "fc") {
    return { kind: "hls", url: item.url,
             proxy: { base: PROXY, ref: "https://fancode.com/", ua: item.ua || "" } };
  }
  if (tabKey === "willow" || tabKey === "prime" || tabKey === "cricket") {
    /* Prefer an explicitly chosen server (cricket feed), otherwise prefer direct
       CORS-enabled CDN (bia-cf.live.pv-cdn.net). */
    const picked = (tabKey === "cricket" && srv != null && item.servers?.[Number(srv)])
      ? item.servers[Number(srv)]
      : null;
    let url = picked?.url || item.url;
    let keyId = picked ? picked.keyId : item.keyId;
    let key = picked ? picked.key : item.key;
    let type = picked ? picked.type : item.type;

    if (!picked && item.servers && item.servers.length) {
      const direct = item.servers.find((s) => isDirectHost(s.url));
      if (direct) {
        url = direct.url;
        if (direct.keyId && direct.key) {
          keyId = direct.keyId;
          key = direct.key;
        }
        if (direct.type) type = direct.type;
      }
    }
    const drm = (keyId && key)
      ? {
          keyId: String(keyId).replace(/-/g, "").toLowerCase().trim(),
          key: String(key).replace(/-/g, "").toLowerCase().trim(),
        }
      : undefined;

    const direct = isDirectHost(url);
    /* Direct hosts (Cloudfront bia-cf.live.pv-cdn.net) serve cross-origin CORS
       headers natively and need no proxy. The Mumbai Vercel proxy refuses them
       with 403 "Host not allowed". If not direct, fall back to the Cloudflare
       worker proxy rather than Vercel. */
    const kind = type === "dash" || isDash(url) ? "dash" : "hls";
    return {
      kind,
      url,
      drm,
      ...(direct ? {} : { proxy: { base: WORKER } }),
    };
  }
  return { kind: isDash(item.url) ? "dash" : "hls", url: item.url, proxy: { base: PROXY } };
}

/* ── Hotstar ────────────────────────────────────────────────────────────── */

/* The site links six channels by short names of its own. The playlist has no
   ids and writes "Bigboss" with one g, so these match on what the channel is
   rather than on a name that is not stable. */
const HOTSTAR_ALIASES = {
  "bb-hindi": /bigg?boss.*hindi/i, "bb-bangla": /bigg?boss.*bangla/i,
  "bb-kannada": /bigg?boss.*kannada/i, "bb-malayalam": /bigg?boss.*malayalam/i,
  "bb-telugu": /bigg?boss.*telugu/i, "bb-tamil": /bigg?boss.*tamil/i,
};

async function hotstarSource(id) {
  if (!id) throw new Error("This link names the Hotstar list but not a channel in it");
  const body = await feed("?feed=hotstar");
  const chans = body.channels || [];
  const ch = chans.find((c) => c.id === id)
    || (HOTSTAR_ALIASES[id] && chans.find((c) => HOTSTAR_ALIASES[id].test(c.name.replace(/\s+/g, ""))));
  if (!ch) throw new Error("That channel is not in the Hotstar list right now");

  const exp = Number((/exp=(\d+)/.exec(body.token || "") || [])[1]);
  if (exp && exp * 1000 < Date.now()) {
    throw new Error("The Hotstar token has expired — every channel on it is out until the playlist refreshes");
  }

  /* Hotstar answers 403 unless Cookie, Referer and Origin arrive together,
     and a browser will not set any of them on a cross-origin request. So all
     three are the proxy's to send, on the playlist and on every segment. */
  const proxy = { base: PROXY, cookie: body.token, ref: "https://www.hotstar.com/", ua: "Virat Kohli" };
  const drm = ch.keyId && ch.key ? { keyId: ch.keyId, key: ch.key } : undefined;
  return { kind: isDash(ch.url) ? "dash" : "hls", url: ch.url, drm, proxy, title: ch.name, poster: ch.logo };
}

/* ── JioTV ──────────────────────────────────────────────────────────────── */

/* Jio's CDN does send CORS, so these play direct with no proxy. What it wants
   is the __hdnea__ token on every request — the manifest and each segment —
   which is why it is handed over separately rather than left on the URL: on
   the URL it would sign the manifest and nothing after it. */
const POCKET_M3U_URL = "https://raw.githubusercontent.com/maybetv/jojo/main/pocket.m3u";

async function pocketRows() {
  const hit = cache.get("pocket_m3u");
  if (hit && Date.now() - hit.at < FEED_TTL) return hit.p;
  const p = fetch(`${POCKET_M3U_URL}?_=${Date.now()}`, { cache: "no-store" })
    .then((r) => (r.ok ? r.text() : ""))
    .then(parseM3uFeed)
    .catch(() => []);
  cache.set("pocket_m3u", { p, at: Date.now() });
  return p;
}

async function jioSource(id, { noproxy = false } = {}) {
  const list = await feed("").catch(() => []);
  const rows = Array.isArray(list) ? list : [];
  let ch = rows.find((c) => String(c.channel_id) === String(id));
  if (!ch) {
    const pRows = await pocketRows();
    ch = pRows.find((c) => String(c.channel_id) === String(id));
  }
  if (!ch) throw new Error("That channel is not in the list right now");

  const { url: cleanUrl, headers: pipeHeaders } = stripPipeHeaders(ch.channel_url || "");
  const parsedLic = parseLicenseKey(ch.license_url || ch.key, ch.keyId);
  const inlineDrm = parsedLic.clearKeys
    ? { clearKeys: parsedLic.clearKeys }
    : (parsedLic.keyId && parsedLic.key
      ? { keyId: parsedLic.keyId, key: parsedLic.key }
      : (ch.keyId && ch.key ? { keyId: ch.keyId, key: ch.key } : undefined));

  const needsResolver = /alex4528\.site/i.test(cleanUrl) || (Boolean(parsedLic.licenseUrl) && !inlineDrm);
  if (needsResolver) {
    const q = new URLSearchParams({
      feed: "jtv-resolve",
      url: cleanUrl,
      ...(parsedLic.licenseUrl ? { license: parsedLic.licenseUrl } : {}),
      ...(ch.user_agent ? { ua: ch.user_agent } : {}),
    });
    const info = await safeFetchJson(`${WORKER}?${q.toString()}&_=${Date.now()}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    const resolvedUrl = info.url || cleanUrl;
    const ua = info.ua || ch.user_agent || "";
    const cookie = String(info.cookie || ch.cookie || "");
    const jioCookie = cookie.startsWith("__hdnea__=") ? cookie.slice("__hdnea__=".length) : cookie;
    const clearKeys = info.clearKeys && Object.keys(info.clearKeys).length ? info.clearKeys : null;
    const drm = clearKeys ? { clearKeys } : inlineDrm;
    const needsNoOriginProxy = !noproxy && /jiotvmblive\.cdn\.jio\.com/i.test(resolvedUrl);

    if (isDash(resolvedUrl)) {
      return {
        kind: "dash",
        url: resolvedUrl,
        drm,
        ...(jioCookie ? { jioCookie } : {}),
        ...(needsNoOriginProxy ? { proxy: { base: VERCEL_PROXY, ...(ua ? { ua } : {}), noref: 1 } } : {}),
        title: ch.channel_name,
        poster: ch.channel_logo,
      };
    }
    return {
      kind: "hls",
      url: resolvedUrl,
      ...(needsNoOriginProxy
        ? { proxy: { base: VERCEL_PROXY, ...(ua ? { ua } : {}), ...(cookie ? { cookie } : {}), noref: 1 } }
        : {}),
      title: ch.channel_name,
      poster: ch.channel_logo,
    };
  }

  const cookie = String(ch.cookie || pipeHeaders.cookie || "");
  /* Each channel's access token runs out a few hours after the list was
     made, and the list is only as fresh as its source. An expired one is
     refused by Jio and surfaced as a bare Shaka error, so say what it is
     instead of trying. */
  const exp = Number(ch.expire_time || (cookie.match(/exp=(\d{10})/) || [])[1] || 0);
  if (ch.token_expired === true || (exp && exp * 1000 < Date.now())) {
    throw new Error("This channel is temporarily unavailable — its stream link has expired and hasn't been renewed yet. Please try again later.");
  }
  const jioCookie = cookie.startsWith("__hdnea__=") ? cookie.slice("__hdnea__=".length) : cookie;
  const kind = isDash(cleanUrl) ? "dash" : "hls";
  return {
    kind,
    url: cleanUrl,
    ...(inlineDrm ? { drm: inlineDrm } : {}),
    ...(jioCookie ? { jioCookie } : {}),
    title: ch.channel_name,
    poster: ch.channel_logo,
  };
}

/* ── Allrounder 2.0 Sports Channels ─────────────────────────────────────── */

function parseClearKeys(rawKey, rawKeyId) {
  const out = {};
  const entries = Array.isArray(rawKey) ? rawKey : [rawKey];
  for (const entry of entries) {
    if (entry == null) continue;
    const text = String(entry).trim();
    if (!text || /^(null|undefined)$/i.test(text)) continue;
    if (text.includes(":")) {
      const [kid = "", key = ""] = text.split(":");
      const nk = kid.replace(/-/g, "").toLowerCase().trim();
      const nv = key.replace(/-/g, "").toLowerCase().trim();
      if (nk && nv) out[nk] = nv;
    } else if (rawKeyId) {
      const nk = String(rawKeyId).replace(/-/g, "").toLowerCase().trim();
      const nv = text.replace(/-/g, "").toLowerCase().trim();
      if (nk && nv) out[nk] = nv;
    }
  }
  return Object.keys(out).length ? out : null;
}

async function fetchFreshSportsFeed() {
  const ts = Date.now();
  const urls = [`${WORKER}?feed=sports&_=${ts}`, `${ALLROUNDER_SPORTS_URL}?_=${ts}`];
  let lastErr = null;
  for (const u of urls) {
    try {
      const res = await fetch(u, { cache: "no-store", signal: AbortSignal.timeout(15000) });
      if (!res.ok) { lastErr = new Error(`sports feed ${res.status}`); continue; }
      const body = await res.json();
      const rows = Array.isArray(body) ? body : body?.channels;
      if (Array.isArray(rows) && rows.length) return rows;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error("Unable to fetch sports channel feed");
}

async function sportsSource(id, { noproxy = false } = {}) {
  const rows = await fetchFreshSportsFeed();
  const ch = rows.find((c) => String(c.channel_id ?? c.id) === String(id));
  if (!ch) throw new Error("That sports channel is not in the feed right now");

  const url = String(ch.channel_url || ch.stream_url || ch.url || "").trim();
  if (!url) throw new Error("No stream URL available for this channel");

  const cookie = String(ch.cookie || "").trim();
  const exp = Number(ch.expire_time || ch.cookie_expire || (cookie.match(/exp=(\d{10})/) || [])[1] || 0);
  if (ch.token_expired === true || (exp && exp * 1000 < Date.now())) {
    throw new Error("This channel is temporarily unavailable — its stream link has expired and hasn't been renewed yet.");
  }

  const clearKeys = (ch.clearKeys && Object.keys(ch.clearKeys).length ? ch.clearKeys : null)
    || parseClearKeys(ch.key, ch.keyId || ch.key_id);
  const title = ch.channel_name || ch.name || "Sports";
  const poster = ch.channel_logo || ch.logo || "";
  const jioCookie = cookie.startsWith("__hdnea__=") ? cookie.slice("__hdnea__=".length) : cookie;

  if (isDash(url)) {
    return {
      kind: "dash",
      url,
      ...(clearKeys ? { drm: { clearKeys } } : {}),
      ...(jioCookie ? { jioCookie } : {}),
      title,
      poster,
    };
  }
  return {
    kind: "hls",
    url,
    ...(!noproxy && cookie ? { proxy: { base: WORKER, cookie } } : {}),
    title,
    poster,
  };
}

/* ── the one entry point ────────────────────────────────────────────────── */

/* `item` is what the page already has in hand — a fixture carries its URL, a
   channel only its id. Prime is deliberately absent: its keys are decryption
   keys for a paid service's DRM, which this site does not unwrap. */
/* A fixture named only by its id — which is all a saved link carries — is
   looked up in its feed first, so a link and a card in hand end up the same. */
async function liveFixtures(tabKey) {
  let q;
  if (tabKey === "fc")           q = "?feed=fancode";
  else if (tabKey === "willow")  q = "?feed=willow";
  else if (tabKey === "prime")   q = "?feed=prime";
  else if (tabKey === "cricket") q = "?feed=cricket";
  else                           q = "?feed=sonyliv";
  const body = await feed(q);
  return Array.isArray(body) ? body : (body.live || []);
}

async function findFixture(tabKey, id) {
  const hit = (await liveFixtures(tabKey)).find((m) => String(m.id) === String(id));
  if (!hit) throw new Error("That match is not live any more");
  return hit;
}

/* The other commentaries of the same match. Each language is its own stream
   with its own id, the id differing only in its suffix, so siblings are the
   live fixtures that share everything before it. Worked out here rather than
   by whoever opened the player, so a hero slide, a card and a saved link all
   offer the same choice without any of them knowing there was one. */
/* A feed can list a commentary whose link is dead at the source — SonyLiv's
   Tamil answered 400 from every address, home lines included. Picked from the
   menu, it spent half a minute in retries before the player gave up. So each
   sibling's playlist is asked for once, through the relay (which also warms
   it), and one the CDN refuses outright is left off the menu. A slow or
   unreachable answer keeps it: only a definite no hides a language. */
const probed = new Map();                    // url -> { ok, at }
async function alive(url) {
  const hit = probed.get(url);
  if (hit && Date.now() - hit.at < 2 * 60_000) return hit.ok;
  let ok = true;
  try {
    const r = await fetch(`${PROXY}?url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(6000) });
    if (r.status >= 400 && r.status < 500) ok = false;
  } catch { /* slow is not dead */ }
  probed.set(url, { ok, at: Date.now() });
  return ok;
}

async function siblingLanguages(tabKey, id) {
  if (!langCode(id)) return [];
  const base = baseId(id);
  const seen = new Set();
  const rows = (await liveFixtures(tabKey))
    .filter((m) => baseId(m.id) === base && langCode(m.id))
    .filter((m) => (seen.has(langCode(m.id)) ? false : (seen.add(langCode(m.id)), true)));
  const live = tabKey === "sony"
    ? await Promise.all(rows.map((m) => (m.url ? alive(m.url) : true)))
    : rows.map(() => true);
  return rows.filter((_, i) => live[i])
    .map((m) => ({ code: langCode(m.id), label: langName(langCode(m.id)), id: m.id }));
}

/* The links the site already builds point at the player page with the tab
   and item in the query. Read here, so every caller that passes one plays in
   AnchorHD's own player without having to change what it passes. */
export function parseSourceLink(link) {
  try {
    const u = new URL(link);
    const tabKey = u.searchParams.get("tab");
    const id = u.searchParams.get("id");
    const srv = u.searchParams.get("srv");
    const name = u.searchParams.get("n");
    const noproxy = u.searchParams.get("noproxy") === "1";
    return tabKey ? { tabKey, id, ...(srv !== null ? { srv } : {}), ...(name ? { name } : {}), ...(noproxy ? { noproxy: true } : {}) } : null;
  } catch { return null; }
}

export async function resolveChannelSource(ch, bundleMeta) {
  if (!ch) return null;
  warmProxy();

  // Hotstar channel
  if (ch.id && (bundleMeta?.name?.toLowerCase().includes("hotstar") || ch.url?.includes("hotstar") || String(ch.id).startsWith("bb-"))) {
    return hotstarSource(ch.id);
  }

  // JioTV channel
  if (ch.channel_id) {
    return jioSource(ch.channel_id);
  }

  // Direct channel URL
  const url = ch.url || ch.channel_url || ch.stream_url;
  if (!url) throw new Error("No stream URL available for this channel");

  const drm = (ch.keyId || ch.key_id) && (ch.key || ch.key_value)
    ? {
        keyId: String(ch.keyId || ch.key_id).replace(/-/g, "").toLowerCase().trim(),
        key: String(ch.key || ch.key_value).replace(/-/g, "").toLowerCase().trim(),
      }
    : undefined;

  const isDash = /\.mpd(\?|$)/i.test(String(url));

  return {
    kind: isDash ? "dash" : "hls",
    url,
    drm,
    proxy: ch.proxy || { base: WORKER },
    title: ch.name || ch.title,
    poster: ch.logo || ch.image,
  };
}

export async function resolveSource({ tabKey, id, srv, name, noproxy = false, item }) {
  if (!noproxy) warmProxy();
  switch (tabKey) {
    case "sony":
    case "fc":
    case "willow":
    case "prime":
    case "cricket": {
      /* Willow, Prime, and Cricket fixtures carry real stream URLs when live.
         Upcoming ones have no URL; the proxy will still be warmed up. */
      let fx = item?.url ? item : await findFixture(tabKey, id);
      /* Language siblings only apply to Sony/FanCode feeds. */
      if (tabKey !== "willow" && tabKey !== "prime" && tabKey !== "cricket") {
        const languages = await siblingLanguages(tabKey, fx.id).catch(() => []);
        /* Opened on a commentary that is dead at the source (a card for the
           Tamil feed): start on one that plays instead of retrying a 400. */
        if (langCode(fx.id) && languages.length && !languages.some((l) => l.id === fx.id)) {
          const pick = languages.find((l) => l.code === "ENG") || languages[0];
          fx = await findFixture(tabKey, pick.id).catch(() => fx);
        }
        const src = fixtureSource(tabKey, fx, srv);
        return languages.length > 1 ? { ...src, lang: langCode(fx.id), languages } : src;
      }
      return fixtureSource(tabKey, fx, srv);
    }
    case "sportlink": {
      const { live } = await fetchSportlinkCricket();
      const fx = item?.url ? item : live.find((m) => String(m.id) === String(id));
      if (!fx) throw new Error("That match is not live any more");
      const chosen = (srv != null && fx.sources?.[Number(srv)]) || fx.sources?.[0];
      if (!chosen?.src) throw new Error("No stream available for this match");
      return {
        kind: chosen.kind === "dash" ? "dash" : "hls",
        url: chosen.src,
        ...(chosen.drm ? { drm: chosen.drm } : {}),
        title: fx.name,
        poster: fx.poster || fx.teamAFlag || "",
      };
    }
    case "bb":
      return hotstarSource(id || item?.id);
    case "live":
      return jioSource(id || item?.id, { noproxy });
    case "sports":
      return sportsSource(id || item?.id, { noproxy });
    case "tgtv":
      return fetchTgTvStream(id || item?.id, name || item?.name || "", { srv });
    default:
      throw new Error(`Nothing plays from "${tabKey}" here`);
  }
}
