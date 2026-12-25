import React, { useState, useEffect, useCallback, useMemo } from "react";
import { supabase } from "../utils/supabaseClient";
import LiveTvBrowse from "../components/livetv/LiveTvBrowse";
import LiveViewer from "../components/LiveViewer";
import LiveNowRow from "../components/LiveNowRow";
import { categoryOf, languageOf, displayName, isHD } from "../utils/channelMeta";
import { isFancodeChannel } from "../utils/tgTv";
import {
  warmPlayer,
  safeFetchJson,
  stripPipeHeaders,
  parseLicenseKey,
  parseM3uFeed,
} from "../utils/liveSources";
import { backendUrl } from "../utils/api";

// ─── Design Tokens ────────────────────────────────────────────────────────────
const tokens = {
  bg: {
    base: "#07070f",
    surface: "rgba(255,255,255,0.03)",
    glass: "rgba(255,255,255,0.055)",
    overlay: "rgba(7,7,15,0.96)",
  },
  border: {
    subtle: "rgba(255,255,255,0.06)",
    default: "rgba(255,255,255,0.10)",
    strong: "rgba(255,255,255,0.18)",
  },
  text: {
    primary: "#f4f4f6",
    secondary: "rgba(244,244,246,0.55)",
    muted: "rgba(244,244,246,0.28)",
  },
  accent: {
    red: "#f03e3e",
    redDim: "rgba(240,62,62,0.14)",
    redBorder: "rgba(240,62,62,0.32)",
  },
  radius: { sm: 8, md: 12, lg: 16, xl: 20, full: 9999 },
  shadow: {
    card: "0 4px 24px rgba(0,0,0,0.35), 0 1px 0 rgba(255,255,255,0.04) inset",
    glow: "0 0 0 2px rgba(240,62,62,0.2), 0 4px 24px rgba(240,62,62,0.12)",
    modal: "0 24px 80px rgba(0,0,0,0.7)",
  },
};

// ─── Category Palette ─────────────────────────────────────────────────────────
const CAT_CONFIG = {
  "Live Sports": { color: "#f97316", bg: "rgba(249,115,22,0.12)", border: "rgba(249,115,22,0.28)" },
  Sports: { color: "#3b82f6", bg: "rgba(59,130,246,0.12)", border: "rgba(59,130,246,0.28)" },
  News: { color: "#ef4444", bg: "rgba(239,68,68,0.12)", border: "rgba(239,68,68,0.28)" },
  Entertainment: { color: "#a855f7", bg: "rgba(168,85,247,0.12)", border: "rgba(168,85,247,0.28)" },
  Movies: { color: "#f59e0b", bg: "rgba(245,158,11,0.12)", border: "rgba(245,158,11,0.28)" },
  Kids: { color: "#ec4899", bg: "rgba(236,72,153,0.12)", border: "rgba(236,72,153,0.28)" },
  Music: { color: "#10b981", bg: "rgba(16,185,129,0.12)", border: "rgba(16,185,129,0.28)" },
  Knowledge: { color: "#06b6d4", bg: "rgba(6,182,212,0.12)", border: "rgba(6,182,212,0.28)" },
  Devotional: { color: "#eab308", bg: "rgba(234,179,8,0.12)", border: "rgba(234,179,8,0.28)" },
  Other: { color: "#6b7280", bg: "rgba(107,114,128,0.12)", border: "rgba(107,114,128,0.28)" },
};
function getCat(cat) { return CAT_CONFIG[cat] || CAT_CONFIG.Other; }

// ─── SVG Icon Library ─────────────────────────────────────────────────────────
const Icon = {
  Back: (p) => (
    <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M19 12H5M12 19l-7-7 7-7" />
    </svg>
  ),
  Search: (p) => (
    <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" />
    </svg>
  ),
  X: (p) => (
    <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  ),
  Tv: (p) => (
    <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="7" width="20" height="15" rx="2" /><path d="M17 2l-5 5-5-5" />
    </svg>
  ),
  Play: (p) => (
    <svg {...p} viewBox="0 0 24 24" fill="currentColor">
      <path d="M8 5v14l11-7z" />
    </svg>
  ),
  Channels: (p) => (
    <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="3" width="20" height="14" rx="2" /><line x1="8" y1="21" x2="16" y2="21" /><line x1="12" y1="17" x2="12" y2="21" />
    </svg>
  ),
  ChevronDown: (p) => (
    <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m6 9 6 6 6-6" />
    </svg>
  ),
  Signal: (p) => (
    <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 20h.01M7 20v-4M12 20V10M17 20V4M22 20v-8" />
    </svg>
  ),
  Sports: (p) => (
    <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" /><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" /><path d="M2 12h20" />
    </svg>
  ),
  News: (p) => (
    <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 0-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2" />
      <path d="M18 14h-8M15 18h-5M10 6h8v4h-8z" />
    </svg>
  ),
  Film: (p) => (
    <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2" y="2" width="20" height="20" rx="2.18" /><path d="M7 2v20M17 2v20M2 12h20M2 7h5M2 17h5M17 17h5M17 7h5" />
    </svg>
  ),
  Music: (p) => (
    <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />
    </svg>
  ),
  Kids: (p) => (
    <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2a5 5 0 1 0 0 10A5 5 0 0 0 12 2zM4 22c0-4.4 3.6-8 8-8s8 3.6 8 8" />
    </svg>
  ),
  AlertCircle: (p) => (
    <svg {...p} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" />
    </svg>
  ),
};

