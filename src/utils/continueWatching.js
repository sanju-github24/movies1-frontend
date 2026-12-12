// Single source of truth for Continue Watching progress (localStorage + MongoDB sync for logged-in users).
// Keyed locally by `video_last_time_v1:<slugOrId>` (one record per movie or per series).
// Backwards-compatible with older { time, updatedAt } and { movie, time, dur } entries.
import { backendUrl } from "./api";
import { sanitizeHttpsLogo } from "./continueLogos";
import { supabase } from "./supabaseClient";

export const CONTINUE_PREFIX = "video_last_time_v1:";
export const CONTINUE_EVENT = "continue-watching-change";
const MIN_RESUME_SEC = 5;
const MIN_RATIO = 0.03;
const DONE_RATIO = 0.95;
const MAX_ITEMS = 15;
const SERVER_SYNC_COOLDOWN_MS = 15000;

const keyFor = (idOrSlug) => CONTINUE_PREFIX + String(idOrSlug);

const emitChange = () => {
  try {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event(CONTINUE_EVENT));
    }
  } catch { /* ignore */ }
};

async function getAuthHeader() {
  try {
    const { data } = await supabase.auth.getSession();
    const tok = data?.session?.access_token;
    if (tok) return `Bearer ${tok}`;
  } catch { /* ignore */ }
  try {
    const tok = localStorage.getItem("token");
    const loggedIn = localStorage.getItem("isLoggedIn") === "true";
    if (tok && loggedIn) return `Bearer ${tok}`;
  } catch { /* ignore */ }
  return "";
}

function normalizeLangFields(raw) {
  if (!raw || typeof raw !== "object") return { multiLang: false };
  const multiLang = Boolean(raw.multiLang);
  const audioLang = typeof raw.audioLang === "string" ? raw.audioLang.trim().slice(0, 12) : "";
  const audioLabel = typeof raw.audioLabel === "string" ? raw.audioLabel.trim().slice(0, 24) : "";
  if (!multiLang) return { multiLang: false };
  const out = { multiLang: true };
  if (audioLang) out.audioLang = audioLang;
  if (audioLabel) out.audioLabel = audioLabel;
  return out;
}

/** Normalize any stored entry into the unified Continue Watching shape. */
export function normalizeContinueItem(raw, fallbackSlug = "") {
  if (!raw || typeof raw !== "object") return null;
  const legacy = raw.movie && typeof raw.movie === "object" ? raw.movie : {};
  const slug = String(raw.slug || legacy.slug || fallbackSlug || "").trim();
  const id = String(raw.id || raw.tmdb_id || legacy.tmdb_id || slug || "").trim();
  if (!slug && !id) return null;

  const type = (raw.type || raw.content_type || legacy.content_type) === "tv" ? "tv" : "movie";
  const time = Number(raw.time) || 0;
  const duration = Number(raw.duration ?? raw.dur ?? (legacy.runtime ? legacy.runtime * 60 : 0)) || 0;
  const season = raw.season ?? legacy.season ?? (type === "tv" ? 1 : null);
  const episode = raw.episode ?? legacy.episode ?? null;
  const episodeTitle = raw.episodeTitle ?? raw.epTitle ?? null;
  const next = raw.next ?? null;
  const nextUp = Boolean(raw.nextUp);
  const langFields = normalizeLangFields(raw);

  return {
    id,
    slug: slug || id,
    type,
    content_type: type,
    title: raw.title ?? legacy.title ?? slug ?? "Untitled",
    poster: raw.poster ?? legacy.poster ?? "",
    backdrop: raw.backdrop ?? raw.cover_poster ?? legacy.cover_poster ?? "",
    still: raw.still ?? "",
    logo: sanitizeHttpsLogo(raw.logo ?? legacy.logo ?? ""),
    tmdb_id: raw.tmdb_id ?? legacy.tmdb_id ?? null,
    imdb_id: raw.imdb_id ?? legacy.imdb_id ?? null,
    source: raw.source ?? legacy.source ?? null,
    mxWebUrl: raw.mxWebUrl ?? legacy.mxWebUrl ?? null,
    mxId: raw.mxId ?? legacy.mxId ?? null,
    mxType: raw.mxType ?? legacy.mxType ?? null,
    path: raw.path ?? legacy.hls_url ?? null,
    season,
    episode,
    episodeTitle,
    epTitle: episodeTitle,
    next,
    nextUp,
    time,
    duration,
    updatedAt: Number(raw.updatedAt) || 0,
    ...langFields,
  };
}

