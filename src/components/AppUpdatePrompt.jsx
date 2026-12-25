import React, { useEffect, useState } from "react";
import { RefreshCw, Download, X, CheckCircle2 } from "lucide-react";
import {
  APP_UPDATE_CHECK_EVENT,
  fetchLatestApkManifest,
  getInstalledApkInfo,
  shouldPromptAppUpdate,
} from "../utils/appUpdate";

const SNOOZE_KEY = "anchor_apk_update_snooze";
const SNOOZE_TTL_MS = 24 * 60 * 60 * 1000;

const AppUpdatePrompt = () => {
  const [installed, setInstalled] = useState(null);
  const [remote, setRemote] = useState(null);
  const [open, setOpen] = useState(false);
  const [playerOpen, setPlayerOpen] = useState(false);
  const [progress, setProgress] = useState(null); // { pct, state }

  useEffect(() => {
    const syncPlayer = () => setPlayerOpen(document.body.classList.contains("player-open"));
    syncPlayer();
    const obs = new MutationObserver(syncPlayer);
    obs.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    window.__anchorUpdateProgress = (pct, state) => {
      setProgress({ pct: Number(pct), state: String(state || "downloading") });
    };
    return () => {
      if (window.__anchorUpdateProgress) delete window.__anchorUpdateProgress;
    };
  }, []);

  useEffect(() => {
    const info = getInstalledApkInfo();
    setInstalled(info);
    if (!info) return undefined;

    let active = true;
    const check = async (force = false) => {
      try {
        const manifest = await fetchLatestApkManifest();
        if (!active || !shouldPromptAppUpdate(info, manifest)) return;
        setRemote(manifest);
        if (!force) {
          try {
            const raw = localStorage.getItem(SNOOZE_KEY);
            const snooze = raw ? JSON.parse(raw) : null;
            if (snooze?.versionCode === manifest.versionCode && Date.now() - snooze.at < SNOOZE_TTL_MS) {
              return;
            }
          } catch { /* ignore storage errors */ }
        }
        setOpen(true);
      } catch { /* ignore offline manifest error */ }
    };

    const timer = setTimeout(() => check(false), 1200);
    const onManual = () => check(true);
    window.addEventListener(APP_UPDATE_CHECK_EVENT, onManual);
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener(APP_UPDATE_CHECK_EVENT, onManual);
    };
  }, []);

  if (!installed || !remote || !open || playerOpen) return null;

  const isTv = Boolean(installed.isTv);
  const apkUrl = isTv ? remote.tvUrl : remote.mobileUrl;
  const fileName = isTv ? "1AnchorMovies-TV.apk" : "1AnchorMovies-Mobile.apk";
  const busy = progress && (progress.state === "downloading" || progress.state === "installing");

  const snooze = () => {
    setOpen(false);
    try {
      localStorage.setItem(SNOOZE_KEY, JSON.stringify({ versionCode: remote.versionCode, at: Date.now() }));
    } catch { /* ignore */ }
  };

  const handleInstallClick = (e) => {
    if (installed.canNativeInstall && window.AnchorNative?.installApkUpdate) {
      e.preventDefault();
      setProgress({ pct: 0, state: "downloading" });
      window.AnchorNative.installApkUpdate(apkUrl, fileName);
    }
  };

  return (
    <div className="fixed inset-0 z-[220] flex items-end sm:items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="apk-update-title"
        className="w-full max-w-md rounded-2xl bg-[#111219] border border-sky-400/30 shadow-2xl p-5 sm:p-6 text-white"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center text-sky-400 shrink-0">
              <RefreshCw size={20} className={busy ? "animate-spin" : ""} />
            </div>
            <div>
              <h2 id="apk-update-title" className="text-base sm:text-lg font-bold text-white">
                App Update Available (v{remote.versionName})
              </h2>
              <p className="text-xs text-gray-400">
                Installed: v{installed.versionName} · {isTv ? "Android TV App" : "Android Mobile App"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={snooze}
            aria-label="Close update dialog"
            className="p-2 rounded-full text-gray-400 hover:text-white hover:bg-white/10 transition"
          >
            <X size={18} />
          </button>
        </div>

        {remote.notes && (
          <p className="mt-3 text-xs sm:text-sm text-gray-300 leading-relaxed bg-white/[0.04] rounded-xl p-3 border border-white/10">
            {remote.notes}
          </p>
        )}

        {progress && (
          <div className="mt-4">
            <div className="flex items-center justify-between text-xs font-semibold mb-1.5">
              <span className={progress.state === "error" ? "text-red-400" : "text-sky-400"}>
                {progress.state === "error"
                  ? "Download failed — tap Update Now to retry"
                  : progress.state === "installing"
                    ? "Ready — opening installer..."
                    : `Downloading update… ${Math.max(0, progress.pct)}%`}
              </span>
              {progress.state === "installing" && <CheckCircle2 size={14} className="text-emerald-400" />}
            </div>
            {progress.state !== "error" && (
              <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-sky-500 transition-[width] duration-200"
                  style={{ width: `${Math.max(5, Math.min(100, progress.pct || 0))}%` }}
                />
              </div>
            )}
          </div>
        )}

        <div className="mt-5 flex items-center gap-2.5">
          <button
            type="button"
            onClick={snooze}
            className="flex-1 h-11 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-sm font-semibold text-white transition"
          >
            Later
          </button>
          <a
            href={apkUrl}
            download={fileName}
            autoFocus={isTv}
            onClick={handleInstallClick}
            className="flex-1 inline-flex items-center justify-center gap-2 h-11 rounded-xl bg-blue-600 hover:bg-blue-500 text-sm font-bold text-white transition"
          >
            <Download size={16} />
            <span>{busy ? "Updating…" : "Update Now"}</span>
          </a>
        </div>
      </div>
    </div>
  );
};

export default AppUpdatePrompt;
