/* SportLinkTV cricket feed (https://sportlinktv.pages.dev/watch/cricket/)
 * Reads https://sonujson-v6.pages.dev/Data/events/cricket.json directly in the
 * browser, normalizes live/upcoming cricket matches into the LiveTabs / Willow
 * shape, and converts streams (HLS & ClearKey DASH) for LiveViewer / AnchorPlayer. */

export const SPORTLINK_CRICKET_URL =
  "https://sonujson-v6.pages.dev/Data/events/cricket.json";

const FEED_TTL_MS = 60_000;
let cachedFeed = null; // { at, value }
let inflight = null;

const MONTHS = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

/** Parses SportLinkTV IST/ISO date strings accurately into epoch milliseconds. */
export function parseSportlinkDate(value) {
  if (!value) return null;
  let s = String(value).trim();
  if (!s || s === "null" || s === "undefined") return null;

  const isIST = /\bIST\b/i.test(s);
  if (isIST) s = s.replace(/\s*IST\s*$/i, "").trim();

  let m = s.match(
    /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*([+-]\d{2}:?\d{2}|Z)?$/
  );
  if (m) {
    const [, y, mo, d, h, mi, se = "00", off] = m;
    let offset = "+0000";
    if (off) offset = off === "Z" ? "+0000" : off.replace(":", "");
    else if (isIST) offset = "+0530";
    const iso = `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}T${h.padStart(2, "0")}:${mi}:${se}${offset.slice(0, 3)}:${offset.slice(3)}`;
    const ms = Date.parse(iso);
    if (Number.isFinite(ms)) return ms;
  }

  m = s.match(
    /^(\d{1,2})\s+([A-Za-z]{3,})\s+(\d{4})[,\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?\s*([+-]\d{2}:?\d{2})?$/i
  );
  if (m) {
    const [, d, mon, y, h, mi, se = "00", ampm, off] = m;
    const mi2 = MONTHS[mon.toLowerCase().slice(0, 3)];
    if (mi2 !== undefined) {
      let hour = parseInt(h, 10);
      if (ampm) {
        if (ampm.toUpperCase() === "PM" && hour < 12) hour += 12;
        if (ampm.toUpperCase() === "AM" && hour === 12) hour = 0;
      }
      const offset = off ? off.replace(":", "") : (isIST ? "+0530" : "+0000");
      const iso = `${y}-${String(mi2 + 1).padStart(2, "0")}-${d.padStart(2, "0")}T${String(hour).padStart(2, "0")}:${mi}:${se}${offset.slice(0, 3)}:${offset.slice(3)}`;
      const ms = Date.parse(iso);
      if (Number.isFinite(ms)) return ms;
    }
  }

  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : null;
}

function parseClearKey(rawKey) {
  const raw = String(rawKey || "").trim();
  if (!raw || !raw.includes(":")) return undefined;
  const parts = raw.split(":");
  const keyId = String(parts.shift() || "").trim().replace(/^0x/i, "").replace(/-/g, "").toLowerCase();
  const key = parts.join(":").trim().replace(/^0x/i, "").replace(/-/g, "").toLowerCase();
  if (!/^[0-9a-f]+$/.test(keyId) || !/^[0-9a-f]+$/.test(key)) return undefined;
  return { keyId, key };
}

function formatStartLabel(ms) {
  if (!Number.isFinite(ms)) return "";
  try {
    const time = new Date(ms).toLocaleTimeString("en-IN", {
      timeZone: "Asia/Kolkata",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).toUpperCase();
    const date = new Date(ms).toLocaleDateString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "short",
    });
    return `${time} · ${date} · IST`;
  } catch {
    return "";
  }
}