const CAT_ICONS = {
  "Live Sports": Icon.Sports,
  Sports: Icon.Sports,
  News: Icon.News,
  Entertainment: Icon.Film,
  Movies: Icon.Film,
  Music: Icon.Music,
  Kids: Icon.Kids,
};
function getCatIcon(cat) { return CAT_ICONS[cat] || Icon.Tv; }

// ─── XOR helpers (for admin bundle_url decoding) ──────────────────────────────
const _SK = "sx2025xjio";
function _xor(str, k) {
  let r = "";
  for (let i = 0; i < str.length; i++)
    r += String.fromCharCode(str.charCodeAt(i) ^ k.charCodeAt(i % k.length));
  return r;
}
function dob(s) {
  if (!s) return "";
  try { let t = s.replace(/-/g, "+").replace(/_/g, "/"); while (t.length % 4) t += "="; return decodeURIComponent(escape(_xor(atob(t), _SK))); }
  catch { try { return atob(s); } catch { return s; } }
}

/**
 * Decode a bundle URL into { title, channels, ids, _format }
 * Handles both:
 *   - Legacy:   { title, channels: [{name,url,keyId,key,cookie,logo}] }
 *   - Permanent:{ title, ids: ["ch_id_1", ...] }  ← needs live feed resolution
 */
function parseBundleUrl(bundleUrl) {
  try {
    const raw = String(bundleUrl || "").trim();
    if (!raw || raw.includes("tab=fc")) return null;

    if (raw.includes("tab=live")) {
      return { title: "Live TV", _format: "tab_live", channels: [] };
    }

    const params = new URLSearchParams(new URL(raw).search);
    const encoded = params.get("bundle");
    /* A ?tab=sony / ?tab=fc row names a fixture feed, not a channel list —
       LiveTabsSection renders those. Nothing for this page to decode. */
    if (!encoded) return null;
    const decoded = JSON.parse(dob(decodeURIComponent(encoded)));
    if (!decoded) return null;

    if (decoded.channels && decoded.channels.length > 0) {
      return { ...decoded, _format: "legacy" };
    }
    if (decoded.ids && decoded.ids.length > 0) {
      return { ...decoded, _format: "permanent", channels: [] }; // channels resolved later
    }
    return null;
  } catch { return null; }
}

const PLAYER = "https://m3u8-player-orcin.vercel.app/";
const solo = (qs) => `${PLAYER}?${qs}${qs ? "&" : ""}solo=1`;

const DEAD_LIVE_HOSTS = new Set([
  "202.70.146.135",
  "103.159.180.34",
  "149.71.34.166",
  "d1g8wgjurz8via.cloudfront.net",
  "hjh-545.pages.dev",
  "d2o8pibksxtln6.cloudfront.net",
  "stream.onecloudlive.in",
  "ipcloud.live",
  "spserver.sscast2u.in",
  "stream.zenolive.com",
  "stream.zeno.fm",
  "linearjitp-playback.astro.com.my",
  "onekey.virey40690.workers.dev",
  "mumbai-edge.smartplaytv.in",
  "legitpro.co.in",
  "clarity1-tv.vercel.app",
  "sonyliv.joker-verse.workers.dev",
  "jiotvmblive.cdn.jio.com",
  "z5.tsiqtv.xyz",
]);

function isPlayableLiveUrl(rawUrl) {
  const { url } = stripPipeHeaders(rawUrl || "");
  if (!url) return false;
  const requireHttps = typeof window !== "undefined" && window.location?.protocol === "https:";
  if (requireHttps ? !/^https:\/\//i.test(url) : !/^https?:\/\//i.test(url)) return false;
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (DEAD_LIVE_HOSTS.has(host) || /\.sunnxt\.com$/i.test(host)) return false;
  } catch {
    return false;
  }
  return true;
}

function channelToSourceItem(ch, label = "Live") {
  const { url: cleanUrl } = stripPipeHeaders(ch?.url || ch?.channel_url || "");
  if (!cleanUrl) return null;
  if (/alex4528\.site/i.test(cleanUrl) && ch?.id) {
    return { label, src: solo(`tab=live&id=${encodeURIComponent(ch.id)}`) };
  }
  const parsedLic = parseLicenseKey(ch?.license_url || ch?.key, ch?.keyId);
  const drm = ch?.clearKeys
    ? { clearKeys: ch.clearKeys }
    : (parsedLic.clearKeys
      ? { clearKeys: parsedLic.clearKeys }
      : (parsedLic.keyId && parsedLic.key
        ? { keyId: parsedLic.keyId, key: parsedLic.key }
        : (ch?.keyId && ch?.key ? { keyId: ch.keyId, key: ch.key } : undefined)));
  const cookie = String(ch?.cookie || "");
  const jioCookie = cookie.startsWith("__hdnea__=") ? cookie.slice("__hdnea__=".length) : cookie;
  const kind = /\.mpd(\?|$)/i.test(cleanUrl) ? "dash" : "hls";
  return {
    label,
    src: cleanUrl,
    kind,
    ...(drm ? { drm } : {}),
    ...(jioCookie ? { jioCookie } : {}),
  };
}

function buildViewerTarget(channel) {
  if (!channel) return null;
  const rawUrl = String(channel.url || "").trim();

  if (rawUrl.includes("tab=") && rawUrl.includes("id=")) {
    try {
      const u = new URL(rawUrl.startsWith("http") ? rawUrl : `https://dummy.com${rawUrl.startsWith("/") ? "" : "/"}${rawUrl}`);
      const tab = u.searchParams.get("tab");
      const id = u.searchParams.get("id");
      if (tab && id) {
        return { src: solo(`tab=${encodeURIComponent(tab)}&id=${encodeURIComponent(id)}`) };
      }
    } catch { /* ignore malformed bundle link */ }
  }

  const item = channelToSourceItem(channel, "Live");
  if (item) {
    return item.src.includes("tab=live") ? { src: item.src } : { sources: [item] };
  }

  if (channel.id && (channel._format === "tab_live" || !rawUrl)) {
    return { src: solo(`tab=live&id=${encodeURIComponent(channel.id)}`) };
  }

  return null;
}

