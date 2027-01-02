import { useEffect, useRef } from "react";

// LIFO stack of active UI back handlers (players, detail sheets, drawers, dialogs).
// Android APK MainActivity calls window.__anchorHandleMobileBack() on hardware Back
// before falling back to webView.goBack(), keeping the user's underlying scroll/tabs intact.
const _stack = [];

export function registerMobileBackHandler(fn) {
  if (typeof fn !== "function") return () => {};
  const entry = { fn };
  _stack.push(entry);
  return () => {
    const idx = _stack.lastIndexOf(entry);
    if (idx !== -1) _stack.splice(idx, 1);
  };
}

export function handleMobileBack() {
  for (let i = _stack.length - 1; i >= 0; i--) {
    const entry = _stack[i];
    if (!entry) continue;
    try {
      const handled = entry.fn();
      if (handled !== false) return true;
    } catch { /* try next handler */ }
  }
  return false;
}

export function resetMobileBackStack() {
  _stack.length = 0;
}

if (typeof window !== "undefined") {
  window.__anchorHandleMobileBack = handleMobileBack;
}

export function useMobileBackHandler(active, onBack) {
  const cbRef = useRef(onBack);
  cbRef.current = onBack;

  useEffect(() => {
    if (!active) return undefined;
    return registerMobileBackHandler(() => {
      cbRef.current?.();
      return true;
    });
  }, [active]);
}
