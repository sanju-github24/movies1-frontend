import { supabase } from "./supabaseClient";
import { oneperMatch } from "./langs";
import { fetchSportlinkCricket, SPORTLINK_CRICKET_URL } from "./sportlink";
import { fetchHotstarSportsPosters, applyHotstarPoster } from "./hotstarSports";
import { fetchAllrounderPosters, applyAllrounderPoster } from "./allrounderPosters";

/* The player's tabs, as the site sees them.
 *
 * A bundle URL carries its streams inside it, so it stops working the moment
 * the tokens behind them rotate — hourly, for these feeds. A tab URL names a
 * tab instead (?tab=sony), and whoever opens it reads the feed fresh. That
 * makes it the right thing for an admin to save once and leave alone.
 *
 * This module is what turns such a URL into something to draw: the fixtures
 * on air now, and the ones still to come. */

/* The same worker the player reads. It normalizes three publishers' feeds
   into one shape, so nothing here has to know about any of them. */
const WORKER = "https://jtv-proxy.sanjusanjay0444.workers.dev/";

export const TAB_DEFS = {
  sony:   { key: "sony",   label: "SonyLiv",       feed: `${WORKER}?feed=sonyliv` },
  fc:     { key: "fc",     label: "FanCode",       feed: `${WORKER}?feed=fancode` },
  willow:    { key: "willow",    label: "Willow Cricket", feed: `${WORKER}?feed=willow` },
  prime:     { key: "prime",     label: "Prime Video",    feed: `${WORKER}?feed=prime` },
  cricket:   { key: "cricket",   label: "Cricket Live",   feed: `${WORKER}?feed=cricket` },
  sportlink: { key: "sportlink", label: "SportLink",      feed: SPORTLINK_CRICKET_URL },
  live:    { key: "live",    label: "Live TV",        feed: WORKER },
  bb:     { key: "bb",     label: "Hotstar",       feed: `${WORKER}?feed=hotstar` },
};

/* A tab URL looks like https://player/?tab=sony — anything else (a bundle,
   a bare link) is not ours and returns null so the caller can skip it. */
export function parseTabUrl(url) {
  try {
    const u = new URL(url);
    const key = u.searchParams.get("tab");
    if (!key || !TAB_DEFS[key]) return null;
    return { key, base: `${u.origin}${u.pathname}`, def: TAB_DEFS[key] };
  } catch {
    return null;
  }
}

/* Where a viewer goes when they pick a fixture: the player, on that tab, with
   that item already chosen. */
export function tabItemUrl(base, key, id, solo = false) {
  return `${base}?tab=${encodeURIComponent(key)}`
    + (id ? `&id=${encodeURIComponent(id)}` : "")
    + (solo ? "&solo=1" : "");
}

/** Builds normalized LiveViewer source descriptors for one feed item across tabs. */
export function sourcesForItem(m, key, base = PLAYER_BASE, label = TAB_DEFS[key]?.label || key) {
  if (key === "sportlink" && Array.isArray(m?.sources) && m.sources.length > 0) {
    return m.sources
      .filter((srv) => srv?.src)
      .map((srv, si) => ({
        key: `sportlink-${m.id}-${si}`,
        label: srv.label || `SportLink ${si + 1}`,
        src: srv.src,
        ...(srv.kind ? { kind: srv.kind } : {}),
        ...(srv.drm ? { drm: srv.drm } : {}),
      }));
  }
  if (key === "cricket" && Array.isArray(m?.servers) && m.servers.length > 0) {
    return m.servers.map((srv, si) => ({
      key: `${key}-${si}`,
      label: srv.name || `${label} ${si + 1}`,
      src: `${tabItemUrl(base, key, m.id, true)}&srv=${si}`,
    }));
  }
  return [{ key, label, src: tabItemUrl(base, key, m.id, true) }];
}

/* Live and upcoming for one tab.
 *
 * Tabs with feeds (SonyLiv, FanCode, Willow, Prime, Live TV, Hotstar) read
 * live channels and fixtures from the worker. */