// ─── Live feed fetchers ───────────────────────────────────────────────────────
const OLD_JSON = "https://binge-giotv.pages.dev/data/id.json";
const NEW_JSON = "https://jtv-proxy.sanjusanjay0444.workers.dev/";
const JIN_M3U = "https://raw.githubusercontent.com/maybetv/jojo/main/jin.m3u";
const POCKET_M3U = "https://raw.githubusercontent.com/maybetv/jojo/main/pocket.m3u";
const CLARITY_M3U = "https://raw.githubusercontent.com/maybetv/jojo/main/Clarity.m3u";
const IPTV_ORG_IN_M3U = "https://iptv-org.github.io/iptv/countries/in.m3u";
const ALLROUNDER_SPORTS =
  "https://raw.githubusercontent.com/dilzyking/allrounder2.0/refs/heads/main/api/sports.json";

function normalizeFeedChannel(ch) {
  const clean = (v) => v == null || String(v).toLowerCase() === "null" ? "" : String(v);
  const { url: cleanUrl, headers } = stripPipeHeaders(ch.channel_url || ch.stream_url || ch.url || "");
  const parsedLic = parseLicenseKey(ch.license_url || ch.key, ch.keyId || ch.key_id);
  const cookie = clean(ch.cookie) || headers.cookie || "";
  return {
    id: clean(ch.channel_id || ch.id),
    name: ch.channel_name || ch.name || "Channel",
    url: cleanUrl,
    keyId: clean(parsedLic.keyId || ch.keyId || ch.key_id),
    key: clean(parsedLic.key || ch.key),
    clearKeys: ch.clearKeys || parsedLic.clearKeys || null,
    license_url: parsedLic.licenseUrl || clean(ch.license_url),
    user_agent: clean(ch.user_agent || headers.ua),
    cookie,
    expire_time: clean(ch.expire_time),
    token_expired: ch.token_expired === true,
    logo: ch.channel_logo || ch.logo || "",
    group: clean(ch.channel_group || ch.group || ch.category),
    langHint: clean(ch.tvg_language),
  };
}

let _chMapCache = null;
let _chListCache = null;
let _chMapPromise = null;
let _chMapFetchedAt = 0;

async function loadFeedList(force = false) {
  if (!force && _chListCache && Date.now() - _chMapFetchedAt < 60_000) {
    return { map: _chMapCache, list: _chListCache };
  }
  if (_chMapPromise) return _chMapPromise;
  _chMapPromise = (async () => {
    const jsonUrls = [OLD_JSON, NEW_JSON];
    const m3uUrls = [POCKET_M3U, JIN_M3U, CLARITY_M3U];

    const [jsonRes, m3uRes] = await Promise.all([
      Promise.allSettled(jsonUrls.map(async (url) => {
        const data = await safeFetchJson(`${url}${url.includes("?") ? "&" : "?"}_=${Date.now()}`, {
          cache: "no-store",
          signal: AbortSignal.timeout(15000),
        });
        const rows = Array.isArray(data) ? data : data?.channels;
        if (!Array.isArray(rows)) throw new Error("Invalid channel feed");
        return rows.map(normalizeFeedChannel);
      })),
      Promise.allSettled(m3uUrls.map(async (url) => {
        const res = await fetch(`${url}?_=${Date.now()}`, {
          cache: "no-store",
          signal: AbortSignal.timeout(15000),
        });
        if (!res.ok) throw new Error(`M3U HTTP ${res.status}`);
        const text = await res.text();
        return parseM3uFeed(text).map(normalizeFeedChannel);
      })),
    ]);

    const nowSec = Date.now() / 1000;
    const map = {};
    const list = [];
    const seenUrl = new Set();

    const pushRow = (ch, allowForMap) => {
      if (!ch?.url) return;
      const exp = Number(ch.expire_time || (String(ch.cookie || "").match(/exp=(\d{10})/) || [])[1] || 0);
      if (ch.token_expired || (exp > 0 && exp <= nowSec)) return;
      if (allowForMap && ch.id) map[ch.id] = ch;
      if (!isPlayableLiveUrl(ch.url)) return;
      const key = `${ch.name.toLowerCase().trim()}|${ch.url}`;
      if (seenUrl.has(key)) return;
      seenUrl.add(key);
      list.push(ch);
    };

    // Prioritize pocket -> jin -> NEW_JSON -> Clarity -> OLD_JSON
    for (const res of m3uRes) {
      if (res.status === "fulfilled") {
        for (const ch of res.value) pushRow(ch, false);
      }
    }
    for (const res of jsonRes) {
      if (res.status === "fulfilled") {
        for (const ch of res.value) pushRow(ch, true);
      }
    }

    if (!list.length && !Object.keys(map).length) {
      throw new Error("Unable to fetch channel feed. Please retry.");
    }
    _chMapCache = map;
    _chListCache = list;
    _chMapFetchedAt = Date.now();
    return { map, list };
  })();
  try { return await _chMapPromise; }
  finally { _chMapPromise = null; }
}

async function getChMap(force = false) {
  const { map } = await loadFeedList(force);
  return map;
}

