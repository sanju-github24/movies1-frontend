import { useCallback, useEffect, useRef, useState } from "react";
import {
  CONTINUE_EVENT,
  CONTINUE_PREFIX,
  markWatchedProgress,
  readContinueList,
  removeProgress,
  saveProgress,
  syncContinueFromServer,
} from "../utils/continueWatching";
import { supabase } from "../utils/supabaseClient";

const THROTTLE_MS = 10000;

/**
 * Reactive Continue Watching store backed by localStorage (`video_last_time_v1:*`)
 * and synced with MongoDB for signed-in accounts.
 * Throttles frequent playback progress writes to 10s (unless `immediate: true` or >=95% complete)
 * and stays synchronized across components, tabs (`storage` event), and visibility changes.
 */
export function useContinueWatching() {
  const [items, setItems] = useState(() => readContinueList());
  const lastSaveByKey = useRef(new Map());

  const refresh = useCallback(() => {
    setItems(readContinueList());
  }, []);

  useEffect(() => {
    refresh();
    void syncContinueFromServer();

    const onStorage = (e) => {
      if (!e.key || e.key.startsWith(CONTINUE_PREFIX)) refresh();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        refresh();
        void syncContinueFromServer();
      }
    };
    const { data: authSub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED") {
        void syncContinueFromServer({ force: true });
      }
    });

    window.addEventListener("storage", onStorage);
    window.addEventListener(CONTINUE_EVENT, refresh);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      authSub?.subscription?.unsubscribe?.();
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(CONTINUE_EVENT, refresh);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refresh]);

  const save = useCallback((item, { immediate = false } = {}) => {
    if (!item) return null;
    const key = String(item.slug || item.id || "");
    if (!key) return null;
    const dur = Number(item.duration) || 0;
    const t = Number(item.time) || 0;
    const finished = dur > 0 && t / dur >= 0.95;
    const now = Date.now();
    const prevAt = lastSaveByKey.current.get(key) || 0;

    if (!immediate && !finished && !item.nextUp && now - prevAt < THROTTLE_MS) {
      return null;
    }
    if (dur > 0 && (item.nextUp || t >= 5)) {
      lastSaveByKey.current.set(key, now);
    }
    return saveProgress(item);
  }, []);

  const remove = useCallback((idOrSlug) => {
    lastSaveByKey.current.delete(String(idOrSlug || ""));
    removeProgress(idOrSlug);
  }, []);

  const markWatched = useCallback((idOrSlug) => {
    lastSaveByKey.current.delete(String(idOrSlug || ""));
    markWatchedProgress(idOrSlug);
  }, []);

  return { items, save, remove, markWatched, refresh };
}