export async function fetchTabFeed(key) {
  const needsSportsPosters = key !== "live" && key !== "bb";
  const hsPromise = needsSportsPosters ? fetchHotstarSportsPosters().catch(() => []) : Promise.resolve([]);
  const arPromise = needsSportsPosters ? fetchAllrounderPosters().catch(() => []) : Promise.resolve([]);
  const enrich = (feed, hs, ar) => {
    const mapOne = (m) => {
      const withHs = hs?.length ? applyHotstarPoster(m, hs) : m;
      return withHs._posterSource === "hotstar" || !ar?.length
        ? withHs
        : applyAllrounderPoster(withHs, ar);
    };
    return {
      live: (feed.live || []).map(mapOne),
      upcoming: (feed.upcoming || []).map(mapOne),
    };
  };

  if (key === "sportlink") {
    const [feed, hs, ar] = await Promise.all([fetchSportlinkCricket(), hsPromise, arPromise]);
    return enrich(feed, hs, ar);
  }
  const def = TAB_DEFS[key];
  if (!def || !def.feed) return { live: [], upcoming: [] };

  const url = `${def.feed}${def.feed.includes("?") ? "&" : "?"}_=${Date.now()}`;
  const [res, hs, ar] = await Promise.all([fetch(url), hsPromise, arPromise]);
  if (!res.ok) throw new Error(`${def.label} feed: ${res.status}`);

  const body = await res.json();

  // JioTV channels from root worker feed
  if (key === "live" && Array.isArray(body)) {
    const mapped = body.map((ch) => ({
      id: String(ch.channel_id || ch.id || ""),
      name: ch.channel_name || ch.name || "Live TV",
      title: ch.channel_name || ch.name || "Live TV",
      logo: ch.channel_logo || ch.logo || null,
      poster: ch.channel_logo || ch.logo || null,
      url: ch.channel_url || ch.url || "",
      keyId: ch.keyId || null,
      key: ch.key || null,
      cookie: ch.cookie || null,
      category: ch.channel_group || "Live TV",
      live: true,
    })).filter((ch) => ch.id && ch.url);
    return { live: mapped, upcoming: [] };
  }

  // Hotstar channels
  if (key === "bb") {
    const list = body.channels || (Array.isArray(body) ? body : []);
    const mapped = list.map((ch) => ({
      id: String(ch.id || ch.channel_id || ""),
      name: ch.name || ch.channel_name || "Hotstar",
      title: ch.name || ch.channel_name || "Hotstar",
      logo: ch.logo || ch.channel_logo || null,
      poster: ch.logo || ch.channel_logo || null,
      url: ch.url || ch.channel_url || "",
      keyId: ch.keyId || null,
      key: ch.key || null,
      cookie: body.token || ch.cookie || null,
      category: "Hotstar",
      live: true,
    })).filter((ch) => ch.id && ch.url);
    return { live: mapped, upcoming: [] };
  }

  // Default feeds (fancode, sonyliv, willow, prime, cricket)
  if (Array.isArray(body)) return enrich({ live: body, upcoming: [] }, hs, ar);
  return enrich({ live: body.live || [], upcoming: body.upcoming || [] }, hs, ar);
}

/* The picture for a card.
 *
 * The feeds disagree about what the field is called and some rows have
 * nothing at all, so the bundle's own thumbnail is the last resort — better a
 * generic picture for the competition than an empty frame. */
export function posterFor(item, fallback) {
  const candidates = [
    item?.cardPoster,
    item?.coverPoster,
    item?.poster,
    item?.thumbnail,
    item?.thumb,
    item?.image,
    item?.banner,
    item?.logo,
    item?.src,
    fallback,
  ];
  for (const c of candidates) {
    const s = String(c || "").trim();
    if (!s || /\.(m3u8|mpd)(\?|$)/i.test(s)) continue;
    return s;
  }
  return null;
}

/* "06:30:00 PM 13-09-2026" and "13 Sep 2026" both appear; neither parses with
   Date. Rather than guess wrong, show what the feed said. */
export function startLabel(item) {
  const raw = String(item.start || "").trim();
  if (!raw) return "";
  const m = raw.match(/^(\d{1,2}:\d{2})(?::\d{2})?\s*(AM|PM)?/i);
  return m ? `${m[1]}${m[2] ? " " + m[2].toUpperCase() : ""}` : raw;
}

