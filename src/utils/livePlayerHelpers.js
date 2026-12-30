/** Explain broadcaster acronyms (ALT, AQ, HD, etc.) for title tooltips & screen readers. */
export function parseServerMeta(server) {
  const label = String(server?.label || "Live").trim();
  const hints = [];
  if (/\bALT\b/i.test(label)) hints.push("Alternate feed");
  if (/\bAQ\b/i.test(label)) hints.push("Auto-quality DASH");
  if (/\b(?:FHD|1080p)\b/i.test(label)) hints.push("Full HD");
  else if (/\bHD\b/i.test(label)) hints.push("HD");
  if (server?.kind === "dash" && server?.drm) hints.push("Encrypted");
  const lang = String(server?.lang || "").trim();
  if (lang) hints.push(lang);

  const secondary = [
    lang || "",
    /\bFHD\b/i.test(label) ? "FHD" : /\bHD\b/i.test(label) ? "HD" : "",
    /\bALT\b/i.test(label) ? "ALT" : /\bAQ\b/i.test(label) ? "AQ" : "",
  ].filter(Boolean).slice(0, 2).join(" · ");

  const titleAttr = hints.length ? `${label} (${hints.join(", ")})` : label;
  return { label, secondary, titleAttr };
}

/**
 * Pick next non-red server index, preferring servers that already succeeded this session.
 * Returns -1 when every server is marked failed ("red").
 */
export function pickNextServerIndex(sources = [], currentIdx = 0, healthMap = {}) {
  const n = sources.length;
  if (!n) return -1;

  const candidates = [];
  for (let offset = 1; offset <= n; offset += 1) {
    const i = (currentIdx + offset) % n;
    if (i === currentIdx && n > 1) continue;
    const key = sources[i]?.src || String(i);
    const st = healthMap[key]?.status || "grey";
    if (st === "red") continue;
    candidates.push({ idx: i, status: st, lastOkAt: healthMap[key]?.lastOkAt || 0 });
  }
  if (!candidates.length) return -1;

  candidates.sort((a, b) => {
    const rank = (s) => (s.status === "green" ? 0 : s.status === "grey" ? 1 : 2);
    const dr = rank(a) - rank(b);
    if (dr !== 0) return dr;
    if (b.lastOkAt !== a.lastOkAt) return b.lastOkAt - a.lastOkAt;
    return 0;
  });
  return candidates[0].idx;
}

/** Decide target catch-up playback rate cleanly without fighting paused/party/recent-rewind state. */
export function computeCatchUpRate({
  isLive = false,
  paused = false,
  behindSeconds = 0,
  wasStalled = false,
  lastManualSeekAt = 0,
  nowMs = Date.now(),
  isPartyGuest = false,
  currentRate = 1,
} = {}) {
  if (!isLive || paused || isPartyGuest) return 1;
  if (nowMs - lastManualSeekAt < 20_000) return 1;
  if (behindSeconds <= 4) return 1;
  if (currentRate > 1) return 1.05;
  if (wasStalled && behindSeconds > 10) return 1.05;
  return 1;
}

/**
 * Send a sanitized live problem report (server name, status code, device class, timestamp).
 * Strips URLs, tokens, and keys strictly.
 */