/** Converts a SportLink event's streams array into LiveViewer source descriptors. */
export function sportlinkSources(ev) {
  const raw = Array.isArray(ev?.streams) ? ev.streams : [];
  const seen = new Set();
  const out = [];

  raw.forEach((s, i) => {
    if (!s) return;
    const link = String(s.link || s.url || "").split("|")[0].trim();
    if (!link || !/^https?:\/\//i.test(link) || seen.has(link)) return;

    const t = String(s.type || "").toLowerCase();
    const isDash = t === "dash" || t === "mpd" || /\.mpd(\?|$)/i.test(link);
    const isHls = t === "hls" || t === "m3u8" || t === "0" || /\.m3u8(\?|$)/i.test(link);
    if (!isDash && !isHls) return;

    seen.add(link);
    const label = String(s.title || s.name || `Stream ${i + 1}`).trim();
    const drm = isDash ? parseClearKey(s.api || s.key) : undefined;
    out.push({
      key: `sportlink-${ev.id}-${i}`,
      label,
      src: link,
      kind: isDash ? "dash" : "hls",
      ...(drm ? { drm } : {}),
    });
  });

  return out;
}

/** Normalizes raw SportLink JSON into { live, upcoming } matching LiveTabsSection items. */
export function normalizeSportlinkEvents(rawJson, nowMs = Date.now()) {
  const list = Array.isArray(rawJson)
    ? rawJson
    : (rawJson && Array.isArray(rawJson.events) ? rawJson.events : []);

  const live = [];
  const upcoming = [];

  for (let i = 0; i < list.length; i += 1) {
    const item = list[i];
    if (!item || typeof item !== "object") continue;
    const info = item.event || {};
    const st = parseSportlinkDate(info.startTimeIST || info.startTime || item.startTime);
    if (!Number.isFinite(st)) continue;
    let en = parseSportlinkDate(info.endTimeIST || info.endTime || item.endTime);
    if (!Number.isFinite(en) || en <= st) en = st + 4 * 3600_000;

    const statusFlag = String(item.status || "").toLowerCase();
    const finished = nowMs > en && statusFlag !== "live";
    if (finished) continue;

    const teamA = String(info.teamA || info.home || "").trim();
    const teamB = String(info.teamB || info.away || "").trim();
    const twoTeams = Boolean(teamA && teamB && teamA.toLowerCase() !== teamB.toLowerCase());
    const name = twoTeams
      ? `${teamA} vs ${teamB}`
      : String(item.title || info.type || info.name || "Cricket").trim();

    const sources = sportlinkSources(item);
    const isLiveWindow = statusFlag === "live" || (nowMs >= st && nowMs <= en);
    const entry = {
      id: String(item.id ?? i),
      name,
      event: String(info.type || item.title || "").trim(),
      category: String(info.category || info.name || item.cat || "Cricket").trim(),
      poster: "",
      teamA: teamA || name,
      teamB: twoTeams ? teamB : "",
      teamAFlag: info.teamAFlag || info.homeFlag || info.logo || "",
      teamBFlag: twoTeams ? (info.teamBFlag || info.awayFlag || "") : "",
      start: formatStartLabel(st),
      startMs: st,
      endMs: en,
      url: sources[0]?.src || "",
      sources,
    };

    if (isLiveWindow && sources.length > 0) {
      live.push(entry);
    } else if (nowMs < st || (isLiveWindow && sources.length === 0)) {
      upcoming.push(entry);
    }
  }

  return { live, upcoming };
}

/** Fetches SportLinkTV's cricket events feed (60s in-memory cache). */
export async function fetchSportlinkCricket({ force = false } = {}) {
  if (!force && cachedFeed && Date.now() - cachedFeed.at < FEED_TTL_MS) {
    return cachedFeed.value;
  }
  if (!force && inflight) return inflight;

  inflight = fetch(`${SPORTLINK_CRICKET_URL}?_=${Date.now()}`, {
    cache: "no-store",
    signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined,
  })
    .then((r) => {
      if (!r.ok) throw new Error(`SportLink feed ${r.status}`);
      return r.json();
    })
    .then((json) => {
      const value = normalizeSportlinkEvents(json);
      cachedFeed = { at: Date.now(), value };
      return value;
    })
    .finally(() => {
      inflight = null;
    });

  return inflight;
}