export const isFinished = (r) =>
  !!(r && !r.nextUp && r.duration > 0 && (r.time || 0) >= r.duration * DONE_RATIO);

/** Seconds remaining (0 if unknown or nextUp). */
export const timeLeft = (r) => {
  if (!r || r.nextUp || !(r.duration > 0)) return 0;
  return Math.max(0, r.duration - (r.time || 0));
};

/** Series item whose previous episode finished and has a next episode queued. */
export const hasNextEpisode = (r) =>
  !!(r && (r.nextUp || (isFinished(r) && r.next && r.next.episode)) && (r.type === "tv" || r.content_type === "tv"));

/** Eligible to appear in the Continue Watching row (3%..95%, or queued nextUp). */
export function isEligibleContinueItem(r) {
  if (!r) return false;
  if (r.nextUp && (r.type === "tv" || r.content_type === "tv") && r.episode) return true;
  if (!(r.duration > 0) || !(r.time >= MIN_RESUME_SEC)) return false;
  const ratio = r.time / r.duration;
  return ratio >= MIN_RATIO && ratio < DONE_RATIO;
}

/** Read one record by slug or id (or null). */
export function readOne(slugOrId) {
  if (!slugOrId) return null;
  try {
    const raw = JSON.parse(localStorage.getItem(keyFor(slugOrId)) || "null");
    if (raw) return normalizeContinueItem(raw, String(slugOrId));
    // Fallback lookup by id field if keyed under slug
    const target = String(slugOrId);
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(CONTINUE_PREFIX)) continue;
      let parsed = null;
      try { parsed = JSON.parse(localStorage.getItem(k) || "null"); } catch { continue; }
      const item = normalizeContinueItem(parsed, k.slice(CONTINUE_PREFIX.length));
      if (item && (item.id === target || item.slug === target)) return item;
    }
    return null;
  } catch {
    return null;
  }
}

async function deleteRemoteProgress(slugOrId) {
  try {
    const auth = await getAuthHeader();
    if (!auth) return;
    await fetch(`${backendUrl}/api/continue-watching/${encodeURIComponent(String(slugOrId))}`, {
      method: "DELETE",
      headers: { Authorization: auth },
      keepalive: true,
    });
  } catch { /* ignore offline/network errors */ }
}

async function postRemoteProgress(payload) {
  try {
    const auth = await getAuthHeader();
    if (!auth) return;
    await fetch(`${backendUrl}/api/continue-watching`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: auth,
      },
      body: JSON.stringify(payload),
      keepalive: true,
    });
  } catch { /* ignore offline/network errors */ }
}

/** Remove an entry from Continue Watching by slug or id. */
export function removeProgress(slugOrId) {
  if (!slugOrId) return;
  const target = String(slugOrId);
  try {
    localStorage.removeItem(keyFor(target));
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(CONTINUE_PREFIX)) continue;
      try {
        const raw = JSON.parse(localStorage.getItem(k) || "null");
        const item = normalizeContinueItem(raw, k.slice(CONTINUE_PREFIX.length));
        if (item && (item.id === target || item.slug === target)) {
          localStorage.removeItem(k);
        }
      } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
  emitChange();
  void deleteRemoteProgress(target);
}

/** Mark an item as watched (removes it from Continue Watching). */
export function markWatchedProgress(slugOrId) {
  removeProgress(slugOrId);
}

/** Keep stored records bounded to the newest MAX_ITEMS entries. */
function pruneStoredEntries() {
  try {
    const all = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(CONTINUE_PREFIX)) continue;
      let raw = null;
      try { raw = JSON.parse(localStorage.getItem(k) || "null"); } catch { continue; }
      all.push({ k, updatedAt: Number(raw?.updatedAt) || 0 });
    }
    if (all.length <= MAX_ITEMS) return;
    all.sort((a, b) => b.updatedAt - a.updatedAt);
    for (const stale of all.slice(MAX_ITEMS)) {
      localStorage.removeItem(stale.k);
    }
  } catch { /* ignore */ }
}

let inFlightSync = null;
let lastSyncAt = 0;

/**
 * Pull Continue Watching entries from MongoDB for logged-in users and merge into localStorage.
 * No-op for guests. Returns true if local cache changed.
 */
