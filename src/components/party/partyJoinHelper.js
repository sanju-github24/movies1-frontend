import { supabase } from "../../utils/supabaseClient";
import {
  generateSlug,
  parsePartyCodeInput,
  buildLivePartySlug,
  parseLivePartyMeta,
  buildLivePartyUrl,
} from "./partyLinkHelpers";

export {
  generateSlug,
  parsePartyCodeInput,
  buildLivePartySlug,
  parseLivePartyMeta,
  buildLivePartyUrl,
};

/**
 * Look up a party room's metadata: live sports/TV route directly to LiveViewer on /sports,
 * while VOD movies/series resolve against Supabase watch_html for WatchPage.
 */
export async function resolvePartyDestination(partyTitle, code) {
  const pt = partyTitle || {};
  const liveMeta = parseLivePartyMeta(pt);
  if (liveMeta) {
    const cleanCode = String(code || "").trim().toUpperCase();
    return {
      isLive: true,
      liveKind: liveMeta.liveKind,
      liveSlug: liveMeta.liveSlug,
      liveUrl: buildLivePartyUrl({
        code: cleanCode,
        liveSlug: liveMeta.liveSlug,
        liveKind: liveMeta.liveKind,
      }),
      titleRow: null,
      targetSlug: "",
      isTv: false,
      moviePayload: undefined,
      autoPlayEpisode: undefined,
      watchState: {
        isLive: true,
        liveKind: liveMeta.liveKind,
        liveSlug: liveMeta.liveSlug,
        fromParty: true,
        partyCode: cleanCode || undefined,
      },
    };
  }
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
