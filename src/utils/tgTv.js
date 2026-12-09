/**
 * TG TV (https://livetgtv.lovable.app/) public CORS-enabled catalog client.
 * Explicitly excludes FanCode entries and resolves direct stream URLs + ClearKey
 * DRM for AnchorPlayer / LiveViewer (zero iframe embeds).
 */

import { backendUrl } from "./api";

export const TGTV_ORIGIN = "https://livetgtv.lovable.app";
export const TGTV_CHANNELS_URL = `${TGTV_ORIGIN}/api/public/channels`;
const TGTV_M3U_URL = `${TGTV_ORIGIN}/api/public/playlist.m3u`;
const VERCEL_PROXY = "https://m3u8-player-orcin.vercel.app/api/live-proxy";
const JIO_PLAYTV_UA = "PlayTV/7.1.5 (Linux;Android 8.1.0) ExoPlayerLib/2.11.7";

// Public Sony channel IDs in TG TV do not return `sources` directly on
// /api/public/channels/sl-*, whereas their JioTV numeric IDs on V1 do.
const SONY_JIO_MAP = {
  "sl-sony-hd": "1396",
  "sl-sab-hd": "471",
  "sl-sony-marathi": "1146",
  "sl-sony-pal": "474",
  "sl-sony-aath": "697",
  "sl-sony-yay": "872",
  "sl-sony-max-hd": "476",
  "sl-sony-max": "289",
  "sl-sony-max2": "483",
  "sl-sony-wah": "1393",
  "sl-sony-pix-hd": "762",
  "sl-sony-ten-1-hd": "162",
  "sl-sony-ten-1": "514",
  "sl-sony-ten-2-hd": "891",
  "sl-sony-ten-2": "523",
  "sl-sony-ten-3-hd": "892",
  "sl-sony-ten-3": "524",
  "sl-sony-ten-4-hd": "1774",
  "sl-sony-ten-4": "1775",
  "sl-sony-ten-5-hd": "155",
  "sl-sony-ten-5": "525",
  "sl-bbc-earth": "821",
};

const NO_CORS_HLS_HOST = /mediatailor\.|vidgyor\.com|hereisman\.net/i;
const M3U_TTL = 10 * 60_000;
let _m3uNameToId = null;
let _m3uFetchedAt = 0;

export function isFancodeChannel(ch) {
  if (!ch || typeof ch !== "object") return false;
  const id = String(ch.id || "").toLowerCase();
  const cat = String(ch.category || "").toLowerCase();
  const name = String(ch.name || "").toLowerCase();
  if (id.startsWith("fc-") || cat.includes("fancode") || name.includes("fancode")) return true;
  if (Array.isArray(ch.tags) && ch.tags.some((t) => String(t || "").toLowerCase().includes("fancode"))) {
    return true;
  }
  return false;
}

export function normalizeTgTvLogo(logo) {
  const s = String(logo || "").trim();
  if (!s) return "";
  if (s.startsWith("/")) return `${TGTV_ORIGIN}${s}`;
  return s;
}

export function resolveTgTvJioIdSync(id) {
  const s = String(id || "").trim();
  if (/^jo-(\d+)$/i.test(s)) return s.slice(3);
  if (/^\d+$/.test(s)) return s;
  return SONY_JIO_MAP[s.toLowerCase()] || "";
}

