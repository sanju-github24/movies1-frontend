import React, { useEffect, useRef, useState } from "react";
import { scheduleAfterRender } from "../utils/deferAdLoad";

const MbidadmBanner = () => {
  const containerRef = useRef(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const mountNode = containerRef.current;
    if (!mountNode) return;

    let observer = null;
    let resizeObs = null;
    let fallbackTimer = null;

    const hasRealAd = () => {
      const placeholder = mountNode.querySelector("[data-banner-id]") || mountNode;
      // Ignore wrapper <div>s (e.g. .gfpl-wrapper) whose fixed inline width/height
      // are pre-sized even when the creative iframe receives HTTP 204 No Content.
      const candidates = placeholder.querySelectorAll("iframe, img, ins, a");
      for (const el of candidates) {
        const rect = el.getBoundingClientRect();
        if (rect.height < 16 || rect.width < 50) continue;

        if (el.tagName === "IMG") {
          if (!el.complete || el.naturalHeight <= 0) continue;
          return true;
        }

        if (el.tagName === "IFRAME") {
          const src = (el.getAttribute("src") || "").trim();
          const hasSrcDoc = !!(el.getAttribute("srcdoc") || "").trim();
          if (!hasSrcDoc && (!src || src === "about:blank" || src.startsWith("javascript:"))) continue;
          try {
            const href = el.contentWindow?.location?.href || "";
            const doc = el.contentDocument;
            const bodyEmpty = doc
              ? !doc.body || (doc.body.childElementCount === 0 && !doc.body.textContent.trim())
              : true;
            // Same-origin empty/about:blank (including HTTP 204 aborted navigations) -> no ad.
            if (!href || href === "about:blank" || bodyEmpty) continue;
            return true;
          } catch {
            // SecurityError proves a real cross-origin document committed inside the frame.
            return true;
          }
        }

        if (el.querySelector("img, svg, canvas, iframe") || el.textContent.trim().length > 0) {
          return true;
        }
      }
      return false;
    };

    const syncLoaded = () => {
      if (hasRealAd()) setLoaded(true);
    };

    const cancelDeferred = scheduleAfterRender(() => {
      mountNode.innerHTML = "";

      const adPlaceholder = document.createElement("div");
      adPlaceholder.setAttribute("data-banner-id", "2026421");
      mountNode.appendChild(adPlaceholder);

      if (typeof MutationObserver === "function") {
        observer = new MutationObserver(() => {
          syncLoaded();
          mountNode.querySelectorAll("img, iframe").forEach((node) => {
            if (!node.dataset.adBound) {
              node.dataset.adBound = "1";
              node.addEventListener("load", syncLoaded, { once: true });
            }
          });
        });
        observer.observe(mountNode, { childList: true, subtree: true, attributes: true });
      }

      if (typeof ResizeObserver === "function") {
        resizeObs = new ResizeObserver(syncLoaded);
        resizeObs.observe(adPlaceholder);
      }

      const script = document.createElement("script");
      script.async = true;
      script.src = `https://js.mbidadm.com/static/scripts.js?cb=${Date.now()}`;
      script.setAttribute("data-admpid", "452435");
      script.onload = syncLoaded;
      script.onerror = () => {
        setLoaded(false);
        mountNode.innerHTML = "";
      };

      mountNode.appendChild(script);
      fallbackTimer = window.setTimeout(syncLoaded, 1500);
    }, 2000);

    return () => {
      cancelDeferred();
      if (observer) observer.disconnect();
      if (resizeObs) resizeObs.disconnect();
      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
      mountNode.innerHTML = "";
    };
  }, []);

  return (
    <div
      aria-hidden={!loaded || undefined}
      className={
        loaded
          ? "w-full flex flex-col items-center justify-center my-6 px-4"
          : "w-full h-0 overflow-hidden m-0 p-0 border-0 pointer-events-none"
      }
    >
      <div
        className={
          loaded
            ? "relative flex flex-col items-center justify-center p-2 rounded-2xl bg-neutral-900/40 border border-white/5 shadow-2xl transition-all duration-300 hover:border-white/10 min-w-[min(320px,100%)] sm:min-w-[320px] min-h-[110px] max-w-full"
            : "w-full"
        }
      >
        {loaded && (
          <span className="absolute top-1 right-3 text-[9px] font-semibold tracking-wider text-gray-500/60 uppercase pointer-events-none">
            Advertisement
          </span>
        )}

        <div
          ref={containerRef}
          className="w-full flex justify-center items-center overflow-hidden rounded-xl"
        />
      </div>
    </div>
  );
};

export default MbidadmBanner;
