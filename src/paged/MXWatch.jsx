// MX Player watch page — in-SPA detail + player for MX movies and series.
// Reached from search (source:"mxplayer"). Uses the site's native VideoPlayer
// (hls.js) so playback, audio-track selection, episodes and the Back button all
// stay inside the React app — no dead-end player.html tab.
import React, { useEffect, useState, useMemo, useContext, useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { Loader2, Film } from "lucide-react";
import { AppContext } from "../context/AppContext";
import { useContinueWatching } from "../hooks/useContinueWatching";
import { usePlayerAudioSync } from "../hooks/usePlayerAudioSync";
import { readOne } from "../utils/continueWatching";
import VideoPlayer from "./VideoPlayer";
import axios from "axios";

export default function MXWatch() {
  const location = useLocation();
  const navigate = useNavigate();
  const { backendUrl } = useContext(AppContext);
  const seed = location.state || {};
  const qs = new URLSearchParams(location.search);
  const webUrl = seed.webUrl || qs.get("url") || "";
  const paramId = seed.mxId || qs.get("id") || "";
  const mxType = seed.mxType || qs.get("type") || "movie";

  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [activeEp, setActiveEp] = useState(0);

  useEffect(() => {
    let alive = true;
    if (!webUrl && !paramId) { setError("Nothing to play."); setLoading(false); return; }
    (async () => {
      setLoading(true); setError(null);
      try {
        const params = webUrl ? { url: webUrl } : { id: paramId, type: mxType };
        const r = await axios.get(`${backendUrl}/api/mx/episodes`, { params, timeout: 90000 });
        if (!alive) return;
        if (r.data?.success) setDetail(r.data);
        else setError(r.data?.error || "Couldn't load this title.");
      } catch (e) {
        /* 503 + unavailable is MX declining to serve this title to our server's
           region — a fact about the title, not a fault the viewer can retry
           away. Saying "try again" to that just wastes their time. */
        const d = e?.response?.data;
        if (alive) {
          setError(d?.unavailable
            ? `This title isn't available to stream here${d.reason ? ` — ${d.reason}` : ""}.`
            : "Couldn't load this title. Please try again.");
        }
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [webUrl, paramId, mxType, backendUrl]);

  const isShow = detail?.type === "show";
  const rawEpisodes = detail?.episodes || [];

  // Map MX episodes (all seasons) to the shape VideoPlayer expects.
  const episodes = useMemo(() => rawEpisodes.map((e) => ({
    ...e,
    poster: e.poster,
    cover_poster: e.poster,
    season: e.season || 1,
    season_number: e.season || 1,
    episode: e.number,
    episodeNumberInSeason: e.number,
    title: e.title,
    description: e.description,
  })), [rawEpisodes]);

  const src = isShow ? episodes[activeEp]?.playUrl : detail?.playUrl;

  // Continue-watching: persist resume progress in the shared Continue Watching store.
  const { save } = useContinueWatching();
  const mxId = useMemo(() => {
    if (paramId) return paramId;
    const m = /-([0-9a-f]{24,})(?:$|[/?])/i.exec(webUrl);
    return m ? m[1] : (webUrl || "mx");
  }, [webUrl, paramId]);
  const mxSlug = `mx-${mxId}`;

  useEffect(() => {
    if (!isShow || !episodes.length) return;
    const wantSeason = seed.season ?? readOne(mxSlug)?.season;
    const wantEp = seed.episode ?? readOne(mxSlug)?.episode;
    if (!wantEp) return;
    const idx = episodes.findIndex(
      (e) => String(e.season || 1) === String(wantSeason || 1) && String(e.number) === String(wantEp)
    );
    if (idx >= 0) setActiveEp(idx);
  }, [isShow, episodes, mxSlug, seed.season, seed.episode]);

  const startTime = useMemo(() => {
    const saved = readOne(mxSlug);
    if (typeof seed.resumeTime === "number") return seed.resumeTime;
    if (!saved || saved.nextUp) return 0;
    if (isShow) {
      const ep = episodes[activeEp];
      if (!ep) return 0;
      const same = String(saved.season || 1) === String(ep.season || 1) && String(saved.episode) === String(ep.number);
      return same ? saved.time : 0;
    }
    return saved.time || 0;
  }, [mxSlug, seed.resumeTime, isShow, episodes, activeEp]);

  const savedItem = useMemo(() => readOne(mxSlug), [mxSlug]);
  const [sessionAudioLang, setSessionAudioLang] = useState("");
  const resumeAudioLang = sessionAudioLang || (savedItem?.multiLang ? savedItem?.audioLang : "") || seed.resumeAudioLang || "";

  const { handleAudioInfo, handleProgressWithAudio } = usePlayerAudioSync({
    initialAudioLang: resumeAudioLang,
    initialMultiLang: Boolean(savedItem?.multiLang),
    canSave: (time, dur) => Boolean(detail && dur > 0 && time >= 5),
    buildItem: (time, dur) => {
      if (!detail) return null;
      const curEp = isShow ? episodes[activeEp] : null;
      const nextEp = isShow && episodes[activeEp + 1] ? episodes[activeEp + 1] : null;
      return {
        id: mxSlug,
        slug: mxSlug,
        type: isShow ? "tv" : "movie",
        title: detail.title,
        poster: detail.poster || seed.image || "",
        backdrop: detail.backdrop || detail.poster || seed.image || "",
        still: curEp?.poster || "",
        logo: detail.logo || "",
        season: curEp?.season || (isShow ? 1 : null),
        episode: curEp?.number || null,
        episodeTitle: curEp?.title || null,
        next: nextEp ? {
          season: nextEp.season || 1,
          episode: nextEp.number,
          epTitle: nextEp.title || null,
          still: nextEp.poster || "",
        } : null,
        source: "mxplayer",
        mxWebUrl: webUrl,
        mxId,
        mxType,
        time,
        duration: dur,
      };
    },
    save,
  });

  const handlePlayerAudioInfo = useCallback((info) => {
    if (info?.multiLang && info?.audioLang) setSessionAudioLang(info.audioLang);
    handleAudioInfo(info);
  }, [handleAudioInfo]);

  if (loading) {
    return (
      <div className="min-h-screen bg-black text-white flex flex-col items-center justify-center gap-4">
        <Loader2 className="animate-spin text-blue-500" size={40} />
        <p className="text-sm text-white/60">Loading from MX Player…</p>
      </div>
    );
  }
  if (error || !detail || !src) {
    return (
      <div className="min-h-screen bg-black text-white flex flex-col items-center justify-center gap-5 px-6 text-center">
        <Film className="text-white/30" size={44} />
        <p className="text-white/70 max-w-md">{error || "This title is unavailable."}</p>
        <button onClick={() => navigate(-1)} className="px-5 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-sm font-semibold">Back to search</button>
      </div>
    );
  }

  return (
    <>
      <Helmet><title>{detail.title} | MX Player</title></Helmet>
      <VideoPlayer
        src={src}
        title={detail.title}
        onBackClick={() => navigate(-1)}
        episodes={isShow ? episodes : []}
        onEpisodeClick={(_ep, i) => setActiveEp(i)}
        currentEpisodeIndex={activeEp}
        genres={detail.genres || []}
        logoUrl={detail.logo || ""}
        year={detail.year || ""}
        poster={detail.poster || seed.image || ""}
        backdrop={detail.backdrop || detail.poster || seed.image || ""}
        startTime={startTime}
        resumeAudioLang={resumeAudioLang}
        onAudioInfo={handlePlayerAudioInfo}
        onProgress={handleProgressWithAudio}
      />
    </>
  );
}