export async function syncContinueFromServer({ force = false } = {}) {
  if (typeof window === "undefined") return false;
  if (!force && Date.now() - lastSyncAt < SERVER_SYNC_COOLDOWN_MS) return false;
  if (inFlightSync) return inFlightSync;

  inFlightSync = (async () => {
    try {
      const auth = await getAuthHeader();
      if (!auth) return false;

      lastSyncAt = Date.now();
      const res = await fetch(`${backendUrl}/api/continue-watching`, {
        headers: { Authorization: auth },
      });
      if (!res.ok) return false;
      const json = await res.json();
      const remoteItems = Array.isArray(json?.items) ? json.items : [];
      let changed = false;

      for (const rawItem of remoteItems) {
        const item = normalizeContinueItem(rawItem, rawItem?.slug);
        if (!item) continue;
        const local = readOne(item.slug);
        const shouldAdopt =
          !local ||
          (item.updatedAt || 0) > (local.updatedAt || 0) ||
          ((item.updatedAt || 0) === (local.updatedAt || 0) &&
            Boolean(item.multiLang) &&
            (!local.multiLang || item.audioLang !== local.audioLang));

        if (shouldAdopt) {
          try {
            const mergedItem = (!item.logo && local?.logo) ? { ...item, logo: local.logo } : item;
            localStorage.setItem(keyFor(item.slug), JSON.stringify(mergedItem));
            changed = true;
          } catch { /* ignore */ }
        }
      }

      if (changed) {
        pruneStoredEntries();
        emitChange();
      }
      return changed;
    } catch {
      return false;
    } finally {
      inFlightSync = null;
    }
  })();

  return inFlightSync;
}

/**
 * Save or update progress for a movie or series.
 * - Ignores unknown duration or < 5s watched (unless explicitly nextUp: true).
 * - Over 95% watched: removes movies and final episodes; advances series to next episode with nextUp: true at 0:00.
 * - Preserves previous language if called before the player knows the language (omits fields from server POST).
 */
