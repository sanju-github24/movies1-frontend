const DEFAULT_TZ = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
};

function tzDateParts(ms, timeZone) {
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  const map = {};
  for (const p of fmt.formatToParts(new Date(ms))) {
    map[p.type] = p.value;
  }
  return map;
}

function tzDayKey(ms, timeZone) {
  const p = tzDateParts(ms, timeZone);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

function monthNum(monStr) {
  const MONTHS = {
    jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
    jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
  };
  return MONTHS[String(monStr || "").slice(0, 3).toLowerCase()] ?? -1;
}

/**
 * Parses timestamps from BCCI, WT20, Cricbuzz, ESPN Football/NBA (including "EST"/"EDT"/"IST"
 * strings, DD-MM-YYYY, ISO-8601, epoch s/ms) into epoch milliseconds.
 */
export function parseSportsTimeMs(input, nowMs = Date.now()) {
  if (input === null || input === undefined || input === "") return null;
  if (typeof input === "number") {
    if (!Number.isFinite(input) || input <= 0) return null;
    return input < 1e11 ? input * 1000 : input;
  }

  let s = String(input).trim();
  if (!s) return null;

  // Pure numeric epoch string
  if (/^\d{10,13}$/.test(s)) {
    const n = Number(s);
    return n < 1e11 ? n * 1000 : n;
  }

  // Strip common weekday noise before numeric patterns while keeping zone markers
  // e.g. "01/02 - 7:30 PM EST" or "Fri, Jan 2, 7:30 PM EST" or "Sat 3 Jan 2027, 8:30 AM IST"
  const tzMatch = s.match(/\b(EST|EDT|IST|UTC|GMT)\b/i);
  const tzName = tzMatch ? tzMatch[1].toUpperCase() : "";
  const tzOffsetMin =
    tzName === "EST" ? -300
      : tzName === "EDT" ? -240
        : tzName === "IST" ? 330
          : (tzName === "UTC" || tzName === "GMT") ? 0
            : null;

  // Try ESPN NBA short style: "1/2 - 7:30 PM EST" or "01/02 7:30 PM EST" or "7:30 PM EST"
  const mdTime = s.match(/(?:(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s*[-,]?\s*)?(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)\s*(EST|EDT|IST|UTC|GMT)?$/i);
  if (mdTime && (mdTime[1] || mdTime[8])) {
    const ref = new Date(nowMs);
    let year = mdTime[3] ? Number(mdTime[3].length === 2 ? `20${mdTime[3]}` : mdTime[3]) : ref.getUTCFullYear();
    const monthIdx = mdTime[1] ? Number(mdTime[1]) - 1 : ref.getUTCMonth();
    const day = mdTime[2] ? Number(mdTime[2]) : ref.getUTCDate();
    let hour = Number(mdTime[4]);
    const min = Number(mdTime[5]);
    const ampm = mdTime[7].toUpperCase();
    if (ampm === "PM" && hour < 12) hour += 12;
    if (ampm === "AM" && hour === 12) hour = 0;
    const zoneMin = mdTime[8]
      ? (mdTime[8].toUpperCase() === "EST" ? -300 : mdTime[8].toUpperCase() === "EDT" ? -240 : mdTime[8].toUpperCase() === "IST" ? 330 : 0)
      : tzOffsetMin;

    if (zoneMin !== null && monthIdx >= 0 && monthIdx <= 11 && day >= 1 && day <= 31) {
      let ms = Date.UTC(year, monthIdx, day, hour, min, 0) - zoneMin * 60_000;
      // Handle Dec->Jan year boundary for M/D strings without explicit year
      if (!mdTime[3] && mdTime[1] && ms < nowMs - 180 * 86400_000) {
        ms = Date.UTC(year + 1, monthIdx, day, hour, min, 0) - zoneMin * 60_000;
      }
      return ms;
    }
  }

  // DD-MM-YYYY optional time (e.g. "02-01-2027" or "01:45:00 PM 02-01-2027")
  const dmyMatch = s.match(/^(?:(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?\s+)?(\d{2})-(\d{2})-(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?(?:\s*(EST|EDT|IST|UTC|GMT))?$/i);
  if (dmyMatch) {
    const day = Number(dmyMatch[5]);
    const mon = Number(dmyMatch[6]) - 1;
    const year = Number(dmyMatch[7]);
    let h = Number(dmyMatch[1] ?? dmyMatch[8] ?? 0);
    const m = Number(dmyMatch[2] ?? dmyMatch[9] ?? 0);
    const ap = (dmyMatch[4] || dmyMatch[11] || "").toUpperCase();
    if (ap === "PM" && h < 12) h += 12;
    if (ap === "AM" && h === 12) h = 0;
    const offMin = tzOffsetMin ?? 330; // legacy BCCI strings without zone are IST
    return Date.UTC(year, mon, day, h, m, 0) - offMin * 60_000;
  }

  // "DD MMM YYYY HH:MM IST/EST"
  const txtMatch = s.match(/(\d{1,2})\s+([A-Za-z]{3,9})(?:\s+(\d{4}))?(?:[,\s]+(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?)?/i);
  if (txtMatch && tzOffsetMin !== null) {
    const day = Number(txtMatch[1]);
    const mon = monthNum(txtMatch[2]);
    const year = txtMatch[3] ? Number(txtMatch[3]) : new Date(nowMs).getUTCFullYear();
    if (mon >= 0) {
      let h = Number(txtMatch[4] || 0);
      const m = Number(txtMatch[5] || 0);
      const ap = (txtMatch[6] || "").toUpperCase();
      if (ap === "PM" && h < 12) h += 12;
      if (ap === "AM" && h === 12) h = 0;
      return Date.UTC(year, mon, day, h, m, 0) - tzOffsetMin * 60_000;
    }
  }

  // Replace trailing EST/EDT/IST so native Date.parse preserves exact zone offset
  if (tzName === "EST") s = s.replace(/\bEST\b/i, "GMT-0500");
  else if (tzName === "EDT") s = s.replace(/\bEDT\b/i, "GMT-0400");
  else if (tzName === "IST") s = s.replace(/\bIST\b/i, "GMT+0530");

  const parsed = Date.parse(s);
  if (Number.isFinite(parsed)) return parsed;
  return null;
}

/**
 * Combines a BCCI MatchDate + optional MatchTime ("13:30" or "01:30 PM") cleanly in IST (+05:30).
 */
export function parseBcciStartMs(matchDate, matchTime) {
  if (!matchDate) return null;
  const baseMs = parseSportsTimeMs(matchDate);
  if (!matchTime) return baseMs;
  const t = String(matchTime).trim().match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?/i);
  if (!t) return baseMs;
  let hh = Number(t[1]);
  const mm = Number(t[2]);
  const ap = (t[3] || "").toUpperCase();
  if (ap === "PM" && hh < 12) hh += 12;
  if (ap === "AM" && hh === 12) hh = 0;

  // Extract YYYY-MM-DD in IST from baseMs or raw string
  const isoDate = String(matchDate).match(/(\d{4})-(\d{2})-(\d{2})/);
  if (isoDate) {
    return Date.UTC(Number(isoDate[1]), Number(isoDate[2]) - 1, Number(isoDate[3]), hh, mm, 0) - 330 * 60_000;
  }
  if (baseMs) {
    const ist = tzDateParts(baseMs, "Asia/Kolkata");
    return Date.UTC(Number(ist.year), Number(ist.month) - 1, Number(ist.day), hh, mm, 0) - 330 * 60_000;
  }
  return baseMs;
}

/**
 * Formats an epoch ms or timestamp string into viewer's local timezone:
 * - "Today, 1:45 PM"
 * - "Tomorrow, 8:30 AM"
 * - "Sat 3 Jan, 8:30 AM"
 * Zero seconds, zero "02-01-2027" numeric dates.
 */
export function formatMatchDateTimeLocal(input, { nowMs = Date.now(), timeZone } = {}) {
  const tz = timeZone || DEFAULT_TZ();
  const ms = typeof input === "number" ? input : parseSportsTimeMs(input, nowMs);
  if (!Number.isFinite(ms)) {
    return sanitizeFallbackTimeLabel(input);
  }

  const timeStr = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(ms));

  const targetKey = tzDayKey(ms, tz);
  const todayKey = tzDayKey(nowMs, tz);
  const tomorrowKey = tzDayKey(nowMs + 86_400_000, tz);

  if (targetKey === todayKey) return `Today, ${timeStr}`;
  if (targetKey === tomorrowKey) return `Tomorrow, ${timeStr}`;

  const dateFmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  const parts = dateFmt.formatToParts(new Date(ms));
  const map = {};
  for (const p of parts) map[p.type] = p.value;
  const dayLabel = `${map.weekday || ""} ${map.day || ""} ${map.month || ""}`.replace(/\s+/g, " ").trim();
  return `${dayLabel}, ${timeStr}`;
}

function sanitizeFallbackTimeLabel(raw) {
  if (!raw) return "";
  return String(raw)
    .replace(/:\d{2}(?=\s*(?:AM|PM)\b)/gi, "")
    .replace(/\b\d{2}-\d{2}-\d{4}\b/g, "")
    .replace(/\s*\b(IST|EST|EDT)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Job 5: For upcoming matches starting within 3 hours, returns "Starts in 2h 14m".
 */
export function formatStartsInWithin3h(startMs, nowMs = Date.now()) {
  if (!Number.isFinite(startMs)) return "";
  const diffMs = startMs - nowMs;
  if (diffMs <= 0 || diffMs > 3 * 3600_000) return "";
  const totalMins = Math.floor(diffMs / 60_000);
  if (totalMins < 1) return "Starting soon";
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hrs > 0) return `Starts in ${hrs}h ${mins}m`;
  return `Starts in ${mins}m`;
}

export function formatMatchTimeParts(input, opts = {}) {
  const nowMs = opts.nowMs ?? Date.now();
  const ms = typeof input === "number" ? input : parseSportsTimeMs(input, nowMs);
  const startLabel = Number.isFinite(ms)
    ? formatMatchDateTimeLocal(ms, opts)
    : sanitizeFallbackTimeLabel(input);
  const countdownText = Number.isFinite(ms) ? formatStartsInWithin3h(ms, nowMs) : "";
  return {
    startMs: Number.isFinite(ms) ? ms : null,
    startLabel,
    countdownText,
  };
}