async function lookupIdFromM3u(name) {
  const key = String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (!key) return "";
  if (!_m3uNameToId || Date.now() - _m3uFetchedAt > M3U_TTL) {
    try {
      const res = await fetch(`${TGTV_M3U_URL}?_=${Date.now()}`, { signal: AbortSignal.timeout(12000) });
      if (res.ok) {
        const text = await res.text();
        const map = new Map();
        for (const m of text.matchAll(/tvg-id="([^"]*)"\s+tvg-name="([^"]*)"/g)) {
          const id = String(m[1] || "").trim();
          const n = String(m[2] || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
          if (id && n && !map.has(n)) map.set(n, id);
        }
        _m3uNameToId = map;
        _m3uFetchedAt = Date.now();
      }
    } catch {
      /* fallback only */
    }
  }
  return _m3uNameToId?.get(key) || "";
}

function extractJioCookie(url) {
  try {
    const u = new URL(url);
    const tok = u.searchParams.get("__hdnea__");
    if (tok) return tok;
  } catch { /* ignore */ }
  const m = /[?&]__hdnea__=([^&]+)/.exec(String(url || ""));
  return m ? m[1] : "";
}

function normalizeDrm(drm) {
  if (!drm || typeof drm !== "object") return undefined;
  if (drm.clearKeys && typeof drm.clearKeys === "object" && Object.keys(drm.clearKeys).length) {
    return { clearKeys: drm.clearKeys };
  }
  if (drm.keyId && drm.key) {
    return {
      keyId: String(drm.keyId).replace(/-/g, "").toLowerCase().trim(),
      key: String(drm.key).replace(/-/g, "").toLowerCase().trim(),
    };
  }
  return undefined;
}

export async function fetchTgTvChannels(signal) {
  const res = await fetch(`${TGTV_CHANNELS_URL}?_=${Date.now()}`, {
    cache: "no-store",
    signal: signal || AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`TG TV catalog HTTP ${res.status}`);
  const data = await res.json();
  const raw = Array.isArray(data?.channels) ? data.channels : (Array.isArray(data) ? data : []);
  return raw
    .filter((ch) => ch && ch.id && ch.name && !isFancodeChannel(ch))
    .map((ch) => ({
      id: String(ch.id),
      name: String(ch.name).trim(),
      rawCategory: String(ch.category || "").trim(),
      rawLanguage: String(ch.language || "").trim(),
      logo: normalizeTgTvLogo(ch.logo),
      status: String(ch.status || "LIVE").toUpperCase(),
      startTime: ch.startTime || null,
      tags: Array.isArray(ch.tags) ? ch.tags : [],
    }));
}

export function buildTgTvViewerSources(ch) {
  const id = String(ch?.id || "").trim();
  const name = String(ch?.name || "Live TV").trim();
  const qBase = `https://anchorhd.local/?tab=tgtv&id=${encodeURIComponent(id)}&n=${encodeURIComponent(name)}`;
  const jioId = resolveTgTvJioIdSync(id);

  if (jioId) {
    return [
      { label: "Live", src: qBase },
      { label: "Backup", src: `https://anchorhd.local/?tab=live&id=${encodeURIComponent(jioId)}` },
    ];
  }
  return [
    { label: "Live", src: qBase },
    { label: "Relay", src: `${qBase}&srv=relay` },
  ];
}

export async function fetchTgTvStream(rawId, name = "", { srv } = {}) {
  const id = String(rawId || "").trim();
  let targetId = resolveTgTvJioIdSync(id) || id;
  if (targetId.startsWith("sl-")) {
    targetId = (await lookupIdFromM3u(name)) || targetId;
  }

  let res = await fetch(`${TGTV_ORIGIN}/api/public/channels/${encodeURIComponent(targetId)}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok && targetId !== id) {
    res = await fetch(`${TGTV_ORIGIN}/api/public/channels/${encodeURIComponent(id)}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
  }
  if (!res.ok) throw new Error(`Stream unavailable (${res.status})`);
  const data = await res.json();
  const sources = Array.isArray(data?.sources) ? data.sources.filter(Boolean) : [];
  if (!sources.length) throw new Error("No direct stream available for this channel");

  const idx = srv && /^\d+$/.test(String(srv)) ? Number(srv) : 0;
  const url = String(sources[idx] || sources[0]).trim();
  const isDash = /\.mpd(\?|$)/i.test(url);
  const kind = isDash ? "dash" : "hls";
  const drm = normalizeDrm(data?.drm);
  const jioCookie = extractJioCookie(url);

  let proxy;
  if (/jiotvmblive\.cdn\.jio\.com/i.test(url)) {
    proxy = { base: VERCEL_PROXY, ua: JIO_PLAYTV_UA, noref: 1 };
  } else if (kind === "hls" && (srv === "relay" || NO_CORS_HLS_HOST.test(url))) {
    proxy = { base: `${backendUrl}/api/hls-proxy` };
  }

  return {
    kind,
    url,
    ...(drm ? { drm } : {}),
    ...(jioCookie ? { jioCookie } : {}),
    ...(proxy ? { proxy } : {}),
    title: data?.name || name || "Live TV",
    poster: normalizeTgTvLogo(data?.logo),
  };
}
