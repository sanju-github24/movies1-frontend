import { isTvDevice } from "./tvMode.js";

export const APP_UPDATE_CHECK_EVENT = "anchor:check-app-update";

export function getInstalledApkInfo() {
  if (typeof navigator === "undefined") return null;
  if (!/AnchorMoviesApp/i.test(navigator.userAgent || "")) return null;
  try {
    const raw = typeof window !== "undefined" ? window.AnchorNative?.getAppInfo?.() : null;
    if (raw) {
      const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
      if (parsed && Number.isFinite(Number(parsed.versionCode))) {
        return {
          versionCode: Number(parsed.versionCode),
          versionName: String(parsed.versionName || "1.0.0"),
          isTv: Boolean(parsed.isTv ?? isTvDevice()),
          canNativeInstall: Boolean(window.AnchorNative?.installApkUpdate),
        };
      }
    }
  } catch { /* fallback to legacy v1 */ }
  return {
    versionCode: 1,
    versionName: "1.0.0",
    isTv: isTvDevice(),
    canNativeInstall: false,
  };
}

export function shouldPromptAppUpdate(installed, remote) {
  if (!installed || !remote) return false;
  const localCode = Number(installed.versionCode || 0);
  const remoteCode = Number(remote.versionCode || 0);
  return Number.isFinite(localCode) && Number.isFinite(remoteCode) && remoteCode > localCode;
}

export async function fetchLatestApkManifest() {
  const res = await fetch(`/downloads/version.json?t=${Date.now()}`, { cache: "no-store" });
  if (!res.ok) return null;
  return res.json();
}

export function triggerAppUpdateCheck() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(APP_UPDATE_CHECK_EVENT));
  }
}