/* ─────────────────────────────────────────────────────────────────────────
   Fixtures for the heroes

   The heroes used to read a publisher's JSON straight off GitHub. That meant
   the site had its own idea of what FanCode was showing, separate from the
   player's, and the two drifted: different shapes, different fields, and a
   second place to fix whenever a publisher changed something. These read the
   same worker the player reads, so there is one answer to "what is on".
   ───────────────────────────────────────────────────────────────────────── */

/* Where the heroes send a viewer to watch. The admin can save any player URL
   for the listings; a hero has no row to read one from, so it uses this. */
export const PLAYER_BASE = "https://m3u8-player-orcin.vercel.app/";

/* India, as a feed spells it — "India", "IND", "India Women", "Team India".
   Deliberately word-bounded: "Indians" is a Mumbai Indians match, not India,
   and "Indies" is the West Indies. */
const INDIA = /\b(india|ind)\b/i;
const NOT_INDIA = /\b(indians|indies|indiana)\b/i;

export function isIndiaFixture(item) {
  const hay = `${item?.name || ""} ${item?.event || ""}`;
  if (NOT_INDIA.test(hay)) return false;
  return INDIA.test(hay);
}

/* "Ludhiana Lions vs Amritsar Soormas" → the two sides, for a hero that shows
   them apart. A fixture the feed names any other way keeps its whole title. */
export function splitTeams(name) {
  const m = String(name || "").split(/\s+vs\.?\s+/i);
  return m.length === 2 ? { home: m[0].trim(), away: m[1].trim() } : null;
}

/* Live and upcoming across both fixture tabs, each row tagged with where it
   came from so a hero can link back into the right one.

   A failing feed is not allowed to take the other down with it: one source
   being unreachable should cost that source's fixtures, nothing more. */
