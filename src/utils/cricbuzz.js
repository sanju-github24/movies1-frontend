import { backendUrl } from "./api.js";
export {
  cricbuzzMatchCenterLink,
  cricbuzzTeamLogo,
  matchCricbuzzToFixture,
  deriveSeriesFromMatches,
  joinSeriesWithStreams,
  matchStreamEntryToCricbuzz,
  isCricketEntry,
  matchHighlightsForCricbuzzMatch,
  matchHighlightsForSeries,
  extractSeriesCardMeta,
  parseRecentOverBalls,
} from "./cricbuzzHelpers.js";

const MATCHES_CACHE_MS = 25_000;
const SCORECARD_LIVE_CACHE_MS = 15_000;
const SCORECARD_DONE_CACHE_MS = 90_000;

let _matchesCache = null; // { at, data }
let _matchesInFlight = null;
const _scorecardCache = new Map(); // key -> { at, ttl, data }
const _scorecardInFlight = new Map();

export async function fetchCricbuzzMatches({ force = false } = {}) {
  const now = Date.now();
  if (!force && _matchesCache && now - _matchesCache.at < MATCHES_CACHE_MS) {
    return _matchesCache.data;
  }
  if (!force && _matchesInFlight) return _matchesInFlight;
  if (!backendUrl) return { ok: false, live: [], recent: [], upcoming: [], series: [], xmlFeed: [] };

  _matchesInFlight = fetch(`${backendUrl}/api/cricbuzz/matches${force ? "?refresh=1" : ""}`, {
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
  return got || _matchesCache?.data || { ok: false, live: [], recent: [], upcoming: [], series: [], xmlFeed: [] };
}

export async function fetchCricbuzzScorecard({ matchId = "", title = "", force = false } = {}) {
  const id = String(matchId || "").trim();
  const ttlKey = id || `title:${String(title || "").trim().toLowerCase()}`;
  if (!ttlKey || !backendUrl) return null;

  const cached = _scorecardCache.get(ttlKey);
  if (!force && cached && Date.now() - cached.at < cached.ttl) {
    return cached.data;
  }
  if (!force && _scorecardInFlight.has(ttlKey)) {
    return _scorecardInFlight.get(ttlKey);
  }

  const qs = new URLSearchParams();
  if (id) qs.set("matchId", id);
  else if (title) qs.set("title", title);

  const p = fetch(`${backendUrl}/api/cricbuzz/scorecard?${qs}`, {
    signal: AbortSignal.timeout?.(10_000),
  })
    .then(async (r) => {
      if (!r.ok) return null;
      const d = await r.json().catch(() => null);
      if (d?.ok && d?.available) {
        const ttl = d.isFinished ? SCORECARD_DONE_CACHE_MS : SCORECARD_LIVE_CACHE_MS;
        _scorecardCache.set(ttlKey, { at: Date.now(), ttl, data: d });
        if (d.matchId) _scorecardCache.set(String(d.matchId), { at: Date.now(), ttl, data: d });
        return d;
      }
      return d || null;
    })
    .catch(() => null)
    .finally(() => { _scorecardInFlight.delete(ttlKey); });

  _scorecardInFlight.set(ttlKey, p);
  return p;
}

const SERIES_CACHE_MS = 180_000;
const _seriesCache = new Map();
const _seriesInFlight = new Map();

export async function fetchCricbuzzSeriesDetails(seriesId, { force = false } = {}) {
  const id = String(seriesId || "").trim();
  if (!id || !backendUrl) return null;

  const cached = _seriesCache.get(id);
  if (!force && cached && Date.now() - cached.at < cached.ttl) {
    return cached.data;
  }
  if (!force && _seriesInFlight.has(id)) return _seriesInFlight.get(id);

  const p = fetch(`${backendUrl}/api/cricbuzz/series/${encodeURIComponent(id)}${force ? "?refresh=1" : ""}`, {
    signal: AbortSignal.timeout?.(12_000),
  })
    .then(async (r) => {
      if (!r.ok) return null;
      const d = await r.json().catch(() => null);
      if (d?.ok && d?.available) {
        const ttl = (d.live?.length || 0) > 0 ? 30_000 : SERIES_CACHE_MS;
        _seriesCache.set(id, { at: Date.now(), ttl, data: d });
        return d;
      }
      return d || null;
    })
    .catch(() => null)
    .finally(() => { _seriesInFlight.delete(id); });

  _seriesInFlight.set(id, p);
  return p;
}

const MB_HI_CACHE_MS = 5 * 60_000;
let _mbHiCache = null;
let _mbHiInFlight = null;

export async function fetchMovieboxCricketHighlights({ force = false } = {}) {
  const now = Date.now();
  if (!force && _mbHiCache && now - _mbHiCache.at < MB_HI_CACHE_MS) {
    return _mbHiCache.items;
  }
  if (!force && _mbHiInFlight) return _mbHiInFlight;
  if (!backendUrl) return [];

  _mbHiInFlight = fetch(`${backendUrl}/api/mb-highlights/cricket${force ? "?refresh=1" : ""}`, {
    signal: AbortSignal.timeout?.(10_000),
  })
    .then(async (r) => {
      if (!r.ok) return null;
      const d = await r.json().catch(() => null);
      if (d?.ok && Array.isArray(d.items)) {
        _mbHiCache = { at: Date.now(), items: d.items };
        return d.items;
      }
      return null;
    })
    .catch(() => null)
    .finally(() => { _mbHiInFlight = null; });

  const got = await _mbHiInFlight;
  return got || _mbHiCache?.items || [];
}

export async function resolveMovieboxHighlightStream(subjectId) {
  const id = String(subjectId || "").trim();
  if (!id || !backendUrl) throw new Error("Highlight id missing");
  const r = await fetch(`${backendUrl}/api/mb-highlights/play?subjectId=${encodeURIComponent(id)}`, {
    signal: AbortSignal.timeout?.(12_000),
  });
  const d = await r.json().catch(() => null);
  if (!d?.ok || !d?.url) throw new Error(d?.error || "Highlight stream unavailable");
  return d.url;
}
