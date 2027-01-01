const APK_PRIORITY_AFTER_PRIMARY = ["hdplay4u", "moviebox", "castle"];
const BROWSER_ZERO_VPS_PROVIDERS = ["moviebox", "castle"];

/** True when running inside the Android Mobile or TV APK WebView wrapper. */
export function isApkClient() {
  try {
    if (typeof window !== "undefined" && window.AnchorNative?.getAppInfo) {
      return true;
    }
  } catch { /* ignore bridge lookup errors */ }
  if (typeof navigator === "undefined") return false;
  return /AnchorMoviesApp|AnchorTV/i.test(navigator.userAgent || "");
}

/**
 * APK server order override: keeps primary (`own`) first, then forces
 * hdplay4u -> moviebox -> castle immediately after primary (zero VPS segment
 * bandwidth in APK via native bypass), followed by remaining servers.
 */
export function applyApkServerOrder(order = []) {
  const list = Array.isArray(order) ? order.filter(Boolean) : [];
  const head = ["own", ...APK_PRIORITY_AFTER_PRIMARY];
  const headSet = new Set(head);
  return [...head, ...list.filter((k) => !headSet.has(k))];
}

/**
 * Ignore `hdplay4u` pin promotion on website browsers so pinned releases still
 * try MoviBox / Castle before VPS-proxied HDPlay4u (saving the 5 TB VPS budget).
 * APKs keep full pin priority since native bypass avoids VPS segment traffic.
 */
export function filterPinnedKeysForClient(pinnedKeys = [], { apkClient = isApkClient() } = {}) {
  const list = Array.isArray(pinnedKeys) ? pinnedKeys.filter(Boolean) : [];
  return apkClient ? list : list.filter((k) => k !== "hdplay4u");
}

/**
 * Website browser server order override: keep `hdplay4u` enabled as a fallback,
 * but ensure `moviebox` and `castle` (whichever are enabled in `order`) always
 * run BEFORE `hdplay4u` so browsers only touch `hdplay4u` when unavailable.
 */
export function applyBrowserServerOrder(order = []) {
  const list = [...new Set((Array.isArray(order) ? order : []).filter(Boolean))];
  const hdIdx = list.indexOf("hdplay4u");
  if (hdIdx < 0) return list;

  let lastFreeIdx = -1;
  for (const key of BROWSER_ZERO_VPS_PROVIDERS) {
    const idx = list.indexOf(key);
    if (idx > lastFreeIdx) lastFreeIdx = idx;
  }
  if (lastFreeIdx < 0 || hdIdx > lastFreeIdx) return list;

  const withoutHd = list.filter((k) => k !== "hdplay4u");
  let insertAfter = -1;
  for (const key of BROWSER_ZERO_VPS_PROVIDERS) {
    const idx = withoutHd.indexOf(key);
    if (idx > insertAfter) insertAfter = idx;
  }
  return [
    ...withoutHd.slice(0, insertAfter + 1),
    "hdplay4u",
    ...withoutHd.slice(insertAfter + 1),
  ];
}