export async function fetchHeroFixtures({ upcomingPerSource = 2 } = {}) {
  const keys = ["cricket", "sportlink", "willow", "fc", "sony"];
  const settled = await Promise.allSettled(keys.map((k) => fetchTabFeed(k)));

  const liveBy = new Map();
  const upcoming = [];

  settled.forEach((r, i) => {
    if (r.status !== "fulfilled") return;
    const key = keys[i];
    const tag = (m) => ({ ...m, tabKey: key, source: TAB_DEFS[key].label });
    const rawLive = (key === "willow" || key === "cricket" || key === "sportlink")
      ? (r.value.live || []).filter((m) => typeof m.url === "string" && /^https?:\/\//i.test(m.url.trim()))
      : (r.value.live || []);

    /* One slide per match, merging sources across publishers so the hero
       opens the exact same multi-source player as the live sports grid. */
    oneperMatch(rawLive).forEach((raw) => {
      const m = tag(raw);
      const fk = fixtureKey(m);
      const srcs = sourcesForItem(m, key, PLAYER_BASE, TAB_DEFS[key].label);
      const prev = liveBy.get(fk);
      if (!prev) {
        liveBy.set(fk, { ...m, sources: [...srcs] });
        return;
      }
      const nextSources = [...prev.sources];
      for (const s of srcs) {
        if (!nextSources.some((x) => x.src === s.src || x.key === s.key)) nextSources.push(s);
      }
      liveBy.set(fk, {
        ...prev,
        sources: nextSources,
        coverPoster: m.coverPoster || prev.coverPoster,
        mobilePoster: m.mobilePoster || prev.mobilePoster,
        cardPoster: m.cardPoster || prev.cardPoster,
        titleLogo: m.titleLogo || prev.titleLogo,
        poster: m.cardPoster || m.coverPoster || prev.poster || m.poster,
      });
    });

    if (upcomingPerSource > 0) {
      const soon = oneperMatch(r.value.upcoming || []).map(tag);
      soon.sort((a, b) => Number(isIndiaFixture(b)) - Number(isIndiaFixture(a)));
      upcoming.push(...soon.slice(0, upcomingPerSource));
    }
  });

  const live = [...liveBy.values()].sort((a, b) => Number(isIndiaFixture(b)) - Number(isIndiaFixture(a)));
  return { live, upcoming };
}

/* The address that plays one fixture, with the player's own chrome kept out
   of the way — see solo in the player. */
export function heroPlayUrl(item) {
  return tabItemUrl(PLAYER_BASE, item.tabKey, item.id, true);
}

/* ─────────────────────────────────────────────────────────────────────────
   Bigg Boss Kannada, running 24/7

   A fixture comes and goes; this one is always on, so it is named here rather
   than discovered from a feed. One definition because three places show it —
   the home hero, the watch page hero and the watch page itself — and they must
   not disagree about its artwork or where it plays.

   Shaped like a title, because to every hero on this site it is one: the same
   poster, cover and language fields a film would carry.
   ───────────────────────────────────────────────────────────────────────── */
/* The show already exists on the site, so its artwork is already decided.
   Taking a picture off Hotstar instead would put a different cover on the
   hero than the one the same show carries everywhere else. */
export const BB_KANNADA_SLUG = "bigg-boss-kannada-13";

export const BIGG_BOSS_KANNADA = {
  id: "bigg-boss-kannada-live",
  slug: BB_KANNADA_SLUG,
  title: "Bigg Boss Kannada 24/7",
  /* What the row held when this was written, so the hero paints correctly on
     the first frame rather than flashing an empty card while the row loads.
     withBiggBossArt replaces them with whatever the row says now. */
  poster: "https://i.postimg.cc/YC7FmbJ7/1788701176331-v.avif",
  cover_poster: "https://i.postimg.cc/MZjfPCw1/1788701208098-i.avif",
  title_logo: "https://i.postimg.cc/sxFxC2zQ/eb-Xd7J1-removebg-preview.png",
  language: ["Kannada"],
  genres: ["Reality", "Live"],
  description: "The Kannada house, streaming live around the clock.",
  content_type: "tv",
  isLiveStream: true,
  /* The channel, by name. "?tab=bb" alone named the Hotstar list, not a
     channel in it: the site's player had nothing to look up and said the
     channel was not in the list. */
  playSrc: "https://m3u8-player-orcin.vercel.app/?tab=bb&id=bb-kannada&solo=1",
  playTitle: "Bigg Boss Kannada 24/7",
};

/* The same card, with the artwork the show currently carries.
   Read rather than copied, so changing the cover in one place changes it in
   the heroes too — otherwise the two drift and only one of them is noticed. */
export async function withBiggBossArt() {
  try {
    const { data } = await supabase
      .from("watch_html")
      .select("poster,cover_poster,title_logo")
      .eq("slug", BB_KANNADA_SLUG)
      .limit(1);
    const row = data && data[0];
    if (!row) return BIGG_BOSS_KANNADA;
    return {
      ...BIGG_BOSS_KANNADA,
      poster: row.poster || BIGG_BOSS_KANNADA.poster,
      cover_poster: row.cover_poster || BIGG_BOSS_KANNADA.cover_poster,
      title_logo: row.title_logo || BIGG_BOSS_KANNADA.title_logo,
    };
  } catch {
    // The card is still worth showing with the artwork we shipped with.
    return BIGG_BOSS_KANNADA;
  }
}

/* Two publishers carrying one match.
 *
 * "Afghanistan vs India" and "India vs Afghanistan [Hindi]" are the same
 * fixture named twice, so the sides are lowercased, stripped of the bracketed
 * language and sorted — order is not information here. A title that is not a
 * fixture at all falls back to itself, which simply means it matches nothing
 * but itself. */
export function fixtureKey(item) {
  let raw = String(item?.name || "")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  // Strip leading match prefix like "1st t20i: " when followed by a "teamA vs teamB" pair
  const colonIdx = raw.indexOf(":");
  if (colonIdx > 0 && /\svs\.?\s/.test(raw.slice(colonIdx + 1))) {
    raw = raw.slice(colonIdx + 1).trim();
  }
  const sides = raw.split(/\s+vs\.?\s+/);
  if (sides.length !== 2) return raw.replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();
  return sides.map((x) => x.replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim()).sort().join(" v ");
}
