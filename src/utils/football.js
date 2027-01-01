import { backendUrl } from "./api.js";
export {
  espnFootballCenterLink,
  matchFootballToFixture,
  splitFootballGoalsBySide,
} from "./footballHelpers.js";

const MATCHES_CACHE_MS = 25_000;
const SCORECARD_LIVE_CACHE_MS = 15_000;
const SCORECARD_DONE_CACHE_MS = 90_000;

let _matchesCache = null;
let _matchesInFlight = null;
const _scCache = new Map();
const _scInFlight = new Map();

export async function fetchFootballMatches({ force = false } = {}) {
  const now = Date.now();
  if (!force && _matchesCache && now - _matchesCache.at < MATCHES_CACHE_MS) {
    return _matchesCache.data;
  }
  if (!force && _matchesInFlight) return _matchesInFlight;
  if (!backendUrl) return { ok: false, live: [], recent: [], upcoming: [] };

  _matchesInFlight = fetch(`${backendUrl}/api/football/matches${force ? "?refresh=1" : ""}`, {
    signal: AbortSignal.timeout?.(10_000),
  })
    .then(async (r) => {
      if (!r.ok) return null;
      const d = await r.json().catch(() => null);
      if (d?.ok) {
        _matchesCache = { at: Date.now(), data: d };
        return d;
      }
      return null;
    })
    .catch(() => null)
    .finally(() => { _matchesInFlight = null; });

  const got = await _matchesInFlight;
  return got || _matchesCache?.data || { ok: false, live: [], recent: [], upcoming: [] };
}

export async function fetchFootballScorecard({ gameId = "", title = "", force = false } = {}) {
  const id = String(gameId || "").trim();
  const key = id || `title:${String(title || "").trim().toLowerCase()}`;
  if (!key || !backendUrl) return null;

  const cached = _scCache.get(key);
  if (!force && cached && Date.now() - cached.at < cached.ttl) {
    return cached.data;
  }
  if (!force && _scInFlight.has(key)) return _scInFlight.get(key);

  const qs = new URLSearchParams();
  if (id) qs.set("gameId", id);
  else if (title) qs.set("title", title);

  const p = fetch(`${backendUrl}/api/football/scorecard?${qs}`, {
    signal: AbortSignal.timeout?.(10_000),
  })
    .then(async (r) => {
      if (!r.ok) return null;
      const d = await r.json().catch(() => null);
      if (d?.ok && d?.available) {
        const ttl = d.isFinished ? SCORECARD_DONE_CACHE_MS : SCORECARD_LIVE_CACHE_MS;
        _scCache.set(key, { at: Date.now(), ttl, data: d });
        if (d.gameId) _scCache.set(String(d.gameId), { at: Date.now(), ttl, data: d });
        return d;
      }
      return d || null;
    })
    .catch(() => null)
    .finally(() => { _scInFlight.delete(key); });

  _scInFlight.set(key, p);
  return p;
}
