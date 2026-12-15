import { useEffect, useState } from "react";
import { backendUrl } from "./api";
import { supabase } from "./supabaseClient";

const STORAGE_KEY = "anchor_site_settings_v1";
const EVENT_NAME = "anchor-site-settings";

function readCachedSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && typeof parsed.showStories === "boolean") {
      return { showStories: parsed.showStories };
    }
  } catch { /* ignore */ }
  return null;
}

function writeCachedSettings(next) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ showStories: Boolean(next.showStories) }));
  } catch { /* ignore */ }
}

const initialCached = typeof window !== "undefined" ? readCachedSettings() : null;
let state = {
  showStories: initialCached ? initialCached.showStories : true,
  loaded: Boolean(initialCached),
};
let pending = null;

function setState(next) {
  state = {
    showStories: next.showStories !== false,
    loaded: Boolean(next.loaded),
  };
  writeCachedSettings(state);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(EVENT_NAME));
  }
}

export function loadSiteSettings(force = false) {
  if (pending && !force) return pending;
  pending = fetch(`${backendUrl}/api/site-settings${force ? `?_=${Date.now()}` : ""}`)
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)
    .then((d) => {
      if (d && typeof d.showStories === "boolean") {
        setState({ showStories: d.showStories, loaded: true });
      } else {
        setState({ showStories: state.showStories, loaded: true });
      }
      return state;
    });
  return pending;
}

async function authHeaders() {
  const { data } = await supabase.auth.getSession().catch(() => ({ data: null }));
  const token =
    data?.session?.access_token ||
    (() => {
      try {
        return localStorage.getItem("token") || "";
      } catch {
        return "";
      }
    })();
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export async function updateSiteSettings(patch) {
  const r = await fetch(`${backendUrl}/api/site-settings`, {
    method: "PUT",
    headers: await authHeaders(),
    body: JSON.stringify(patch),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    throw new Error(d.message || `Failed (${r.status})`);
  }
  setState({ showStories: d.showStories !== false, loaded: true });
  return state;
}

export function useSiteSettings() {
  const [s, setS] = useState(state);

  useEffect(() => {
    const sync = () => setS(state);
    const onStorage = (e) => {
      if (e.key !== STORAGE_KEY) return;
      const next = readCachedSettings();
      if (next) {
        state = { showStories: next.showStories, loaded: true };
        setS(state);
      }
    };
    window.addEventListener(EVENT_NAME, sync);
    window.addEventListener("storage", onStorage);
    loadSiteSettings();
    return () => {
      window.removeEventListener(EVENT_NAME, sync);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return s;
}