/**
 * Build a logo map keyed by channel name for enriching legacy bundles.
 */
async function fetchLogoMap() {
  const map = {};
  try {
    const { list } = await loadFeedList();
    list.forEach((ch) => {
      if (ch.name && ch.logo) map[ch.name.trim()] = ch.logo;
    });
  } catch (e) { console.warn("fetchLogoMap failed", e); }
  return map;
}

function enrichChannels(channels, logoMap) {
  return channels.map((ch) => ({ ...ch, logo: ch.logo || logoMap[ch.name?.trim()] || "" }));
}

/**
 * Resolve a parsed bundle:
 * - legacy format:   enrich logos from the live feed
 * - permanent format: look up each ID in the live feed for fresh keys + logos
 */
async function resolveBundle(parsed, logoMap) {
  if (!parsed) return null;

  if (parsed._format === "tab_live") {
    try {
      const { list } = await loadFeedList();
      const channels = (list || []).map((ch) => ({
        ...ch,
        _format: "tab_live",
      }));
      return { ...parsed, channels: enrichChannels(channels, logoMap) };
    } catch (e) {
      console.error("Failed to resolve tab_live channels:", e);
      return null;
    }
  }

  if (parsed._format === "legacy") {
    // Try to refresh keys from live feed by name match
    let nameMap = {};
    try {
      const chMap = await getChMap();
      Object.values(chMap).forEach((ch) => { nameMap[ch.name] = ch; });
    } catch { /* fallback to bundled stream */ }
    const refreshed = parsed.channels.map((ch) => {
      const live = nameMap[ch.name];
      return live ? { ...live, logo: live.logo || ch.logo } : ch;
    });
    return { ...parsed, channels: enrichChannels(refreshed, logoMap) };
  }

  if (parsed._format === "permanent") {
    const chMap = await getChMap();
    const channels = parsed.ids.map((id) => chMap[id]).filter(Boolean);
    return { ...parsed, channels };
  }

  return null;
}

// ─── Global CSS ───────────────────────────────────────────────────────────────
/* Scoped to this page, not the document.
 *
 * The reset below used to be written as a bare `*`, which reaches everything
 * on screen — including the nav rail, which is rendered outside this page and
 * positioned fixed. Zeroing its padding and margin left the rail collapsed and
 * the page appearing to run over it, but only while this route was open, which
 * made it look like a layout bug here rather than a stylesheet reaching out.
 *
 * Everything is prefixed with .lc-page so it stops at this page's own subtree.
 * The font import stays at the top: @import is only valid before other rules. */