export function saveProgress(rec) {
  if (!rec) return null;
  const keySlug = String(rec.slug || rec.id || "").trim();
  if (!keySlug) return null;

  const prev = readOne(keySlug) || {};
  const type = (rec.type || rec.content_type || prev.type) === "tv" ? "tv" : "movie";
  const duration = Math.floor(Number(rec.duration ?? prev.duration ?? 0)) || 0;
  const time = rec.nextUp ? 0 : Math.floor(Number(rec.time ?? 0)) || 0;

  if (!(duration > 0) && !rec.nextUp) return null;
  if (!rec.nextUp && time < MIN_RESUME_SEC) return null;

  const hasExplicitMulti = typeof rec.multiLang === "boolean";
  const incomingLang = typeof rec.audioLang === "string" ? rec.audioLang.trim().slice(0, 12) : "";
  const incomingLabel = typeof rec.audioLabel === "string" ? rec.audioLabel.trim().slice(0, 24) : "";
  const incomingLogo = sanitizeHttpsLogo(rec.logo);
  const resolvedLocalLogo = incomingLogo || sanitizeHttpsLogo(prev.logo) || "";

  let localLangFields;
  let serverLangFields = null; // null => omit from server payload so existing DB language is kept

  if (hasExplicitMulti && rec.multiLang === false) {
    localLangFields = { multiLang: false };
    serverLangFields = { multiLang: false };
  } else if ((rec.multiLang === true || hasExplicitMulti) && incomingLang) {
    localLangFields = {
      multiLang: true,
      audioLang: incomingLang,
      ...(incomingLabel ? { audioLabel: incomingLabel } : {}),
    };
    serverLangFields = { ...localLangFields };
  } else {
    // Language not known yet -> preserve prior local language (and omit from server request)
    localLangFields = normalizeLangFields(prev);
  }

  const base = {
    id: String(rec.id ?? rec.tmdb_id ?? prev.id ?? keySlug),
    slug: keySlug,
    type,
    content_type: type,
    title: rec.title ?? prev.title ?? keySlug,
    poster: rec.poster ?? prev.poster ?? "",
    backdrop: rec.backdrop ?? rec.cover_poster ?? prev.backdrop ?? "",
    still: rec.still ?? (rec.episode === prev.episode && rec.season === prev.season ? prev.still : "") ?? "",
    logo: resolvedLocalLogo,
    tmdb_id: rec.tmdb_id ?? prev.tmdb_id ?? null,
    imdb_id: rec.imdb_id ?? prev.imdb_id ?? null,
    source: rec.source ?? prev.source ?? null,
    mxWebUrl: rec.mxWebUrl ?? prev.mxWebUrl ?? null,
    mxId: rec.mxId ?? prev.mxId ?? null,
    mxType: rec.mxType ?? prev.mxType ?? null,
    path: rec.path ?? prev.path ?? null,
  };

  // >95% watched rule
  if (!rec.nextUp && duration > 0 && time / duration >= DONE_RATIO) {
    const next = rec.next !== undefined ? rec.next : prev.next;
    if (type === "tv" && next && next.episode) {
      const nextPayload = {
        ...base,
        season: next.season || 1,
        episode: next.episode,
        episodeTitle: next.epTitle ?? next.episodeTitle ?? next.title ?? "",
        epTitle: next.epTitle ?? next.episodeTitle ?? next.title ?? "",
        still: next.still ?? "",
        next: next.next ?? null,
        nextUp: true,
        time: 0,
        duration,
        updatedAt: Date.now(),
        ...localLangFields,
      };
      try {
        localStorage.setItem(keyFor(keySlug), JSON.stringify(nextPayload));
        pruneStoredEntries();
      } catch { /* ignore */ }
      emitChange();

      const serverBody = { ...nextPayload };
      if (!incomingLogo) {
        delete serverBody.logo;
      }
      if (!serverLangFields && !localLangFields.multiLang) {
        delete serverBody.multiLang;
        delete serverBody.audioLang;
        delete serverBody.audioLabel;
      }
      void postRemoteProgress(serverBody);
      return nextPayload;
    }
    removeProgress(keySlug);
    return null;
  }

  const nextObj = rec.next !== undefined ? rec.next : (prev.next ?? null);
  const episodeTitle = rec.episodeTitle ?? rec.epTitle ?? (rec.episode === prev.episode && rec.season === prev.season ? prev.episodeTitle : null) ?? null;

  const payload = {
    ...base,
    season: rec.season ?? prev.season ?? (type === "tv" ? 1 : null),
    episode: rec.episode ?? prev.episode ?? null,
    episodeTitle,
    epTitle: episodeTitle,
    next: nextObj,
    nextUp: Boolean(rec.nextUp),
    time,
    duration,
    updatedAt: Date.now(),
    ...localLangFields,
  };

  try {
    localStorage.setItem(keyFor(keySlug), JSON.stringify(payload));
    pruneStoredEntries();
  } catch { /* ignore */ }
  emitChange();

  const serverPayload = {
    ...base,
    season: payload.season,
    episode: payload.episode,
    episodeTitle: payload.episodeTitle,
    epTitle: payload.epTitle,
    next: payload.next,
    nextUp: payload.nextUp,
    time: payload.time,
    duration: payload.duration,
    updatedAt: payload.updatedAt,
    ...(serverLangFields || {}),
  };
  if (!incomingLogo) {
    delete serverPayload.logo;
  }
  void postRemoteProgress(serverPayload);
  return payload;
}

/** Resume position (seconds) for a title, 0 if none, nextUp, or finished. */
export function getResumeTime(slugOrId) {
  const r = readOne(slugOrId);
  if (!r || r.nextUp || isFinished(r)) return 0;
  return r.time >= MIN_RESUME_SEC ? r.time : 0;
}

/** All eligible in-progress or next-up titles, newest first, max 15. */
export function readContinueList() {
  const out = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(CONTINUE_PREFIX)) continue;
      let parsed = null;
      try { parsed = JSON.parse(localStorage.getItem(k) || "null"); } catch { continue; }
      const item = normalizeContinueItem(parsed, k.slice(CONTINUE_PREFIX.length));
      if (!item || !isEligibleContinueItem(item)) continue;
      out.push(item);
    }
  } catch { /* ignore */ }
  return out
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, MAX_ITEMS);
}

/** Percent watched (0-100) for progress bar rendering. */
export function progressPercent(r) {
  if (!r || r.nextUp || !(r.duration > 0)) return 0;
  return Math.min(100, Math.round(((r.time || 0) / r.duration) * 100));
}
