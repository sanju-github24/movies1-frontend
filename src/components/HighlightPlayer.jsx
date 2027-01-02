import React, { Suspense, lazy, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Loader2 } from "lucide-react";
import { backendUrl } from "../utils/api";
import { resolveMovieboxHighlightStream } from "../utils/cricbuzz";
import { useMobileBackHandler } from "../utils/mobileBackStack";

const VideoPlayer = lazy(() => import("../paged/VideoPlayer"));

/* A match highlight in our own VideoPlayer rather than a framed mini box or
   someone else's page. Renders full-viewport via VideoPlayer (same controls,
   seekbar, quality, lock and back button as every other video on the site). */

export async function bcciStream(pageUrl) {
  const r = await fetch(`${backendUrl}/api/bcci/play?url=${encodeURIComponent(pageUrl)}`);
  const d = await r.json().catch(() => null);
  if (!d?.success || !d.url) throw new Error(d?.error || "This highlight could not be opened.");
  return d.url;
}

export default function HighlightPlayer({ title, page, stream, mbSubjectId = "", poster = "", accent = "#38bdf8", onClose }) {
  const [url, setUrl] = useState(stream || "");
  const [error, setError] = useState("");

  useEffect(() => {
    if (stream) { setUrl(stream); setError(""); return; }
    if (!page && !mbSubjectId) return;
    let alive = true;
    setUrl(""); setError("");
    const loader = mbSubjectId ? resolveMovieboxHighlightStream(mbSubjectId) : bcciStream(page);
    loader.then((u) => alive && setUrl(u), (e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [page, stream, mbSubjectId]);

  // Esc & Android Back closes while resolving/errored; VideoPlayer handles Back once mounted.
  useMobileBackHandler(!url, () => onClose?.());
  useEffect(() => {
    if (url) return;
    const onKey = (e) => { if (e.key === "Escape") onClose?.(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [url, onClose]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);

  return createPortal((
    <div
      className="fixed inset-0 z-[2147483000] bg-black"
      style={{ paddingLeft: "env(safe-area-inset-left)", paddingRight: "env(safe-area-inset-right)" }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      {url ? (
        <Suspense
          fallback={
            <div className="relative w-full h-full flex flex-col items-center justify-center gap-4 px-6 text-white">
              <Loader2 className="w-9 h-9 animate-spin" style={{ color: accent }} />
              <p className="text-[11px] font-black uppercase tracking-[0.2em] text-white/60">Loading player</p>
            </div>
          }
        >
          <VideoPlayer
            inline
            src={url}
            title={title}
            poster={poster}
            backdrop={poster}
            allowShort
            onBackClick={onClose}
          />
        </Suspense>
      ) : (
        <div className="relative w-full h-full flex flex-col items-center justify-center gap-4 px-6 text-white">
          <button
            type="button"
            onClick={onClose}
            aria-label="Go back"
            className="absolute top-4 left-4 min-h-11 min-w-11 p-2.5 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          {error ? (
            <>
              <p className="text-center text-sm text-gray-300 max-w-md">{error}</p>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-white/15 hover:bg-white/25 text-sm font-bold text-white"
              >
                Go back
              </button>
            </>
          ) : (
            <>
              <Loader2 className="w-9 h-9 animate-spin" style={{ color: accent }} />
              <p className="text-[11px] font-black uppercase tracking-[0.2em] text-white/60">Loading highlights</p>
            </>
          )}
        </div>
      )}
    </div>
  ), document.body);
}
