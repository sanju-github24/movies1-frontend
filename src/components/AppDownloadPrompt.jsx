import React, { useEffect, useState } from "react";
import { Smartphone, Tv, Download, X, Copy, Check, RefreshCw } from "lucide-react";
import { APK_DOWNLOADS, OPEN_APP_DOWNLOAD_EVENT } from "../utils/appDownloads";
import { getInstalledApkInfo, triggerAppUpdateCheck } from "../utils/appUpdate";

const DISMISS_KEY = "anchor_apk_prompt_dismissed_at";
const DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const isInsideApk = () =>
  typeof navigator !== "undefined" && /AnchorMoviesApp/i.test(navigator.userAgent || "");

const AppDownloadPrompt = () => {
  const [bannerVisible, setBannerVisible] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [playerOpen, setPlayerOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState("");
  const installedApk = getInstalledApkInfo();

  useEffect(() => {
    const syncPlayer = () => setPlayerOpen(document.body.classList.contains("player-open"));
    syncPlayer();
    const obs = new MutationObserver(syncPlayer);
    obs.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    const onOpen = () => {
      setBannerVisible(false);
      setModalOpen(true);
    };
    window.addEventListener(OPEN_APP_DOWNLOAD_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_APP_DOWNLOAD_EVENT, onOpen);
  }, []);

  useEffect(() => {
    if (isInsideApk()) return;
    let dismissedAt = 0;
    try {
      dismissedAt = Number(localStorage.getItem(DISMISS_KEY)) || 0;
    } catch { /* storage blocked */ }
    if (dismissedAt && Date.now() - dismissedAt < DISMISS_TTL_MS) return;

    const timer = setTimeout(() => setBannerVisible(true), 2200);
    return () => clearTimeout(timer);
  }, []);

  const dismissBanner = () => {
    setBannerVisible(false);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch { /* ignore */ }
  };

  const copyDirectLink = async (key, url) => {
    try {
      await navigator.clipboard?.writeText?.(url);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((cur) => (cur === key ? "" : cur)), 1800);
    } catch { /* clipboard blocked */ }
  };

  if (playerOpen) return null;

  return (
    <>
      {bannerVisible && !modalOpen && (
        <div
          role="dialog"
          aria-label="Download 1AnchorMovies Android and TV Apps"
          className="fixed right-3 left-3 sm:left-auto sm:right-5 sm:w-[370px] z-[95] bottom-[calc(env(safe-area-inset-bottom,0px)+82px)] sm:bottom-5 rounded-2xl bg-[#101118]/95 backdrop-blur-xl border border-white/15 shadow-[0_20px_50px_rgba(0,0,0,0.75)] p-4 text-white animate-in fade-in slide-in-from-bottom-4 duration-300"
        >
          <div className="flex items-start gap-3">
            <img
              src="/favicon-cleaned-256x256.png"
              alt="1AnchorMovies"
              className="w-10 h-10 rounded-xl bg-black/50 p-1.5 shrink-0 object-contain border border-white/10"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-bold text-white truncate">
                  Download 1AnchorMovies App
                </p>
                <button
                  type="button"
                  onClick={dismissBanner}
                  aria-label="Close download prompt"
                  className="p-1 -m-1 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition"
                >
                  <X size={16} />
                </button>
              </div>
              <p className="text-xs text-gray-400 mt-0.5 leading-snug">
                Get our direct Android Mobile APK &amp; Android TV APK for one-tap streaming.
              </p>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2">
            <a
              href={APK_DOWNLOADS.mobile.path}
              download={APK_DOWNLOADS.mobile.file}
              className="inline-flex items-center justify-center gap-1.5 h-10 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition active:scale-[0.98]"
            >
              <Smartphone size={15} />
              <span>Android APK</span>
            </a>
            <a
              href={APK_DOWNLOADS.tv.path}
              download={APK_DOWNLOADS.tv.file}
              className="inline-flex items-center justify-center gap-1.5 h-10 px-3 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white text-xs font-bold transition active:scale-[0.98]"
            >
              <Tv size={15} />
              <span>TV APK</span>
            </a>
          </div>

          <button
            type="button"
            onClick={() => { setBannerVisible(false); setModalOpen(true); }}
            className="mt-2 w-full text-center text-[11px] font-medium text-sky-400 hover:text-sky-300 transition py-1"
          >
            View direct APK share links &amp; install steps
          </button>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-[210] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="apk-modal-title"
            className="w-full max-w-md rounded-2xl bg-[#111219] border border-white/15 shadow-2xl p-6 text-white"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/favicon-cleaned-256x256.png"
                  alt="1AnchorMovies"
                  className="w-11 h-11 rounded-xl bg-black/50 p-1.5 border border-white/10 object-contain"
                />
                <div>
                  <h2 id="apk-modal-title" className="text-lg font-bold text-white">
                    Download 1AnchorMovies APK
                  </h2>
                  <p className="text-xs text-gray-400">
                    Direct APKs for Android Phones &amp; Android TV / Google TV
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close"
                className="p-2 rounded-full text-gray-400 hover:text-white hover:bg-white/10 transition"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mt-5 space-y-3">
              {[
                { key: "mobile", info: APK_DOWNLOADS.mobile, accent: "bg-blue-600 hover:bg-blue-500" },
                { key: "tv", info: APK_DOWNLOADS.tv, accent: "bg-white/15 hover:bg-white/25 border border-white/15" },
              ].map(({ key, info, accent }) => (
                <div
                  key={key}
                  className="rounded-xl bg-white/[0.04] border border-white/10 p-3.5 flex flex-col gap-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {key === "mobile"
                        ? <Smartphone size={20} className="text-sky-400 shrink-0" />
                        : <Tv size={20} className="text-sky-400 shrink-0" />}
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-white truncate">{info.label}</p>
                        <p className="text-[11px] text-gray-400 truncate">{info.subtitle}</p>
                      </div>
                    </div>
                    <a
                      href={info.path}
                      download={info.file}
                      className={`inline-flex items-center gap-1.5 px-3.5 h-9 rounded-lg text-xs font-bold text-white shrink-0 transition ${accent}`}
                    >
                      <Download size={14} /> Download
                    </a>
                  </div>

                  <div className="flex items-center justify-between gap-2 rounded-lg bg-black/40 px-2.5 py-1.5 border border-white/5">
                    <span className="text-[11px] text-gray-300 truncate font-mono">{info.shareUrl}</span>
                    <button
                      type="button"
                      onClick={() => copyDirectLink(key, info.shareUrl)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-400 hover:text-sky-300 shrink-0 px-1.5 py-0.5"
                    >
                      {copiedKey === key ? <Check size={13} /> : <Copy size={13} />}
                      <span>{copiedKey === key ? "Copied" : "Copy"}</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <p className="mt-4 text-[11px] text-gray-400 leading-relaxed">
              On Android or Android TV, open the downloaded <code className="text-gray-200">.apk</code> file and allow <span className="text-gray-200">Install unknown apps</span> if prompted.
            </p>
            {installedApk && (
              <button
                type="button"
                onClick={() => { setModalOpen(false); triggerAppUpdateCheck(); }}
                className="mt-3 w-full inline-flex items-center justify-center gap-2 h-10 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-xs font-bold text-sky-300 transition"
              >
                <RefreshCw size={14} /> Check for App Update (Current: v{installedApk.versionName})
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
};

export default AppDownloadPrompt;
