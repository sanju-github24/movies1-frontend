const APK_PRIORITY_AFTER_PRIMARY = ["hdplay4u", "moviebox", "castle"];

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
 * Web browsers keep the admin-configured order untouched.
 */
export function applyApkServerOrder(order = []) {
  const list = Array.isArray(order) ? order.filter(Boolean) : [];
  const head = ["own", ...APK_PRIORITY_AFTER_PRIMARY];
  const headSet = new Set(head);
  return [...head, ...list.filter((k) => !headSet.has(k))];
}
