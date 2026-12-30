export function generateSlug(title) {
  return String(title || "")
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Extract a normalized party code from a raw code ("abc2345") or pasted /party/:code link.
 */
export function parsePartyCodeInput(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  const urlMatch = s.match(/\/party\/([A-Za-z0-9_-]+)/i);
  if (urlMatch?.[1]) return urlMatch[1].toUpperCase();
  return s.replace(/[^A-Za-z0-9_-]/g, "").toUpperCase();
}

export function buildLivePartySlug(title, kind = "sports") {
  const k = kind === "tv" ? "tv" : "sports";
  const slug = generateSlug(title) || "live";
  return `live:${k}:${slug}`.slice(0, 128);
}

export function parseLivePartyMeta(partyTitle) {
  const pt = partyTitle || {};
  const slugMatch = String(pt.slug || pt.id || "").match(/^live:(sports|tv):(.+)$/i);
  const isLive = String(pt.type || "").toLowerCase() === "live" || Boolean(slugMatch);
  if (!isLive) return null;
  const liveKind = slugMatch?.[1]?.toLowerCase() === "tv" ? "tv" : "sports";
  const liveSlug = (slugMatch?.[2] || generateSlug(pt.name || pt.title) || "live").toLowerCase();
  return { isLive: true, liveKind, liveSlug };
}

export function buildLivePartyUrl({ code = "", liveSlug = "live", liveKind = "sports" } = {}) {
  const qs = new URLSearchParams();
  if (code) qs.set("liveParty", String(code).trim().toUpperCase());
  if (liveSlug) qs.set("live", String(liveSlug));
  if (liveKind) qs.set("lt", liveKind === "tv" ? "tv" : "sports");
  return `/sports?${qs.toString()}`;
}