export function sendLiveProblemReport({ serverName = "", statusCode = 0, matchTitle = "", reason = "" } = {}) {
  const isTv = typeof document !== "undefined" && document.documentElement.classList.contains("is-tv");
  const isTouch = typeof window !== "undefined" && Boolean(window.matchMedia?.("(pointer: coarse)")?.matches);
  const deviceClass = isTv ? "tv" : isTouch ? "mobile" : "desktop";

  const payload = {
    t: "live_error_report",
    server: String(serverName || "unknown").slice(0, 60),
    status: Number(statusCode) || 0,
    deviceClass,
    title: String(matchTitle || "").slice(0, 100),
    reason: String(reason || "").replace(/https?:\/\/\S+/gi, "[redacted]").slice(0, 120),
    ts: Date.now(),
  };

  try {
    const body = JSON.stringify(payload);
    import("./api.js").then(({ backendUrl }) => {
      if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
        const ok = navigator.sendBeacon(`${backendUrl}/api/analytics/collect`, new Blob([body], { type: "application/json" }));
        if (ok) return;
      }
      fetch(`${backendUrl}/api/analytics/collect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: true,
      }).catch(() => {});
    }).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

/**
 * Fetch other currently live matches from the existing Cricfy + live-tab endpoints,
 * excluding the currently playing fixture.
 */
export async function fetchMoreLiveMatches(excludeTitle = "") {
  const [{ fetchHeroFixtures, fixtureKey }, { fetchCricfyEvents, cricfySources }] = await Promise.all([
    import("./liveTabs"),
    import("./cricfy"),
  ]);
  const exclKey = fixtureKey({ name: excludeTitle });
  const results = new Map();

  const [cricfyRes, heroRes] = await Promise.allSettled([
    fetchCricfyEvents(),
    fetchHeroFixtures({ upcomingPerSource: 0 }),
  ]);

  if (cricfyRes.status === "fulfilled" && Array.isArray(cricfyRes.value)) {
    for (const ev of cricfyRes.value) {
      if (!ev?.isLive && ev?.status !== "live") continue;
      const sources = cricfySources(ev);
      if (!sources.length) continue;
      const title = ev.title || ev.name || ev.event || "";
      const fk = fixtureKey({ name: title });
      if (!title || (exclKey && fk === exclKey)) continue;
      results.set(fk, {
        key: fk,
        title,
        poster: ev.poster || ev.coverPoster || "",
        context: [ev.competition || ev.category, ev.venue].filter(Boolean).join(" · "),
        sources,
        liveType: "sports",
        liveId: String(ev.id || fk),
      });
    }
  }

  if (heroRes.status === "fulfilled" && Array.isArray(heroRes.value?.live)) {
    for (const item of heroRes.value.live) {
      const sources = Array.isArray(item.sources) ? item.sources : [];
      if (!sources.length) continue;
      const title = item.name || item.event || "";
      const fk = fixtureKey({ name: title });
      if (!title || (exclKey && fk === exclKey)) continue;
      if (results.has(fk)) {
        const prev = results.get(fk);
        const merged = [...prev.sources];
        for (const s of sources) {
          if (!merged.some((x) => x.src === s.src)) merged.push(s);
        }
        results.set(fk, { ...prev, sources: merged, poster: prev.poster || item.poster || item.coverPoster || "" });
      } else {
        results.set(fk, {
          key: fk,
          title,
          poster: item.poster || item.coverPoster || "",
          context: [item.category || item.source, item.venue].filter(Boolean).join(" · "),
          sources,
          liveType: "sports",
          liveId: String(item.id || fk),
        });
      }
    }
  }

  return Array.from(results.values()).slice(0, 12);
}

/**
 * Find the active live match/channel (sources, title, poster) matching a Watch Party room's
 * title or slug across Cricfy, Hero fixtures, SonyLiv, FanCode, Willow, SportLink, and Live TV feeds.
 */
export async function findLiveMatchForParty({ title = "", slug = "", liveKind = "sports" } = {}) {
  const [{ fetchHeroFixtures, fetchTabFeed, sourcesForItem, PLAYER_BASE, fixtureKey }, { fetchCricfyEvents, cricfySources }] = await Promise.all([
    import("./liveTabs"),
    import("./cricfy"),
  ]);

  const toSlug = (s) => String(s || "").toLowerCase().trim().replace(/[^\w\s-]/g, "").replace(/[\s_-]+/g, "-").replace(/^-+|-+$/g, "");
  const wantSlug = toSlug(slug || title);
  const wantFk = fixtureKey({ name: title || String(slug || "").replace(/-/g, " ") });
  const wantWords = new Set(String(wantFk || wantSlug).split(/[\s-]+/).filter((w) => w.length >= 2));

  const candidates = [];
  const [cricfyRes, heroRes, extraTabs] = await Promise.allSettled([
    fetchCricfyEvents(),
    fetchHeroFixtures({ upcomingPerSource: 2 }),
    Promise.allSettled(
      (liveKind === "tv" ? ["live", "bb", "sony"] : ["sony", "fc", "willow", "cricket", "sportlink", "live"])
        .map((k) => fetchTabFeed(k).then((v) => ({ key: k, feed: v }))),
    ),
  ]);

  if (cricfyRes.status === "fulfilled" && Array.isArray(cricfyRes.value)) {
    for (const ev of cricfyRes.value) {
      const sources = cricfySources(ev);
      if (!sources.length) continue;
      candidates.push({
        title: ev.title || ev.name || ev.event || "",
        poster: ev.poster || ev.coverPoster || "",
        context: [ev.competition || ev.category, ev.venue].filter(Boolean).join(" · "),
        sources,
        liveType: "sports",
        section: "Live Sports",
      });
    }
  }

  if (heroRes.status === "fulfilled") {
    for (const item of heroRes.value?.live || []) {
      if (!item?.sources?.length) continue;
      candidates.push({
        title: item.name || item.event || "",
        poster: item.poster || item.coverPoster || "",
        context: [item.category || item.source, item.venue].filter(Boolean).join(" · "),
        sources: item.sources,
        liveType: item.tabKey === "live" ? "tv" : "sports",
        section: "Live Sports",
      });
    }
  }

  if (extraTabs.status === "fulfilled") {
    for (const r of extraTabs.value) {
      if (r.status !== "fulfilled") continue;
      const { key, feed } = r.value;
      for (const item of feed?.live || []) {
        const sources = sourcesForItem(item, key, PLAYER_BASE);
        if (!sources.length) continue;
        candidates.push({
          title: item.name || item.event || "",
          poster: item.poster || item.coverPoster || "",
          context: [item.category, item.venue].filter(Boolean).join(" · "),
          sources,
          liveType: key === "live" ? "tv" : "sports",
          section: key === "live" ? "Live TV" : "Live Sports",
        });
      }
    }
  }

  let best = null;
  let bestScore = 0;
  for (const c of candidates) {
    if (!c.title) continue;
    const cSlug = toSlug(c.title);
    const cFk = fixtureKey({ name: c.title });
    let score = 0;
    if (wantFk && cFk && cFk === wantFk) score = 100;
    else if (wantSlug && cSlug === wantSlug) score = 95;
    else if (wantSlug && (cSlug.includes(wantSlug) || wantSlug.includes(cSlug))) score = 75;
    else if (wantWords.size > 0) {
      const cWords = new Set(cSlug.split("-").filter((w) => w.length >= 2));
      let shared = 0;
      for (const w of wantWords) if (cWords.has(w)) shared += 1;
      score = Math.round((shared / wantWords.size) * 60);
    }
    if (score > bestScore) {
      bestScore = score;
      best = c;
    } else if (score === bestScore && best && c.sources.length > best.sources.length) {
      best = c;
    }
  }

  return bestScore >= 40 ? best : null;
}
