/**
 * TG TV (https://livetgtv.lovable.app/) public CORS-enabled catalog client.
 * Explicitly excludes FanCode entries per Live TV page requirements.
 */

export const TGTV_ORIGIN = "https://livetgtv.lovable.app";
export const TGTV_CHANNELS_URL = `${TGTV_ORIGIN}/api/public/channels`;
const PLAYER_ACCENT_HEX = "f03e3e";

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

export function buildTgTvEmbedUrl(ch) {
  const id = String(ch?.id || "").trim();
  const base = ch?.embed ? String(ch.embed).trim() : `${TGTV_ORIGIN}/embed/${encodeURIComponent(id)}`;
  if (!base) return "";
  try {
    const u = new URL(base);
    if (!u.searchParams.has("colour")) u.searchParams.set("colour", PLAYER_ACCENT_HEX);
    return u.toString();
  } catch {
    return `${TGTV_ORIGIN}/embed/${encodeURIComponent(id)}?colour=${PLAYER_ACCENT_HEX}`;
  }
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
      embedUrl: buildTgTvEmbedUrl(ch),
      status: String(ch.status || "LIVE").toUpperCase(),
      startTime: ch.startTime || null,
      tags: Array.isArray(ch.tags) ? ch.tags : [],
    }));
}
