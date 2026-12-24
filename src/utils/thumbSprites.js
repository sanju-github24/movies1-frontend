const TIME_RE = /^\s*((?:\d+:)?\d{1,2}:\d{2}(?:[.,]\d+)?|\d+(?:[.,]\d+)?)\s*-->\s*((?:\d+:)?\d{1,2}:\d{2}(?:[.,]\d+)?|\d+(?:[.,]\d+)?)/;

/** Parse a WebVTT timestamp ("HH:MM:SS.mmm", "MM:SS.mmm", or "SS.mmm") to seconds. */
export function parseVttTime(ts) {
  const clean = String(ts || "").trim().replace(",", ".");
  if (!clean) return NaN;
  const parts = clean.split(":").map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return NaN;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0];
}

function resolveSpriteUrl(rawPath, baseUrl) {
  if (!rawPath) return "";
  if (/^(?:https?:|blob:|data:)/i.test(rawPath)) return rawPath;
  if (baseUrl) {
    try { return new URL(rawPath, baseUrl).href; } catch { /* ignore */ }
  }
  return rawPath;
}

/**
 * Parse a WebVTT storyboard file into `{ start, end, url, x, y, w, h }[]`.
 * Handles both `#xywh=pixel:x,y,w,h` and `#xywh=x,y,w,h`, plus full-image cues.
 */
export function parseThumbsVtt(vttText, baseUrl = "") {
  const lines = String(vttText || "").replace(/\r\n?/g, "\n").split("\n");
  const cues = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(TIME_RE);
    if (!m) continue;
    const start = parseVttTime(m[1]);
    const end = parseVttTime(m[2]);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;

    // Advance to the non-empty payload line inside this cue block
    let j = i + 1;
    let payload = "";
    while (j < lines.length && lines[j].trim() !== "") {
      const l = lines[j].trim();
      if (!l.startsWith("NOTE")) {
        payload = l;
        break;
      }
      j += 1;
    }
    if (!payload) continue;

    const hashIdx = payload.indexOf("#");
    const rawUrl = (hashIdx >= 0 ? payload.slice(0, hashIdx) : payload).trim();
    const frag = hashIdx >= 0 ? payload.slice(hashIdx + 1) : "";
    const url = resolveSpriteUrl(rawUrl, baseUrl);
    if (!url) continue;

    const xywh = frag.match(/xywh=(?:pixel:)?(\d+),(\d+),(\d+),(\d+)/i);
    cues.push({
      start,
      end,
      url,
      x: xywh ? Number(xywh[1]) : 0,
      y: xywh ? Number(xywh[2]) : 0,
      w: xywh ? Number(xywh[3]) : 0,
      h: xywh ? Number(xywh[4]) : 0,
    });
  }
  cues.sort((a, b) => a.start - b.start);
  return cues;
}

/** Binary-search the cue matching `timeSec`. */
export function findThumbCue(cues, timeSec) {
  if (!Array.isArray(cues) || !cues.length || !Number.isFinite(timeSec)) return null;
  let lo = 0;
  let hi = cues.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const c = cues[mid];
    if (timeSec < c.start) hi = mid - 1;
    else if (timeSec >= c.end) lo = mid + 1;
    else return c;
  }
  if (hi >= 0) return cues[hi];
  return cues[0];
}

/**
 * Percentage-based CSS background style that crops `(x, y, w, h)` from a
 * `natSize = { w, h }` sprite sheet cleanly at any responsive container size.
 */
export function spriteBgStyle(cue, natSize) {
  if (!cue?.url) return null;
  if (!cue.w || !cue.h) {
    return {
      backgroundImage: `url("${cue.url}")`,
      backgroundSize: "cover",
      backgroundPosition: "center",
      backgroundRepeat: "no-repeat",
    };
  }
  if (!natSize?.w || !natSize?.h || natSize.w < cue.w || natSize.h < cue.h) return null;
  const cols = natSize.w / cue.w;
  const rows = natSize.h / cue.h;
  const posX = natSize.w > cue.w ? (cue.x / (natSize.w - cue.w)) * 100 : 0;
  const posY = natSize.h > cue.h ? (cue.y / (natSize.h - cue.h)) * 100 : 0;
  return {
    backgroundImage: `url("${cue.url}")`,
    backgroundSize: `${cols * 100}% ${rows * 100}%`,
    backgroundPosition: `${posX}% ${posY}%`,
    backgroundRepeat: "no-repeat",
  };
}