const GLOBAL_CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap');
  /* In Tailwind's base layer: a reset outside any layer beats every utility,
     whatever its specificity, and wiped the spacing of the Tailwind parts. */
  @layer base {
    .lc-page, .lc-page *, .lc-page *::before, .lc-page *::after { box-sizing: border-box; margin: 0; padding: 0; }
  }

  @keyframes spin       { to { transform: rotate(360deg) } }
  @keyframes pulse-dot  { 0%,100%{opacity:1;transform:scale(1)} 50%{opacity:.5;transform:scale(.85)} }
  @keyframes fade-up    { from{opacity:0;transform:translateY(10px)} to{opacity:1;transform:translateY(0)} }
  @keyframes shimmer    { 0%{background-position:-600px 0} 100%{background-position:600px 0} }
  @keyframes slide-down { from{opacity:0;transform:translateY(-6px)} to{opacity:1;transform:translateY(0)} }

  .lc-page ::-webkit-scrollbar        { width:4px;height:4px }
  .lc-page ::-webkit-scrollbar-track  { background:transparent }
  .lc-page ::-webkit-scrollbar-thumb  { background:rgba(255,255,255,0.1);border-radius:4px }

  .lc-page .ch-card {
    transition: transform 0.18s cubic-bezier(.34,1.56,.64,1),
                box-shadow 0.18s ease,
                border-color 0.18s ease,
                background 0.18s ease !important;
    cursor: pointer;
  }
  .lc-page .ch-card:hover:not(.active) {
    transform: translateY(-3px) scale(1.02);
    box-shadow: 0 12px 32px rgba(0,0,0,0.5) !important;
    border-color: rgba(255,255,255,0.14) !important;
    background: rgba(255,255,255,0.07) !important;
  }
  .lc-page .ch-card:active { transform: scale(0.97) !important; }

  .lc-page .cat-pill { transition: all 0.15s ease; cursor: pointer; }
  .lc-page .cat-pill:hover { filter: brightness(1.15); transform: translateY(-1px); }
  .lc-page .cat-pill:active { transform: scale(0.96); }

  .lc-page .strip-ch { transition: background 0.13s, border-color 0.13s; cursor: pointer; }
  .lc-page .strip-ch:hover:not(.active) { background: rgba(255,255,255,0.08) !important; }

  .lc-page .watch-btn {
    transition: transform 0.15s cubic-bezier(.34,1.56,.64,1), filter 0.15s;
    cursor: pointer;
  }
  .lc-page .watch-btn:hover { transform: scale(1.05); filter: brightness(1.12); }
  .lc-page .watch-btn:active { transform: scale(0.97); }

  .lc-page .collapse-btn { transition: all 0.15s; cursor: pointer; }
  .lc-page .collapse-btn:hover { background: rgba(255,255,255,0.1) !important; color: #f4f4f6 !important; }

  .lc-page .nav-input:focus {
    outline: none;
    border-color: rgba(240,62,62,0.55) !important;
    background: rgba(255,255,255,0.09) !important;
    box-shadow: 0 0 0 3px rgba(240,62,62,0.08);
  }

  .lc-page .shimmer-block {
    background: linear-gradient(90deg, rgba(255,255,255,0.04) 0%, rgba(255,255,255,0.09) 50%, rgba(255,255,255,0.04) 100%);
    background-size: 600px 100%;
    animation: shimmer 1.4s ease infinite;
  }
`;

// ─── Skeleton loader ──────────────────────────────────────────────────────────

const LiveChannelsPage = () => {
  const [bundles, setBundles] = useState([]);
  // resolvedBundles: Map<row.id, { ...parsedBundle, channels: [...] }>
  const [resolvedBundles, setResolvedBundles] = useState({});
  const [allChannels, setAllChannels] = useState([]);
  const [sports, setSports] = useState([]);
  const [iptv, setIptv] = useState([]);
  const [loading, setLoading] = useState(true);
  const [feedError, setFeedError] = useState(false);

  const [activeChannel, setActiveChannel] = useState(null);
  const [activeKey, setActiveKey] = useState(null);
  const [viewer, setViewer] = useState(null);   // { title, src, sources, poster }
  const watch = useCallback((title, src, poster) => setViewer({ title, src, poster }), []);

  useEffect(() => { warmPlayer(); }, []);

  // ── Boot: fetch channel feeds + admin bundles in parallel ───────────────────
  useEffect(() => {
    let alive = true;
    const ts = Date.now();

    const loadSports = async () => {
      for (const u of [`${NEW_JSON}?feed=sports&_=${ts}`, `${ALLROUNDER_SPORTS}?_=${ts}`]) {
        try {
          const b = await safeFetchJson(u, { cache: "no-store", signal: AbortSignal.timeout(15000) });
          const list = Array.isArray(b) ? b : b?.channels;
          if (Array.isArray(list) && list.length) return list;
        } catch { /* try fallback */ }
      }
      return [];
    };

    const loadIptv = async () => {
      const [apiRes, orgRes] = await Promise.allSettled([
        safeFetchJson(`${backendUrl}/api/iptv/channels`, { signal: AbortSignal.timeout(15000) }),
        fetch(`${IPTV_ORG_IN_M3U}?_=${ts}`, { signal: AbortSignal.timeout(15000) }).then((r) => (r.ok ? r.text() : "")),
      ]);
      const out = [];
      if (apiRes.status === "fulfilled" && Array.isArray(apiRes.value?.channels)) {
        for (const c of apiRes.value.channels) {
          const streams = (c?.streams || []).filter((s) => isPlayableLiveUrl(s?.url));
          if (streams.length) out.push({ ...c, streams });
        }
      }
      if (orgRes.status === "fulfilled" && orgRes.value) {
        const parsed = parseM3uFeed(orgRes.value);
        for (const c of parsed) {
          if (!isPlayableLiveUrl(c.channel_url)) continue;
          const cleanTitle = String(c.channel_name || "").replace(/\s*\(\d{3,4}p\)\s*$/i, "").trim();
          out.push({
            name: cleanTitle || c.channel_name,
            logo: c.channel_logo || "",
            category: c.channel_group || "",
            provider: "iptv-org",
            streams: [{ label: "Server 1", url: c.channel_url }],
          });
        }
      }
      return out;
    };

    const loadJioAndBundles = async () => {
      const [mapRes, dbRes] = await Promise.allSettled([
        fetchLogoMap(),
        supabase
          .from("live_channel_bundles")
          .select("*")
          .eq("is_active", true)
          .order("created_at", { ascending: false }),
      ]);

      const logoMap = mapRes.status === "fulfilled" ? mapRes.value : {};
      const rows = dbRes.status === "fulfilled" && !dbRes.value?.error ? (dbRes.value.data || []) : [];

      const bundleRows = rows.filter((r) => !isFancodeChannel({ name: r?.title, category: r?.category }));
      if (!bundleRows.some((r) => String(r?.bundle_url || "").includes("tab=live"))) {
        bundleRows.unshift({
          id: "__live_tv__",
          title: "Live TV",
          bundle_url: "https://m3u8-player-orcin.vercel.app/?tab=live",
          is_active: true,
          _builtin: true,
        });
      }

      const resolved = {};
      const flat = [];
      await Promise.all(
        bundleRows.map(async (row) => {
          const parsed = parseBundleUrl(row.bundle_url);
          if (!parsed) return;
          const fullBundle = await resolveBundle(parsed, logoMap);
          if (!fullBundle?.channels?.length) return;
          const cleanChannels = fullBundle.channels.filter((ch) => !isFancodeChannel(ch));
          if (!cleanChannels.length) return;
          resolved[row.id] = { ...fullBundle, channels: cleanChannels };
          cleanChannels.forEach((ch) =>
            flat.push({ ...ch, _bundleMeta: row, _parsedBundle: resolved[row.id] })
          );
        })
      );

      return { bundleRows, resolved, flat };
    };

    (async () => {
      setLoading(true);
      try {
        const [jioRes, spRes, iptvRes] = await Promise.allSettled([
          loadJioAndBundles(),
          loadSports(),
          loadIptv(),
        ]);

        if (!alive) return;

        const jioData = jioRes.status === "fulfilled" ? jioRes.value : { bundleRows: [], resolved: {}, flat: [] };
        const spList = spRes.status === "fulfilled" ? spRes.value : [];
        const iptvList = iptvRes.status === "fulfilled" ? iptvRes.value : [];

        setBundles(jioData.bundleRows);
        setResolvedBundles(jioData.resolved);
        setAllChannels(jioData.flat);
        setSports(spList);
        setIptv(iptvList);

        const totalLoaded = jioData.flat.length + spList.length + iptvList.length;
        setFeedError(totalLoaded === 0);
      } catch (e) {
        if (alive) {
          console.error("LiveChannelsPage boot error:", e);
          setFeedError(true);
        }
      } finally {
        if (alive) setLoading(false);
      }
    })();

    return () => { alive = false; };
  }, []);

  const playChannel = useCallback((ch) => {
    const target = buildViewerTarget(ch);
    if (!target) return;
    setActiveChannel(ch);
    setViewer({ title: ch.name || "Live TV", poster: ch.logo || "", ...target });
  }, []);

  const playBundle = useCallback((row) => {
    const fullBundle = resolvedBundles[row.id];
    if (!fullBundle?.channels?.length) return;
    playChannel(fullBundle.channels[0]);
  }, [resolvedBundles, playChannel]);

  const liveTv = useMemo(() => {
    const normName = (s) => String(s || "").toLowerCase().replace(/\bsports\s+ten\b/g, "sports").replace(/\s+/g, " ").trim();
    const logoByName = new Map();
    for (const ch of allChannels) {
      if (ch?.name && ch?.logo) logoByName.set(normName(ch.name), ch.logo);
    }

    const sp = sports
      .filter((c) => (c?.channel_id || c?.id) && (c?.channel_url || c?.stream_url || c?.url) && !isFancodeChannel(c))
      .map((c) => {
        const cid = String(c.channel_id || c.id);
        const cname = String(c.channel_name || c.name || "Sports").trim();
        const logo = c.channel_logo || c.logo || logoByName.get(normName(cname)) || "";
        return {
          key: `sp:${cid}`, name: cname, rawName: cname, logo, group: "Sports",
          category: "Sports", lang: languageOf(cname), hd: isHD(cname),
          play: () => watch(cname, `${PLAYER}?tab=sports&id=${encodeURIComponent(cid)}&noproxy=1`, logo),
        };
      });

    // Group Jio/M3U channels by normalized name so alternate servers attach as
    // automatic backups in LiveViewer instead of showing duplicates.
    const jioByNorm = new Map();
    for (const ch of allChannels) {
      if (ch._parsedBundle?._format !== "tab_live" || isFancodeChannel(ch)) continue;
      const srcItem = channelToSourceItem(ch);
      if (!srcItem) continue;
      const n = normName(ch.name);
      const existing = jioByNorm.get(n);
      if (!existing) {
        jioByNorm.set(n, {
          key: `jio:${n}:${ch.id || jioByNorm.size}`,
          name: displayName(ch.name),
          rawName: ch.name,
          logo: ch.logo || logoByName.get(n) || "",
          group: ch.group || "",
          langHint: ch.langHint || "",
          items: [{ ...srcItem, label: "Server 1" }],
          ch,
        });
      } else {
        if (!existing.logo && ch.logo) existing.logo = ch.logo;
        if (!existing.items.some((s) => s.src === srcItem.src) && existing.items.length < 4) {
          existing.items.push({ ...srcItem, label: `Server ${existing.items.length + 1}` });
        }
      }
    }

    const jioMapped = [...jioByNorm.values()].map((entry) => ({
      key: entry.key,
      name: entry.name,
      rawName: entry.rawName,
      logo: entry.logo,
      group: entry.group,
      category: categoryOf(entry.rawName, entry.group),
      lang: entry.langHint || languageOf(entry.rawName, entry.group),
      hd: isHD(entry.rawName),
      play: () => {
        if (entry.items.length === 1 && entry.items[0].src.includes("tab=live")) {
          watch(entry.name, entry.items[0].src, entry.logo);
        } else {
          setViewer({ title: entry.name, sources: entry.items, poster: entry.logo });
        }
      },
    }));
    const filteredJio = sp.length
      ? jioMapped.filter((c) => c.category !== "Sports" || !sp.some((s) => normName(s.name) === normName(c.name)))
      : jioMapped;
    const mapped = [...sp, ...filteredJio];

    // Group open IPTV / iptv-org streams by normalized name and merge sources
    const iptByNorm = new Map();
    for (const c of iptv) {
      if (!c?.name || !c.streams?.length || isFancodeChannel(c)) continue;
      const n = normName(c.name);
      const cur = iptByNorm.get(n);
      if (!cur) {
        const sources = [];
        for (const s of c.streams) {
          if (!s?.url || sources.some((x) => x.src === s.url)) continue;
          sources.push({ label: s.label || `Server ${sources.length + 1}`, src: s.url });
        }
        if (!sources.length) continue;
        iptByNorm.set(n, {
          key: `iptv:${c.provider || "open"}:${n}:${iptByNorm.size}`,
          name: displayName(c.name),
          rawName: c.name,
          logo: c.logo || logoByName.get(n) || "",
          category: c.category === "Movie" ? "Movies" : categoryOf(c.name, c.category),
          lang: languageOf(c.name, c.category),
          hd: isHD(c.name),
          sources,
        });
      } else {
        if (!cur.logo && c.logo) cur.logo = c.logo;
        for (const s of c.streams) {
          if (s?.url && !cur.sources.some((x) => x.src === s.url) && cur.sources.length < 4) {
            cur.sources.push({ label: s.label || `Server ${cur.sources.length + 1}`, src: s.url });
          }
        }
      }
    }

    const ipt = [...iptByNorm.values()].map((c) => ({
      ...c,
      play: () => setViewer({ title: c.name, sources: c.sources, poster: c.logo }),
    }));

    const have = new Set(mapped.map((c) => normName(c.name)));
    return [...mapped, ...ipt.filter((c) => !have.has(normName(c.name)))];
  }, [sports, allChannels, watch, iptv]);

  const playTile = useCallback((c) => { setActiveKey(c.key); c.play(); }, []);

  // ── Loading ─────────────────────────────────────────────────────────────────
  if (loading) return (
    <div className="lc-page" style={{ minHeight: "100dvh", background: tokens.bg.base, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "Inter, system-ui, sans-serif" }}>
      <style>{GLOBAL_CSS}</style>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 20 }}>
        <div style={{ position: "relative", width: 56, height: 56 }}>
          <div style={{ position: "absolute", inset: 0, borderRadius: "50%", border: "2px solid rgba(240,62,62,0.2)", animation: "pulse-dot 1.4s ease infinite" }} />
          <div style={{
            width: 56, height: 56, borderRadius: "50%",
            background: "linear-gradient(135deg, rgba(240,62,62,0.2), rgba(240,62,62,0.05))",
            border: "1px solid rgba(240,62,62,0.25)",
            display: "flex", alignItems: "center", justifyContent: "center",
          }}>
            <Icon.Tv width={24} height={24} style={{ color: tokens.accent.red }} />
          </div>
        </div>
        <div style={{ textAlign: "center" }}>
          <p style={{ color: tokens.text.primary, fontSize: 15, fontWeight: 600, letterSpacing: "-0.01em" }}>Loading Live TV</p>
          <p style={{ color: tokens.text.muted, fontSize: 12, marginTop: 4 }}>Fetching channels & resolving bundles…</p>
        </div>
      </div>
    </div>
  );

  return (
    <div className="lc-page" style={{ minHeight: "100dvh", background: tokens.bg.base, color: tokens.text.primary, fontFamily: "Inter, system-ui, sans-serif" }}>
      <style>{GLOBAL_CSS}</style>

      {/* What the admin has on air, first. */}
      <LiveNowRow className="pt-5 pb-2 sm:pointer-fine:pl-[72px]" />

      {/* ══ FEED ERROR BANNER ════════════════════════════════════════════════ */}
      {feedError && (
        <div className="sm:pointer-fine:pl-[72px]">
        <div style={{
          display: "flex", alignItems: "center", gap: 10,
          padding: "10px 20px",
          background: "rgba(240,62,62,0.08)", borderBottom: `1px solid rgba(240,62,62,0.2)`,
          fontSize: 13, color: "rgba(248,113,113,0.9)",
        }}>
          <Icon.AlertCircle width={15} height={15} style={{ flexShrink: 0 }} />
          Could not reach the channel feed. Some bundles may not load. Check your connection and refresh.
        </div>
        </div>
      )}

      {/* ══ BROWSE ══════════════════════════════════════════════════════════
          Hero + Live TV by category, narrowed by language, and any admin
          bundles. Channels play natively in AnchorHD's LiveViewer (no embeds). */}
      <LiveTvBrowse channels={liveTv} activeKey={activeKey} onPlay={playTile} showHero>
        {bundles.filter((b) => !b._builtin && !b.bundle_url?.includes("tab=live") && resolvedBundles[b.id]?.channels?.length).map((row) => (
          <BundleSection key={row.id} row={row} parsed={resolvedBundles[row.id]} activeChannel={activeChannel}
            onPlayChannel={playChannel} onPlayBundle={playBundle} />
        ))}
      </LiveTvBrowse>

      <LiveViewer
        open={!!viewer}
        title={viewer?.title || ""}
        src={viewer?.src || ""}
        sources={viewer?.sources}
        poster={viewer?.poster}
        streamType="live_tv"
        section={activeChannel ? "Live Bundle" : "Live TV"}
        onClose={() => { setViewer(null); setActiveKey(null); setActiveChannel(null); }}
      />
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// EMPTY STATES
// ─────────────────────────────────────────────────────────────────────────────


// ─────────────────────────────────────────────────────────────────────────────
// BUNDLE SECTION
// ─────────────────────────────────────────────────────────────────────────────
const BundleSection = ({ row, parsed, activeChannel, onPlayChannel, onPlayBundle }) => {
  const [expanded, setExpanded] = useState(true);
  const channels = parsed.channels || [];
  const cfg = getCat(row.category);
  const CatIcon = getCatIcon(row.category);
  const hasActive = channels.some((ch) => ch.name === activeChannel?.name);

  return (
    <div style={{ marginBottom: 40, animation: "fade-up 0.22s ease" }}>
      <div style={{
        display: "flex", alignItems: "center", gap: 12, marginBottom: 16, flexWrap: "wrap",
        padding: "14px 18px",
        background: tokens.bg.surface,
        border: `1px solid ${tokens.border.subtle}`,
        borderRadius: tokens.radius.lg,
      }}>
        {row.thumbnail ? (
          <img src={row.thumbnail} alt={row.name}
            style={{ width: 40, height: 40, borderRadius: tokens.radius.md, objectFit: "cover", border: `1px solid ${tokens.border.default}`, flexShrink: 0 }}
            onError={(e) => e.target.style.display = "none"}
          />
        ) : (
          <div style={{
            width: 40, height: 40, borderRadius: tokens.radius.md,
            background: cfg.bg, border: `1px solid ${cfg.border}`,
            display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
          }}>
            <CatIcon width={18} height={18} style={{ color: cfg.color }} />
          </div>
        )}

        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <h2 style={{ fontSize: 15, fontWeight: 700, letterSpacing: "-0.01em", color: tokens.text.primary }}>{row.name}</h2>
            <span style={{ fontSize: 10, fontWeight: 700, color: cfg.color, background: cfg.bg, border: `1px solid ${cfg.border}`, padding: "2px 8px", borderRadius: tokens.radius.full, display: "flex", alignItems: "center", gap: 4 }}>
              <CatIcon width={10} height={10} />
              {row.category}
            </span>
            {hasActive && (
              <span style={{ fontSize: 10, fontWeight: 700, color: tokens.accent.red, background: tokens.accent.redDim, border: `1px solid ${tokens.accent.redBorder}`, padding: "2px 8px", borderRadius: tokens.radius.full, display: "flex", alignItems: "center", gap: 4 }}>
                <span style={{ width: 5, height: 5, borderRadius: "50%", background: tokens.accent.red, animation: "pulse-dot 1.5s ease infinite" }} />
                Now Playing
              </span>
            )}
          </div>
          <div style={{ fontSize: 11, color: tokens.text.muted, marginTop: 3 }}>{channels.length} channels</div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
          <button
            className="watch-btn"
            onClick={() => onPlayBundle(row)}
            style={{
              display: "flex", alignItems: "center", gap: 7,
              background: "linear-gradient(135deg, #f03e3e, #c92a2a)",
              boxShadow: "0 2px 12px rgba(240,62,62,0.35)",
              border: "none", color: "#fff", borderRadius: tokens.radius.full,
              padding: "8px 18px", fontSize: 12, fontWeight: 700,
            }}
          >
            <Icon.Play width={11} height={11} />
            Watch
          </button>
          <button
            className="collapse-btn"
            onClick={() => setExpanded(!expanded)}
            style={{
              background: tokens.bg.glass, border: `1px solid ${tokens.border.default}`,
              color: tokens.text.secondary, borderRadius: tokens.radius.full,
              padding: "8px 14px", fontSize: 12, fontWeight: 500,
              display: "flex", alignItems: "center", gap: 5,
            }}
          >
            <Icon.ChevronDown width={12} height={12} style={{ transform: expanded ? "rotate(180deg)" : "none", transition: "transform 0.2s" }} />
            {expanded ? "Hide" : "Show"}
          </button>
        </div>
      </div>

      <div style={{ height: 1, background: `linear-gradient(90deg, ${cfg.border} 0%, transparent 70%)`, marginBottom: 16 }} />

      {expanded && (
        <ChannelGrid
          channels={channels}
          activeChannel={activeChannel}
          onPlay={(ch) => onPlayChannel(ch, row, parsed)}
        />
      )}
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// CHANNEL GRID
// ─────────────────────────────────────────────────────────────────────────────
const ChannelGrid = ({ channels, activeChannel, onPlay }) => (
  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(90px, 1fr))", gap: 10 }}>
    {channels.map((ch, i) => (
      <ChannelCard key={i} ch={ch} isActive={activeChannel?.name === ch.name} onClick={() => onPlay(ch)} />
    ))}
  </div>
);

// ─────────────────────────────────────────────────────────────────────────────
// CHANNEL CARD
// ─────────────────────────────────────────────────────────────────────────────
const ChannelCard = ({ ch, isActive, onClick }) => (
  <button
    className={`ch-card${isActive ? " active" : ""}`}
    onClick={onClick}
    aria-label={`Watch ${ch.name}`}
    aria-pressed={isActive}
    style={{
      display: "flex", flexDirection: "column", alignItems: "center", gap: 8,
      padding: "12px 8px 10px",
      background: isActive
        ? "linear-gradient(135deg, rgba(240,62,62,0.16), rgba(240,62,62,0.06))"
        : tokens.bg.surface,
      border: isActive
        ? `1px solid ${tokens.accent.redBorder}`
        : `1px solid ${tokens.border.subtle}`,
      borderRadius: tokens.radius.lg,
      boxShadow: isActive ? tokens.shadow.glow : tokens.shadow.card,
      textAlign: "center",
    }}
  >
    <div style={{ position: "relative", width: 46, height: 46, flexShrink: 0 }}>
      {ch.logo ? (
        <img
          src={ch.logo} alt={ch.name}
          style={{ width: 46, height: 46, borderRadius: 11, objectFit: "cover", display: "block", border: `1px solid ${tokens.border.subtle}` }}
          onError={(e) => { e.target.style.display = "none"; e.target.nextElementSibling.style.display = "flex"; }}
        />
      ) : null}
      <div style={{
        width: 46, height: 46, borderRadius: 11,
        background: isActive ? tokens.accent.redDim : tokens.bg.glass,
        border: `1px solid ${isActive ? tokens.accent.redBorder : tokens.border.subtle}`,
        display: ch.logo ? "none" : "flex",
        alignItems: "center", justifyContent: "center",
      }}>
        <Icon.Tv width={20} height={20} style={{ color: isActive ? tokens.accent.red : tokens.text.muted }} />
      </div>
      {isActive && (
        <div style={{
          position: "absolute", top: -3, right: -3,
          width: 11, height: 11, borderRadius: "50%",
          background: tokens.accent.red,
          border: "2px solid #07070f",
          animation: "pulse-dot 1.5s ease infinite",
          boxShadow: "0 0 8px rgba(240,62,62,0.7)",
        }} />
      )}
    </div>
    <span style={{
      fontSize: 10.5, lineHeight: 1.35,
      color: isActive ? "#f87171" : tokens.text.secondary,
      fontWeight: isActive ? 600 : 400,
      overflow: "hidden",
      display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical",
      width: "100%", letterSpacing: "-0.01em",
    }}>
      {ch.name}
    </span>
  </button>
);

export default LiveChannelsPage;
