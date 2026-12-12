import { useEffect, useState } from "react";
import { backendUrl } from "./api";
import { supabase } from "./supabaseClient";

export const LOGO_MAX = 300;
const MAX_CACHE_ENTRIES = 200;

const logoCache = new Map();
const inFlight = new Map();

/** Accepts only trimmed https:// URLs up to 300 chars; returns "" otherwise. */
export function sanitizeHttpsLogo(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed.startsWith("https://")) return "";
  return trimmed.slice(0, LOGO_MAX);
}

/** Ensures TMDB image URLs use the w500 size segment when upgrading from TMDB details. */
export function upgradeTmdbLogoW500(url) {
  const safe = sanitizeHttpsLogo(url);
  if (!safe) return "";
  if (safe.startsWith("https://image.tmdb.org/t/p/")) {
    return sanitizeHttpsLogo(
      safe.replace(/\/t\/p\/(?:w\d+|original)\//, "/t/p/w500/")
    );
  }
  return safe;
}

const isAspectFriendly = (img) => {
  const w = Number(img?.width) || 0;
  const h = Number(img?.height) || 0;
  if (!(w > 0 && h > 0)) return false;
  const ratio = w / h;
  return ratio >= 1.25 && ratio <= 8;
};

/**
 * Picks an aspect-friendly English or no-language TMDB logo at w500 size
 * from a /api/tmdb-details data payload.
 */
export function pickAspectFriendlyTmdbLogo(data) {
  if (!data || typeof data !== "object") return "";
  const logos = Array.isArray(data.images?.logos) ? data.images.logos : [];
  const chosen =
    logos.find((l) => l.lang === "en" && isAspectFriendly(l)) ||
    logos.find((l) => !l.lang && isAspectFriendly(l)) ||
    logos.find((l) => isAspectFriendly(l)) ||
    logos.find((l) => l.lang === "en") ||
    logos.find((l) => !l.lang) ||
    logos[0];
  return upgradeTmdbLogoW500(chosen?.url || data.title_logo || "");
}

/** Checks an already-loaded movies list (from parent prop) for a matching title_logo. */
export function getMatchedMovieLogo(item, movies = []) {
  if (!item || !Array.isArray(movies) || !movies.length) return "";
  const matched = movies.find(
    (m) =>
      (item.slug && m?.slug === item.slug) ||
      (item.tmdb_id && String(m?.tmdb_id) === String(item.tmdb_id))
  );
  return sanitizeHttpsLogo(matched?.title_logo || matched?.logo || "");
}

function setBoundedCache(key, value) {
  logoCache.set(key, value);
  if (logoCache.size > MAX_CACHE_ENTRIES) {
    logoCache.delete(logoCache.keys().next().value);
  }
}

function cacheKeyFor(item) {
  if (!item || typeof item !== "object") return "";
  return String(item.slug || item.id || item.tmdb_id || "").trim();
}

/**
 * Lazily resolves a title's logo when missing on the Continue Watching record:
 * 1) Already stored in `watch_html.title_logo` in Supabase (matches by slug or tmdb_id)
 * 2) Fallback to TMDB `/api/tmdb-details` (English/no-language, w500, aspect-friendly)
 * Cached in memory per session; never throws or blocks rendering.
 */
export async function resolveContinueLogo(item, movies = []) {
  const direct = sanitizeHttpsLogo(item?.logo) || getMatchedMovieLogo(item, movies);
  if (direct) return direct;

  const key = cacheKeyFor(item);
  if (!key) return "";
  if (logoCache.has(key)) return logoCache.get(key) || "";
  if (inFlight.has(key)) return inFlight.get(key);

  const task = (async () => {
    try {
      // 1. Prefer logo already stored in Supabase `watch_html`
      const slug = String(item?.slug || "").trim();
      const canQuerySlug = slug && !slug.startsWith("mx-") && !slug.startsWith("hls-");
      if (canQuerySlug) {
        const { data } = await supabase
          .from("watch_html")
          .select("title_logo")
          .eq("slug", slug)
          .limit(1);
        const sbLogo = sanitizeHttpsLogo(data?.[0]?.title_logo);
        if (sbLogo) {
          setBoundedCache(key, sbLogo);
          return sbLogo;
        }
      }
      if (item?.tmdb_id) {
        const { data } = await supabase
          .from("watch_html")
          .select("title_logo")
          .eq("tmdb_id", String(item.tmdb_id))
          .limit(1);
        const sbLogo = sanitizeHttpsLogo(data?.[0]?.title_logo);
        if (sbLogo) {
          setBoundedCache(key, sbLogo);
          return sbLogo;
        }
      }

      // 2. Fallback to TMDB details (en / null language, w500, aspect friendly)
      const params = new URLSearchParams();
      const ctype = item?.type === "tv" || item?.content_type === "tv" ? "tv" : "movie";
      if (item?.tmdb_id) {
        params.set("tmdbId", String(item.tmdb_id));
        params.set("contentType", ctype);
      } else if (item?.imdb_id) {
        params.set("imdbId", String(item.imdb_id));
      } else if (item?.title) {
        params.set("title", String(item.title));
        params.set("contentType", ctype);
      } else {
        setBoundedCache(key, "");
        return "";
      }

      const ac = typeof AbortController !== "undefined" ? new AbortController() : null;
      const timer = ac ? setTimeout(() => ac.abort(), 6000) : null;
      try {
        const res = await fetch(`${backendUrl}/api/tmdb-details?${params.toString()}`, {
          signal: ac?.signal,
        });
        if (!res.ok) {
          setBoundedCache(key, "");
          return "";
        }
        const json = await res.json();
        const tmdbLogo = pickAspectFriendlyTmdbLogo(json?.data);
        setBoundedCache(key, tmdbLogo);
        return tmdbLogo;
      } finally {
        if (timer) clearTimeout(timer);
      }
    } catch {
      setBoundedCache(key, "");
      return "";
    } finally {
      inFlight.delete(key);
    }
  })();

  inFlight.set(key, task);
  return task;
}

/** Non-blocking hook that returns the logo URL for a Continue Watching item. */
export function useContinueLogo(item, movies = []) {
  const key = cacheKeyFor(item);
  const direct =
    sanitizeHttpsLogo(item?.logo) ||
    getMatchedMovieLogo(item, movies) ||
    (key && logoCache.has(key) ? logoCache.get(key) || "" : "");

  const [lazy, setLazy] = useState({ key: "", url: "" });

  useEffect(() => {
    if (direct || !key || logoCache.has(key)) return undefined;
    let alive = true;
    resolveContinueLogo(item, movies).then((url) => {
      if (alive && url) setLazy({ key, url });
    });
    return () => {
      alive = false;
    };
  }, [key, direct, item, movies]);

  return direct || (lazy.key === key ? lazy.url : "");
}
