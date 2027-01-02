import { useCallback, useState } from "react";

const PREFIX = "anchor_ui_state:";

export function readSessionUi(key, fallback = null) {
  try {
    if (typeof sessionStorage === "undefined") return fallback;
    const raw = sessionStorage.getItem(`${PREFIX}${key}`);
    if (raw === null) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function writeSessionUi(key, value) {
  try {
    if (typeof sessionStorage === "undefined") return;
    if (value === undefined) {
      sessionStorage.removeItem(`${PREFIX}${key}`);
      return;
    }
    sessionStorage.setItem(`${PREFIX}${key}`, JSON.stringify(value));
  } catch { /* private mode / quota */ }
}

/**
 * Like React.useState, backed by sessionStorage so navigating away and pressing
 * Android/browser Back keeps the user's selected tab, filter pill, series, or season.
 */
export function useSessionUiState(key, initialValue) {
  const [val, setVal] = useState(() => {
    const saved = readSessionUi(key, undefined);
    if (saved !== undefined) return saved;
    return typeof initialValue === "function" ? initialValue() : initialValue;
  });

  const setPersisted = useCallback((nextOrUpdater) => {
    setVal((prev) => {
      const next = typeof nextOrUpdater === "function" ? nextOrUpdater(prev) : nextOrUpdater;
      writeSessionUi(key, next);
      return next;
    });
  }, [key]);

  return [val, setPersisted];
}
