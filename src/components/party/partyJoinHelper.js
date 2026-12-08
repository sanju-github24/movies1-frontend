import { supabase } from "../../utils/supabaseClient";

export function generateSlug(title) {
  return String(title || "")
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Extract a normalized party code from a raw code ("abc2345") or pasted /party/:code link.
 */
export function parsePartyCodeInput(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  const urlMatch = s.match(/\/party\/([A-Za-z0-9_-]+)/i);
  if (urlMatch?.[1]) return urlMatch[1].toUpperCase();
  return s.replace(/[^A-Za-z0-9_-]/g, "").toUpperCase();
}

/**
 * Look up a party room's movie/series metadata in Supabase and build navigation state
 * so WatchPage opens that title and auto-launches the video player inside the party.
 */
export async function resolvePartyDestination(partyTitle, code) {
  const pt = partyTitle || {};
  let row = null;

  try {
    if (pt.slug) {
      const { data } = await supabase.from("watch_html").select("*").eq("slug", pt.slug).maybeSingle();
      row = data;
    }
    if (!row && pt.id && /^\d+$/.test(String(pt.id))) {
      const { data } = await supabase
        .from("watch_html")
        .select("*")
        .eq("tmdb_id", String(pt.id))
        .limit(1)
        .maybeSingle();
      row = data;
    }
    if (!row && (pt.name || pt.title)) {
      const { data } = await supabase
        .from("watch_html")
        .select("*")
        .ilike("title", pt.name || pt.title)
        .limit(1)
        .maybeSingle();
      row = data;
    }
  } catch {
    /* fall back to party title metadata when Supabase lookup fails */
  }

  const targetSlug = row?.slug || pt?.slug || generateSlug(pt?.name || pt?.title) || "";
  const isTv = pt?.type === "tv" || pt?.type === "series" || (pt?.season != null && pt?.episode != null);

  const moviePayload =
    row ||
    (pt?.name || pt?.title || pt?.id || targetSlug
      ? {
          slug: targetSlug,
          title: pt.name || pt.title || "Watch Party",
          tmdb_id: /^\d+$/.test(String(pt.id)) ? pt.id : undefined,
          poster: pt.poster || "",
          content_type: isTv ? "tv" : "movie",
        }
      : undefined);

  const autoPlayEpisode =
    isTv && pt?.episode != null
      ? { season: pt.season || 1, episode: pt.episode }
      : undefined;

  return {
    titleRow: row,
    targetSlug,
    isTv,
    moviePayload,
    autoPlayEpisode,
    watchState: {
      movie: moviePayload,
      autoPlay: true,
      autoPlayEpisode,
      fromParty: true,
      partyCode: code || undefined,
      isParty: true,
    },
  };
}
