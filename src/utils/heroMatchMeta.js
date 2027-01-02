function titleCase(s) {
  const clean = String(s || "").trim();
  if (!clean) return "";
  return clean[0].toUpperCase() + clean.slice(1).toLowerCase();
}

export function detectHeroMatchSport(raw = {}) {
  const explicit = String(raw.sport || "").trim().toLowerCase();
  if (explicit && !["other", "sports"].includes(explicit)) {
    return explicit === "nba" ? "basketball" : explicit;
  }
  const hay = `${raw.badge || ""} ${raw.category || ""} ${raw.event || ""} ${raw.series || ""}`.toLowerCase();
  if (/\b(?:football|soccer|a-league|premier league|championship|la liga|serie a|bundesliga|ligue 1|champions league|europa|fa cup|mls|saudi pro|isl)\b/i.test(hay)) {
    return "football";
  }
  if (/\b(?:basketball|nba|wnba|euroleague|ncaa basketball)\b/i.test(hay)) {
    return "basketball";
  }
  if (/\b(?:boxing|ufc|mma|fight night)\b/i.test(hay)) {
    return "boxing";
  }
  if (/\b(?:motorsport|f1|formula 1|motogp|nascar|indycar)\b/i.test(hay)) {
    return "motorsport";
  }
  if (/\b(?:tennis|atp|wta|wimbledon|grand slam)\b/i.test(hay)) {
    return "tennis";
  }
  if (/\b(?:cricket|t20|odi|test|ipl|bbl|big bash|super smash|willow|psl|cpl|bcci)\b/i.test(hay)) {
    return "cricket";
  }
  return "sports";
}

export function formatHeroMatchMeta(m = {}, formatLangs = null) {
  const sportKey = detectHeroMatchSport(m);
  const sportLabel = sportKey === "basketball"
    ? "Basketball"
    : sportKey === "football"
      ? "Football"
      : sportKey === "cricket"
        ? "Cricket"
        : sportKey === "sports"
          ? "Live"
          : titleCase(sportKey);

  if (m.type === "fixture") {
    const badgeClean = titleCase(m.badge);
    const primarySport = (
      badgeClean
      && !["live", "sports", "other"].includes(badgeClean.toLowerCase())
      && (sportKey === "sports" || badgeClean.toLowerCase() === sportLabel.toLowerCase())
    )
      ? badgeClean
      : sportLabel;
    const series = m.series && m.series.toLowerCase() !== primarySport.toLowerCase() ? m.series : null;
    const langs = typeof formatLangs === "function" ? formatLangs(m.languages) : null;
    return [primarySport, series, langs].filter(Boolean);
  }

  const badgeBit = m.badge && m.badge.toLowerCase() !== sportLabel.toLowerCase() ? m.badge : null;
  const orderBit = m.matchOrder && m.matchOrder.toLowerCase() !== sportLabel.toLowerCase() ? m.matchOrder : null;
  return [sportLabel, badgeBit, orderBit].filter(Boolean);
}
