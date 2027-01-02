export const REMINDERS_LS_KEY = "sportsHome:reminders";

const _scheduledTimers = new Map();

function canUseStorage() {
  try {
    return typeof localStorage !== "undefined";
  } catch {
    return false;
  }
}

export function loadReminders(nowMs = Date.now()) {
  if (!canUseStorage()) return {};
  try {
    const raw = localStorage.getItem(REMINDERS_LS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const cleaned = {};
    let changed = false;
    for (const [k, val] of Object.entries(parsed)) {
      if (!val || typeof val !== "object") { changed = true; continue; }
      const startMs = Number(val.startMs);
      // Clear past reminders once kickoff passed by > 15 minutes
      if (Number.isFinite(startMs) && startMs > 0 && startMs < nowMs - 15 * 60_000) {
        changed = true;
        continue;
      }
      cleaned[k] = val;
    }
    if (changed) {
      localStorage.setItem(REMINDERS_LS_KEY, JSON.stringify(cleaned));
    }
    return cleaned;
  } catch {
    return {};
  }
}

export function saveReminders(map) {
  if (!canUseStorage()) return;
  try {
    localStorage.setItem(REMINDERS_LS_KEY, JSON.stringify(map || {}));
  } catch { /* ignore quota */ }
}

function icsDateUtc(ms) {
  const d = new Date(Number.isFinite(ms) ? ms : Date.now() + 3600_000);
  const pad = (n) => String(n).padStart(2, "0");
  return (
    d.getUTCFullYear() +
    pad(d.getUTCMonth() + 1) +
    pad(d.getUTCDate()) +
    "T" +
    pad(d.getUTCHours()) +
    pad(d.getUTCMinutes()) +
    pad(d.getUTCSeconds()) +
    "Z"
  );
}

function escapeIcsText(s) {
  return String(s || "")
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

export function buildIcsContent({ id, title, startMs, competition = "", venue = "" }) {
  const validStart = Number.isFinite(Number(startMs)) && Number(startMs) > 0
    ? Number(startMs)
    : Date.now() + 3600_000;
  const endMs = validStart + 2 * 3600_000;
  const uid = `${String(id || "match").replace(/[^a-zA-Z0-9_-]/g, "")}@1anchormovies.buzz`;

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Anchor Movies//Sports Reminders//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${icsDateUtc(Date.now())}`,
    `DTSTART:${icsDateUtc(validStart)}`,
    `DTEND:${icsDateUtc(endMs)}`,
    `SUMMARY:${escapeIcsText(title || "Live Match Reminder")}`,
    competition ? `DESCRIPTION:${escapeIcsText(competition)}` : null,
    venue ? `LOCATION:${escapeIcsText(venue)}` : null,
    "BEGIN:VALARM",
    "TRIGGER:-PT15M",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcsText(`${title || "Match"} starts soon`)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ]
    .filter(Boolean)
    .join("\r\n");
}

export function downloadMatchIcs(match) {
  if (typeof document === "undefined" || typeof Blob === "undefined") return false;
  const content = buildIcsContent(match);
  const blob = new Blob([content], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const slug = String(match.title || match.id || "match")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "match";
  const a = document.createElement("a");
  a.href = url;
  a.download = `${slug}.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

export function extractReminderPayload(item) {
  if (!item) return null;
  const id = String(item.id || "");
  if (!id) return null;
  const homeName = item.home?.name || item.home?.code || "";
  const awayName = item.away?.name || item.away?.code || "";
  const title = item.playTitle || (awayName ? `${homeName} vs ${awayName}` : homeName) || item.competition || "Sports Match";
  const startMs = Number.isFinite(Number(item.startMs)) ? Number(item.startMs) : null;
  return {
    id,
    title,
    startMs,
    competition: item.competition || item.tournament || "",
    venue: item.venue || "",
  };
}

export async function toggleMatchReminder(rawMatch, currentMap = {}) {
  const payload = extractReminderPayload(rawMatch);
  if (!payload) return { nextMap: currentMap, action: "noop", method: "none" };
  const map = { ...(currentMap || {}) };

  if (map[payload.id]) {
    delete map[payload.id];
    const timer = _scheduledTimers.get(payload.id);
    if (timer) {
      clearTimeout(timer);
      _scheduledTimers.delete(payload.id);
    }
    try {
      if (typeof window !== "undefined" && typeof window.AnchorNative?.cancelReminder === "function") {
        window.AnchorNative.cancelReminder(payload.id);
      }
    } catch { /* ignore */ }
    saveReminders(map);
    return { nextMap: map, action: "removed", method: "local" };
  }

  let method = "local";
  const epochMs = Number.isFinite(payload.startMs) ? payload.startMs : Date.now() + 3600_000;

  if (typeof window !== "undefined" && window.AnchorNative && typeof window.AnchorNative.scheduleReminder === "function") {
    try {
      window.AnchorNative.scheduleReminder(payload.id, payload.title, epochMs);
      method = "apk";
    } catch {
      method = "ics";
    }
  } else if (typeof Notification !== "undefined") {
    try {
      const perm = Notification.permission === "default" && typeof Notification.requestPermission === "function"
        ? await Promise.race([
            Notification.requestPermission(),
            new Promise((resolve) => setTimeout(() => resolve("denied"), 1200)),
          ])
        : Notification.permission;
      if (perm === "granted") {
        method = "notification";
        const delayMs = epochMs - Date.now();
        if (delayMs > 0 && delayMs <= 24 * 3600_000) {
          const id = setTimeout(() => {
            try {
              new Notification("Match starting", { body: payload.title });
            } catch { /* ignore */ }
          }, Math.max(0, delayMs - 5 * 60_000));
          _scheduledTimers.set(payload.id, id);
        }
      } else {
        downloadMatchIcs(payload);
        method = "ics";
      }
    } catch {
      downloadMatchIcs(payload);
      method = "ics";
    }
  } else {
    downloadMatchIcs(payload);
    method = "ics";
  }

  map[payload.id] = {
    id: payload.id,
    title: payload.title,
    startMs: payload.startMs,
    method,
    savedAt: Date.now(),
  };
  saveReminders(map);
  return { nextMap: map, action: "added", method };
}
