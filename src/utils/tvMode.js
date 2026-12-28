const TV_UA_RE = /AndroidTV|SmartTV|GoogleTV|Google\s?TV|Android\s?TV|BRAVIA|AFT[A-Z0-9]+|Tizen|Web0S|webOS|NetCast|VIERA|Shield|Mi\s?Box|CrKey|AppleTV|Roku/i;

export const TV_MODE_STORAGE_KEY = "anchor_tv_mode";
export const TV_MODE_EVENT = "anchor:tv-mode-change";

export function getTvModeOverride() {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(TV_MODE_STORAGE_KEY);
    if (raw === "on") return true;
    if (raw === "off") return false;
  } catch { /* storage blocked */ }
  return null;
}

export function isTvDevice() {
  const override = getTvModeOverride();
  if (override !== null) return override;
  try {
    if (typeof window !== "undefined") {
      const rawInfo = window.AnchorNative?.getAppInfo?.();
      if (rawInfo) {
        const parsed = typeof rawInfo === "string" ? JSON.parse(rawInfo) : rawInfo;
        if (typeof parsed?.isTv === "boolean") return parsed.isTv;
      }
    }
  } catch { /* ignore native bridge errors */ }
  if (typeof navigator === "undefined") return false;
  return TV_UA_RE.test(navigator.userAgent || "");
}

let webTvCleanup = null;

function installWebTvFocusEngine() {
  if (webTvCleanup || typeof document === "undefined" || typeof window === "undefined") return;
  if (window.__anchorTvInstalled) return;

  const markFocusable = (root) => {
    if (!root?.querySelectorAll) return;
    const els = root.querySelectorAll('[role="button"], [onclick], .cursor-pointer, article');
    for (const el of els) {
      if (el.tagName !== "A" && el.tagName !== "BUTTON" && el.tagName !== "INPUT" && !el.hasAttribute("tabindex")) {
        el.setAttribute("tabindex", "0");
        el.setAttribute("data-anchor-tv-tab", "1");
      }
    }
  };

  markFocusable(document);

  let observer = null;
  if (typeof MutationObserver !== "undefined") {
    observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (node?.nodeType === 1) markFocusable(node);
        }
      }
    });
    observer.observe(document.body || document.documentElement, { childList: true, subtree: true });
  }

  const onFocusIn = (e) => {
    if (e.target?.scrollIntoView) {
      try {
        e.target.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
      } catch { /* ignore old browsers */ }
    }
  };

  const onKeyDown = (e) => {
    const ae = document.activeElement;
    if (!ae || (e.key !== "Enter" && e.key !== " ")) return;
    if (ae.getAttribute("data-anchor-tv-tab") === "1" && ae.tagName !== "BUTTON" && ae.tagName !== "A" && ae.tagName !== "INPUT") {
      e.preventDefault();
      ae.click();
    }
  };

  document.addEventListener("focusin", onFocusIn, true);
  document.addEventListener("keydown", onKeyDown);

  webTvCleanup = () => {
    observer?.disconnect();
    document.removeEventListener("focusin", onFocusIn, true);
    document.removeEventListener("keydown", onKeyDown);
    document.querySelectorAll('[data-anchor-tv-tab="1"]').forEach((el) => {
      el.removeAttribute("tabindex");
      el.removeAttribute("data-anchor-tv-tab");
    });
    webTvCleanup = null;
  };
}

export function syncTvDocumentClass() {
  const tv = isTvDevice();
  if (typeof document !== "undefined") {
    document.documentElement.classList.toggle("is-tv", tv);
    if (tv) {
      installWebTvFocusEngine();
    } else if (webTvCleanup) {
      webTvCleanup();
    }
  }
  return tv;
}

export function setTvMode(enabled) {
  try {
    if (typeof localStorage !== "undefined") {
      if (enabled === null) localStorage.removeItem(TV_MODE_STORAGE_KEY);
      else localStorage.setItem(TV_MODE_STORAGE_KEY, enabled ? "on" : "off");
    }
  } catch { /* storage blocked */ }

  const tv = syncTvDocumentClass();
  try {
    if (typeof window !== "undefined" && typeof window.dispatchEvent === "function" && typeof CustomEvent !== "undefined") {
      window.dispatchEvent(new CustomEvent(TV_MODE_EVENT, { detail: { tv } }));
    }
  } catch { /* ignore */ }
  return tv;
}

export function toggleTvMode() {
  return setTvMode(!isTvDevice());
}
