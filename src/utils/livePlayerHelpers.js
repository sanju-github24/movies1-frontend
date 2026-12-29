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
