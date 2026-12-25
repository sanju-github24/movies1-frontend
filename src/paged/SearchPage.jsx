import React, { useState, useEffect, useRef, useContext, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../utils/supabaseClient";
import { MagnifyingGlassIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { Helmet } from "react-helmet-async";
import { Loader2, Play, X, TrendingUp, Globe, ListVideo, Volume2, VolumeX, ChevronLeft } from "lucide-react";
import { vpsBackendUrl } from "../utils/api";
import { LANDSCAPE_GRID, POSTER_SHELL } from "../utils/posterGrid";
import { AppContext } from "../context/AppContext";
import axios from "axios";
import Mp4Trailer from "../components/Mp4Trailer";
import { useMp4Trailer } from "../utils/useMp4Trailer";

// MX Player content worker (Cloudflare). Search metadata works from any IP; the
// real stream is resolved in-app on the MX watch page (/mx-watch).
const MX_WORKER = "https://silent-scene-b9bb.sanjusanjay0444.workers.dev";

/* ====== Helpers ====== */
const formatLanguageCount = (langs) => {
  const langArray = Array.isArray(langs) ? langs : [langs];
  if (langArray.length <= 1) return langArray[0] || "Unknown";
  return `${langArray.length} Languages`;
};

/* ── Advanced search: filters + ID detection ── */
const SEARCH_LANGS = [
  { code: "", label: "All Languages" },
  { code: "ta", label: "Tamil" },
  { code: "te", label: "Telugu" },
  { code: "ml", label: "Malayalam" },
  { code: "kn", label: "Kannada" },
  { code: "hi", label: "Hindi" },
  { code: "en", label: "English" },
];
const SEARCH_TYPES = [
  { value: "all", label: "All" },
  { value: "movie", label: "Movies" },
  { value: "tv", label: "Series" },
];
const LANG_DISPLAY_MAP = { ta: "Tamil", te: "Telugu", ml: "Malayalam", kn: "Kannada", hi: "Hindi", en: "English" };
const IMDB_ID_RE = /^tt\d{5,}$/i;
const TMDB_ID_RE = /^\d{2,}$/;

/* Map a /api/tmdb-search list item to the card/movie shape used on this page */
const tmdbItemToMovie = (t) => {
  const trailerKey = t.trailer_key || null;
  return {
    id: `tmdb-${t.tmdb_id}`,
    title: t.title,
    slug: t.slug || String(t.tmdb_id),
    poster: t.poster_url,
    cover_poster: t.cover_poster_url || t.poster_url,
    description: t.description,
    imdb_rating: t.imdb_rating,
    year: t.year,
    genres: t.genres || [],
    language: [t.language_display || t.original_language],
    title_logo: t.title_logo || null,
    tmdb_id: t.tmdb_id,
    imdb_id: null,
    content_type: t.content_type,
    episodes: [],
    trailer_codes: trailerKey,
    trailer_key: trailerKey,
    isTmdbOnly: true,
  };
};

/* Map a /api/tmdb-details response to the card/movie shape used on this page */
const tmdbDetailsToMovie = (d) => {
  const trailerKey = d.trailer_key_original_language || d.trailer_key || null;
  return {
    id: `tmdb-${d.tmdb_id}`,
    title: d.title,
    slug: d.slug,
    poster: d.poster_url,
    cover_poster: d.cover_poster_url,
    description: d.description,
    imdb_rating: d.imdb_rating,
    year: d.year,
    genres: d.genres || [],
    language: [LANG_DISPLAY_MAP[d.original_language] || d.original_language],
    title_logo: d.title_logo_english || d.title_logo || null,
    imdb_id: d.imdb_id,
    tmdb_id: d.tmdb_id,
    content_type: d.content_type,
    episodes: d.episodes || [],
    trailer_codes: trailerKey,
    trailer_key: trailerKey,
    isTmdbOnly: true,
  };
};

const saveRecentlyWatched = (movie) => {
  if (!movie || !movie.slug) return;
  try {
    const existing = JSON.parse(localStorage.getItem("recently_watched") || "[]");
    const filtered = existing.filter((m) => m.slug !== movie.slug);
    localStorage.setItem("recently_watched", JSON.stringify([movie, ...filtered].slice(0, 10)));
  } catch (e) { console.error(e); }
};

/* ====== Title Logo component ====== */
const TitleDisplay = ({ movie, className = "", textClassName = "" }) => {
  const [logoError, setLogoError] = useState(false);
  const logo = movie.title_logo;

  if (logo && !logoError) {
    return (
      <img
        src={logo}
        alt={movie.title}
        onError={() => setLogoError(true)}
        className={className}
      />
    );
  }
  return <span className={textClassName}>{movie.title}</span>;
};

/* ====== Desktop Modal Detail Panel ====== */
const DetailPanel = ({ movie, onClose, onNavigate, isMuted, setIsMuted }) => {
  const [introDone, setIntroDone] = useState(false);
  const [mp4Live, setMp4Live] = useState(false);   // the MP4 is actually playing
  // A TMDB search result resolves its IMDb trailer from the tmdb_id it carries,
  // exactly like one of our own rows does.
  const { trailerMp4, trailerPending } = useMp4Trailer(movie);

  useEffect(() => { setMp4Live(false); }, [trailerMp4]);

  useEffect(() => {
    setIntroDone(false);
    if (!movie) return;
    const t = setTimeout(() => setIntroDone(true), 1800);
    return () => clearTimeout(t);
  }, [movie?.slug]);

  useEffect(() => {
    const handleKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onClose]);

  useEffect(() => {
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = ""; };
  }, []);

  if (!movie) return null;
  const trailerKey = movie.trailer_codes || movie.trailer_key;
  // The MP4 plays with no player chrome at all, so YouTube is only the fallback
  // — held back until the lookup comes back empty rather than starting first.
  const showTrailer = introDone && (!!trailerMp4 || (!trailerPending && !!trailerKey));

  return (
    <div
      className="fixed inset-0 z-[300] flex items-center justify-center p-6"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/75 backdrop-blur-sm" onClick={onClose} />

      {/* Modal */}
      <div className="relative w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-3xl bg-[#0d0e14] border border-white/8 shadow-[0_0_100px_rgba(0,0,0,0.9)] animate-in fade-in zoom-in-95 duration-300 scrollbar-hide">

        {/* Hero */}
        <div className="relative w-full aspect-video bg-black overflow-hidden">
          <img
            src={movie.cover_poster || movie.poster || "/default-cover.jpg"}
            className={`w-full h-full object-cover transition-opacity duration-1000 ${showTrailer && (trailerMp4 ? mp4Live : true) ? "opacity-0" : "opacity-100"}`}
            alt=""
          />
          {showTrailer && (
            <div className={`absolute inset-0 overflow-hidden ${trailerMp4 && !mp4Live ? "" : "bg-black"}`}>
              <div className="relative w-full h-full scale-[1.25] pointer-events-none">
                {trailerMp4 ? (
                  <Mp4Trailer src={trailerMp4} muted={isMuted} loop onStart={() => setMp4Live(true)} />
                ) : (
                  <iframe
                    src={`https://www.youtube.com/embed/${trailerKey}?autoplay=1&mute=${isMuted ? 1 : 0}&controls=0&showinfo=0&rel=0&modestbranding=1&iv_load_policy=3&disablekb=1`}
                    className="w-full h-full"
                    frameBorder="0"
                    allow="autoplay"
                  />
                )}
              </div>
              <div className="absolute top-4 left-4 z-30 px-2.5 py-1 bg-white/10 backdrop-blur-md border border-white/10 rounded-md">
                <span className="text-[8px] font-black text-white/90 uppercase tracking-[0.3em]">Trailer</span>
              </div>
              <button
                onClick={(e) => { e.stopPropagation(); setIsMuted(!isMuted); }}
                className="absolute bottom-5 right-5 z-30 p-2.5 bg-black/60 hover:bg-white text-white hover:text-black rounded-full backdrop-blur-md border border-white/10 transition-all shadow-2xl"
              >
                {isMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
              </button>
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0d0e14] via-[#0d0e14]/10 to-transparent pointer-events-none" />

          <button
            onClick={onClose}
            className="absolute top-4 right-4 z-40 p-2.5 bg-black/70 rounded-full text-white hover:bg-white/20 backdrop-blur-md transition-all border border-white/10 shadow-xl"
          >
            <X size={18} />
          </button>

          {movie.isTmdbOnly && (
            <div className="absolute top-4 left-4 z-30 flex items-center gap-1.5 bg-blue-600/80 backdrop-blur-md px-2.5 py-1 rounded-lg text-[8px] font-black uppercase border border-blue-400/30">
              <Globe size={9} /> Global Result
            </div>
          )}

          <div className="absolute bottom-5 left-6 z-20 pointer-events-none">
            <TitleDisplay
              movie={movie}
              className="h-12 sm:h-16 w-auto max-w-[300px] object-contain object-left drop-shadow-2xl"
              textClassName="text-2xl sm:text-3xl font-black uppercase italic tracking-tighter text-white drop-shadow-2xl leading-none"
            />
          </div>
        </div>

        {/* Info */}
        <div className="flex flex-col sm:flex-row gap-6 p-6 sm:p-8">
          <div className="hidden sm:block flex-none w-28 -mt-20 relative z-10 self-start">
            <div className="aspect-[2/3] rounded-xl overflow-hidden border-2 border-white/10 shadow-2xl bg-gray-900">
              <img src={movie.poster || "/default-poster.jpg"} className="w-full h-full object-cover" alt="" />
            </div>
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2.5 mb-4">
              {movie.imdb_rating && (
                <div className="flex items-center gap-1.5">
                  <div className="bg-[#f5c518] text-black px-1.5 py-0.5 rounded-[4px] font-black text-[10px] shadow-md">IMDb</div>
                  <span className="text-sm font-black text-white">{movie.imdb_rating}</span>
                </div>
              )}
              {movie.year && (
                <span className="text-xs font-black text-gray-300 bg-white/5 px-2.5 py-1 rounded-lg border border-white/10">{movie.year}</span>
              )}
              <span className="text-xs font-black text-blue-400 uppercase tracking-widest">{formatLanguageCount(movie.language)}</span>
              {movie.content_type === "tv" && (
                <div className="flex items-center gap-1 text-yellow-500 text-[10px] font-black uppercase bg-yellow-500/10 border border-yellow-500/20 px-2.5 py-1 rounded-lg">
                  <ListVideo size={10} /> {movie.episodes?.length || 0} Episodes
                </div>
              )}
            </div>

            {movie.genres?.length > 0 && (
              <div className="flex flex-wrap gap-2 mb-4">
                {movie.genres.slice(0, 5).map((g) => (
                  <span key={g} className="px-3 py-1 bg-gray-900 border border-white/5 rounded-full text-[9px] font-black uppercase text-gray-400 tracking-wider">{g}</span>
                ))}
              </div>
            )}

            <p className="text-gray-400 text-sm leading-relaxed italic mb-6 max-w-2xl">{movie.description}</p>

            <button
              onClick={() => onNavigate(movie)}
              className="px-10 py-3.5 bg-white text-black hover:bg-blue-600 hover:text-white rounded-xl font-black text-sm flex items-center gap-2.5 transition-all shadow-lg uppercase tracking-widest w-full sm:w-auto justify-center sm:justify-start"
            >
              <Play className="w-4 h-4 fill-current" /> WATCH NOW
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ====== Mobile Sheet ====== */
const SearchMobileSheet = ({ movie, onClose, onNavigate, isMuted, setIsMuted }) => {
  // Same order as everywhere else: the chrome-free IMDb MP4 first, TMDB's
  // YouTube embed only once that lookup has come back with nothing.
  const { trailerMp4, trailerPending } = useMp4Trailer(movie);
  if (!movie) return null;
  const trailerKey = movie.trailer_codes || movie.trailer_key;
  const showTrailer = !!trailerMp4 || (!trailerPending && !!trailerKey);

  return (
    <div
      className="fixed inset-0 z-[200] bg-gray-950/98 backdrop-blur-xl flex flex-col animate-in fade-in slide-in-from-bottom duration-500"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <button
        onClick={onClose}
        className="absolute top-5 left-5 z-[210] flex items-center gap-2 px-4 py-2.5 bg-black/60 rounded-full text-white backdrop-blur-md active:scale-90 transition-transform border border-white/10"
      >
        <ChevronLeft size={18} />
        <span className="text-[11px] font-black uppercase tracking-widest">Back</span>
      </button>

      <div className="flex-1 overflow-y-auto pb-28 scrollbar-hide overscroll-contain">
        <div className="relative aspect-video w-full bg-black overflow-hidden flex items-center justify-center">
          {showTrailer ? (
            <>
              <div className="relative w-full h-full scale-[1.3] pointer-events-none">
                {trailerMp4 ? (
                  <>
                    <img src={movie.cover_poster || movie.poster} className="absolute inset-0 w-full h-full object-cover" alt="" />
                    <Mp4Trailer src={trailerMp4} muted={isMuted} loop />
                  </>
                ) : (
                  <iframe
                    src={`https://www.youtube.com/embed/${trailerKey}?autoplay=1&mute=${isMuted ? 1 : 0}&controls=0&showinfo=0&rel=0&modestbranding=1&iv_load_policy=3&disablekb=1`}
                    title="Trailer"
                    className="w-full h-full"
                    frameBorder="0"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  />
                )}
              </div>
              <div className="absolute top-4 left-1/2 -translate-x-1/2 z-30 px-3 py-1 bg-white/10 backdrop-blur-md border border-white/10 rounded-full shadow-lg pointer-events-none">
                <span className="text-[8px] font-bold text-white/90 uppercase tracking-[0.25em]">Trailer</span>
              </div>
              <button
                onClick={(e) => { e.stopPropagation(); setIsMuted(!isMuted); }}
                className="absolute bottom-4 right-5 z-[220] p-3 bg-black/70 hover:bg-white text-white hover:text-black rounded-full backdrop-blur-md transition-all border border-white/10 shadow-2xl active:scale-90"
              >
                {isMuted ? <VolumeX size={18} /> : <Volume2 size={18} />}
              </button>
            </>
          ) : (
            <img src={movie.cover_poster || movie.poster} className="w-full h-full object-cover" alt="" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-gray-950 via-gray-950/20 to-transparent pointer-events-none" />
          {movie.isTmdbOnly && (
            <div className="absolute top-14 right-4 z-30 flex items-center gap-1 bg-blue-600/80 backdrop-blur-md px-2 py-1 rounded-lg text-[8px] font-black uppercase border border-blue-400/30">
              <Globe size={8} /> Global
            </div>
          )}
        </div>

        <div className="px-5 pt-4 flex flex-col space-y-4">
          <div className="flex items-start gap-4">
            <div className="flex-none w-20 -mt-10 relative z-10">
              <div className="aspect-[2/3] rounded-xl overflow-hidden border-2 border-white/10 shadow-2xl bg-gray-900">
                <img src={movie.poster || "/default-poster.jpg"} className="w-full h-full object-cover" alt="" />
              </div>
            </div>
            <div className="flex-1 min-w-0 pt-1">
              <div className="mb-2">
                <TitleDisplay
                  movie={movie}
                  className="h-10 w-auto max-w-full object-contain object-left drop-shadow-2xl"
                  textClassName="text-xl font-black text-white uppercase italic tracking-tighter drop-shadow-2xl leading-tight"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[10px] font-black text-gray-400">
                {movie.imdb_rating && (
                  <div className="flex items-center gap-1">
                    <div className="bg-[#f5c518] text-black px-1 py-0.5 rounded-[3px] font-black text-[8px]">IMDb</div>
                    <span className="text-white">{movie.imdb_rating}</span>
                  </div>
                )}
                {movie.year && <span className="bg-white/5 px-1.5 py-0.5 rounded border border-white/10">{movie.year}</span>}
                <span className="text-blue-400 uppercase">{formatLanguageCount(movie.language)}</span>
              </div>
            </div>
          </div>

          {movie.genres?.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {movie.genres.slice(0, 5).map((g) => (
                <span key={g} className="px-3 py-1 bg-gray-900 border border-white/5 rounded-full text-[9px] font-black uppercase text-gray-400 tracking-wider">{g}</span>
              ))}
            </div>
          )}

          {movie.content_type === "tv" && (
            <div className="bg-blue-600/10 border border-blue-500/20 px-4 py-2 rounded-xl flex items-center gap-2 self-start">
              <ListVideo size={12} className="text-blue-400" />
              <span className="text-[10px] font-black uppercase text-blue-400 tracking-widest">{movie.episodes?.length || 0} Episodes</span>
            </div>
          )}

          <p className="text-gray-400 text-sm leading-relaxed italic">{movie.description}</p>

          <button
            onClick={() => onNavigate(movie)}
            className="w-full bg-white text-black py-4 rounded-2xl font-black text-sm flex items-center justify-center gap-3 active:scale-95 transition-all shadow-lg uppercase tracking-widest mt-2"
          >
            <Play className="w-5 h-5 fill-current" /> WATCH NOW
          </button>
          <div className="h-4" />
        </div>
      </div>
    </div>
  );
};

/* ====== Card Title Strip ====== */
const CardTitleStrip = ({ movie }) => {
  const [logoError, setLogoError] = useState(false);
  const logo = movie.title_logo;

  return (
    <div className="relative flex items-center justify-between px-3 py-2.5 min-h-[44px] bg-[#16181f]">
      <div className="flex-1 min-w-0 pr-2">
        {logo && !logoError ? (
          <img
            src={logo}
            alt={movie.title}
            onError={() => setLogoError(true)}
            className="h-6 max-w-full object-contain object-left drop-shadow-lg"
          />
        ) : (
          <p className="text-[11px] font-black uppercase italic tracking-tight text-white truncate leading-tight">
            {movie.title}
          </p>
        )}
      </div>
      {movie.genres?.[0] && (
        <span className="flex-none text-[7px] font-black text-blue-400/80 uppercase tracking-widest truncate max-w-[52px] text-right">
          {movie.genres[0]}
        </span>
      )}
    </div>
  );
};

/* ====== Main SearchPage ====== */
const SearchPage = () => {
  const { backendUrl: ctxBackendUrl } = useContext(AppContext);
  const backendUrl = /^https?:\/\/[^/]*onrender\.com/i.test(String(ctxBackendUrl || ""))
    ? vpsBackendUrl
    : (ctxBackendUrl || vpsBackendUrl);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchType, setSearchType] = useState("all");   // all | movie | tv
  const [searchLang, setSearchLang] = useState("");      // "" = all languages
  const [recentMovies, setRecentMovies] = useState([]);
  const [searchResults, setSearchResults] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isSearching, setIsSearching] = useState(false);
  const [selectedMovie, setSelectedMovie] = useState(null);
  const [isMuted, setIsMuted] = useState(true);
  const [isMobile, setIsMobile] = useState(window.innerWidth < 640);
  // Cache: slug/imdb_id/title -> { title_logo, trailer_codes, language }
  const tmdbCache = useRef({});
  const navigate = useNavigate();

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 640);
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  /* ── Fetch TMDB enrichment (logo + trailer + language) for a single DB movie ── */
  const enrichWithTmdb = useCallback(async (movie) => {
    const cacheKey = movie.slug || movie.imdb_id || movie.title;

    // Already fully enriched
    if (movie.title_logo && movie.trailer_codes && movie.language) return movie;

    // Return from cache if available
    if (tmdbCache.current[cacheKey] !== undefined) {
      const cached = tmdbCache.current[cacheKey];
      return {
        ...movie,
        title_logo: movie.title_logo || cached.title_logo || null,
        trailer_codes: movie.trailer_codes || cached.trailer_codes || null,
        trailer_key: movie.trailer_key || cached.trailer_codes || null,
        language: movie.language || cached.language || null,
      };
    }

    try {
      const params = movie.imdb_id
        ? { imdbId: movie.imdb_id }
        : { title: movie.title };
      const res = await axios.get(`${backendUrl}/api/tmdb-details`, { params });
      if (res.data?.success) {
        const d = res.data.data;
        const enriched = {
          title_logo: d.title_logo_english || d.title_logo || null,
          trailer_codes: d.trailer_key_original_language || d.trailer_key || null,
          language: d.original_language ? [d.original_language] : null,
        };
        tmdbCache.current[cacheKey] = enriched;
        return {
          ...movie,
          title_logo: movie.title_logo || enriched.title_logo,
          trailer_codes: movie.trailer_codes || enriched.trailer_codes,
          trailer_key: movie.trailer_key || enriched.trailer_codes,
          language: movie.language || enriched.language,
        };
      }
    } catch (_) {}

    tmdbCache.current[cacheKey] = { title_logo: null, trailer_codes: null, language: null };
    return movie;
  }, [backendUrl]);

  /* ── Enrich a list in background, updating state as each resolves ── */
  const enrichListInBackground = useCallback((list, setter) => {
    list.forEach(async (movie) => {
      // Skip TMDB-only results (already fully enriched) and skip if nothing needed
      if (movie.isTmdbOnly) return;
      if (movie.title_logo && movie.trailer_codes && movie.language) return;

      const enriched = await enrichWithTmdb(movie);
      const changed =
        enriched.title_logo !== movie.title_logo ||
        enriched.trailer_codes !== movie.trailer_codes ||
        enriched.language !== movie.language;

      if (!changed) return;

      setter(prev => {
        const next = [...prev];
        const idx = next.findIndex(
          m => (m.slug && m.slug === enriched.slug) || (m.id && m.id === enriched.id)
        );
        if (idx !== -1) next[idx] = { ...next[idx], ...enriched };
        return next;
      });

      // Also patch selectedMovie live if it's the same
      setSelectedMovie(prev => {
        if (!prev) return prev;
        if ((prev.slug && prev.slug === enriched.slug) || (prev.id && prev.id === enriched.id)) {
          return { ...prev, ...enriched };
        }
        return prev;
      });
    });
  }, [enrichWithTmdb]);

  /* ── Initial load: recent movies ── */
  useEffect(() => {
    const fetchInitialData = async () => {
      setLoading(true);
      try {
        const { data, error } = await supabase
          .from("watch_html")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(12);
        if (error) throw error;
        const list = data || [];
        setRecentMovies(list);
        enrichListInBackground(list, setRecentMovies);
      } catch (err) {
        console.error("Initial fetch error:", err);
      } finally {
        setLoading(false);
      }
    };
    fetchInitialData();
  }, [enrichListInBackground]);

  /* ── Debounced search (re-runs when the type/language filters change) ── */
  useEffect(() => {
    const q = searchQuery.trim();
    const t = setTimeout(() => {
      if (q.length > 2 || IMDB_ID_RE.test(q) || TMDB_ID_RE.test(q)) performUnifiedSearch(q);
      else setSearchResults([]);
    }, 500);
    return () => clearTimeout(t);
  }, [searchQuery, searchType, searchLang]);

  const performUnifiedSearch = async (query) => {
    setIsSearching(true);
    try {
      // ── Exact lookup by IMDb ID (tt1234567) ──
      if (IMDB_ID_RE.test(query)) {
        const res = await axios.get(`${backendUrl}/api/tmdb-details`, { params: { imdbId: query } }).catch(() => null);
        setSearchResults(res?.data?.success ? [tmdbDetailsToMovie(res.data.data)] : []);
        return;
      }
      /* A number is a title first — "418", "96", "1917", "2018" are films —
         and a TMDB id only after: searched as text, with the title of that
         id added at the end. Taken as an id alone, "418" found some other
         film and never the Telugu one. */
      const idLookup = TMDB_ID_RE.test(query)
        ? axios.get(`${backendUrl}/api/tmdb-details`, { params: { tmdbId: query, contentType: searchType === "all" ? undefined : searchType } })
            .then((r) => (r.data?.success ? r.data.data : null), () => null)
        : null;

      // ── Text search: local library + TMDB multi-result search ──
      const dbPromise = supabase
        .from("watch_html")
        .select("*")
        .ilike("title", `%${query}%`)
        .limit(12);

      const tmdbPromise = axios
        .get(`${backendUrl}/api/tmdb-search`, {
          params: {
            query,
            type: searchType === "all" ? "multi" : searchType,
            lang: searchLang || undefined,
          },
        })
        .catch(() => null);

      const [dbResponse, tmdbResponse] = await Promise.all([dbPromise, tmdbPromise]);

      // Local results, narrowed by the chosen type/language where known
      let finalResults = (dbResponse.data || []).filter((m) => {
        if (searchType !== "all" && m.content_type && m.content_type !== searchType) return false;
        if (searchLang) {
          const langs = (Array.isArray(m.language) ? m.language : [m.language]).filter(Boolean);
          const target = LANG_DISPLAY_MAP[searchLang];
          if (langs.length > 0 && !langs.includes(target) && !langs.includes(searchLang)) return false;
        }
        return true;
      });

      // Append TMDB results that aren't already in the local library
      const localTitles = new Set(finalResults.map((m) => m.title?.toLowerCase().trim()).filter(Boolean));
      (tmdbResponse?.data?.results || []).forEach((t) => {
        const key = (t.title || "").toLowerCase().trim();
        if (!key || localTitles.has(key)) return;
        localTitles.add(key);
        finalResults.push(tmdbItemToMovie(t));
      });
      const byId = idLookup && await idLookup;
      if (byId) {
        const key = (byId.title || "").toLowerCase().trim();
        const dupe = (tmdbResponse?.data?.results || []).some((t) => String(t.tmdb_id || t.id) === String(byId.tmdb_id));
        if (key && !dupe) { localTitles.add(key); finalResults.push(tmdbDetailsToMovie(byId)); }
      }

      // ── MX Player (free) — movie + series results ──
      try {
        const mxRes = await axios.get(`${MX_WORKER}/`, { params: { search: query } });
        const resultByTitle = new Map(finalResults.map((m) => [m.title?.toLowerCase().trim(), m]));
        (mxRes.data?.sections || []).flatMap((s) => s.items || [])
          .filter((it) => it && it.title && it.webUrl && (it.type === "movie" || it.type === "tvshow"))
          .forEach((it) => {
            const key = it.title.toLowerCase().trim();
            const existing = resultByTitle.get(key);
            if (existing) {
              // Same title already found via library/TMDB — attach MX URL so it
              // becomes an "MX Player" server on the watch page (nothing missing).
              if (!existing.mxWebUrl) existing.mxWebUrl = it.webUrl;
              return;
            }
            if (localTitles.has(key)) return;
            localTitles.add(key);
            const mxEntry = {
              id: `mx-${it.id}`,
              title: it.title,
              slug: `mx-${it.id}`,
              poster: it.poster,                                  // portrait poster
              cover_poster: it.banner || it.thumb || it.poster,   // landscape backdrop
              title_logo: it.logo || null,                        // MX title logo
              preview: it.preview || null,                        // MX hover-preview clip
              language: it.languages || null,
              genres: it.genres || null,
              description: it.description || null,
              year: it.year,
              source: "mxplayer",
              mxWebUrl: it.webUrl || null,
              mxId: it.id,
              mxType: it.type,
              meta: it.type === "tvshow"
                ? (it.seasons ? `MX Player · ${it.seasons} Season${it.seasons > 1 ? "s" : ""}` : "MX Player · Series")
                : "MX Player",
              isTmdbOnly: true, // skip background enrichment
            };
            finalResults.push(mxEntry);
            resultByTitle.set(key, mxEntry);
          });
      } catch (e) {
        console.warn("MX Player search unavailable");
      }

      setSearchResults(finalResults);

      // Background-enrich any remaining DB results that still lack trailer/language/logo
      enrichListInBackground(
        finalResults.filter(m => !m.isTmdbOnly),
        setSearchResults
      );
    } catch (err) {
      console.error("Unified search error:", err);
    } finally {
      setIsSearching(false);
    }
  };

  const handleMovieClick = (movie) => {
    if (selectedMovie?.id === movie.id || selectedMovie?.slug === movie.slug) {
      setSelectedMovie(null);
      return;
    }
    setSelectedMovie(movie);
  };

  const handleNavigate = (movie) => {
    saveRecentlyWatched(movie);
    // MX Player results open the in-SPA MX watch page (resolves + plays natively).
    if (movie.source === "mxplayer" && (movie.mxWebUrl || movie.mxId)) {
      setSelectedMovie(null);
      navigate("/mx-watch", { state: { webUrl: movie.mxWebUrl, mxId: movie.mxId, mxType: movie.mxType, title: movie.title, image: movie.poster || movie.cover_poster } });
      return;
    }
    navigate(`/watch/${movie.slug}`, { state: { movie } });
    setSelectedMovie(null);
  };

  const displayList = searchQuery ? searchResults : recentMovies;

  return (
    <div className="min-h-screen bg-[#0f1014] text-white p-4 md:p-8 pt-24">
      <Helmet><title>Cinema Search | 1Anchormovies</title></Helmet>

      {/* Search Input */}
      <div className="max-w-6xl mx-auto mb-10">
        <div className="relative group">
          <MagnifyingGlassIcon
            className={`absolute left-6 top-1/2 -translate-y-1/2 w-7 h-7 transition-colors ${
              isSearching ? "text-blue-500 animate-pulse" : "text-gray-500 group-focus-within:text-blue-500"
            }`}
          />
          <input
            autoFocus
            type="text"
            placeholder="Search by title, IMDb ID (tt1234567) or TMDB ID..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-20 pl-16 pr-12 bg-[#16181f] border border-white/5 rounded-2xl text-2xl outline-none focus:ring-4 focus:ring-blue-500/20 transition-all placeholder:text-gray-600 shadow-2xl"
          />
          {searchQuery && !isSearching && (
            <button
              onClick={() => { setSearchQuery(""); setSelectedMovie(null); }}
              className="absolute right-6 top-1/2 -translate-y-1/2 p-2 hover:bg-white/10 rounded-full transition-colors"
            >
              <XMarkIcon className="w-6 h-6 text-gray-400" />
            </button>
          )}
        </div>

        {/* ── Type + Language filters ── */}
        <div className="flex flex-wrap items-center gap-2 mt-4">
          {SEARCH_TYPES.map(({ value, label }) => (
            <button
              key={value}
              onClick={() => setSearchType(value)}
              className={`px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest border transition-all active:scale-95 ${
                searchType === value
                  ? "bg-blue-600 border-blue-500 text-white shadow-[0_0_15px_rgba(37,99,235,0.4)]"
                  : "bg-[#16181f] border-white/10 text-gray-400 hover:border-blue-500/50 hover:text-white"
              }`}
            >
              {label}
            </button>
          ))}
          <span className="w-px h-5 bg-white/10 mx-1" />
          {SEARCH_LANGS.map(({ code, label }) => (
            <button
              key={code || "all"}
              onClick={() => setSearchLang(code)}
              className={`px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest border transition-all active:scale-95 ${
                searchLang === code
                  ? "bg-blue-600 border-blue-500 text-white shadow-[0_0_15px_rgba(37,99,235,0.4)]"
                  : "bg-[#16181f] border-white/10 text-gray-400 hover:border-blue-500/50 hover:text-white"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="mt-3 px-1 text-[10px] text-gray-600 font-bold uppercase tracking-widest">
          Tip: paste an IMDb ID (tt1234567) or TMDB ID (603) for an exact match
        </p>
      </div>

      <div className={POSTER_SHELL}>
        <h2 className="text-xl font-black mb-8 px-2 border-l-4 border-blue-600 pl-4 uppercase tracking-[0.2em] flex items-center gap-3">
          {searchQuery
            ? <MagnifyingGlassIcon className="w-5 h-5 text-blue-500" />
            : <TrendingUp className="w-5 h-5 text-blue-500" />}
          {searchQuery ? "Unified Cinema Results" : "Recent Highlights"}
        </h2>

        {loading && !searchQuery ? (
          <div className="flex flex-col items-center justify-center py-40 gap-4">
            <Loader2 className="w-12 h-12 animate-spin text-blue-500" />
            <p className="text-gray-400 font-mono text-[10px] uppercase tracking-[0.4em]">Syncing Engines</p>
          </div>
        ) : (
          <div className={LANDSCAPE_GRID}>
            {displayList.map((movie) => {
              const isActive =
                selectedMovie?.id === movie.id ||
                selectedMovie?.slug === movie.slug;

              return (
                <div
                  key={movie.id || movie.tmdb_id}
                  onClick={() => handleMovieClick(movie)}
                  className={`group relative rounded-2xl overflow-hidden bg-[#16181f] cursor-pointer transition-all duration-400 shadow-2xl
                    ${isActive
                      ? "border-2 border-blue-500 scale-[1.03] shadow-[0_0_30px_rgba(59,130,246,0.3)]"
                      : "border border-white/5 hover:scale-[1.03] hover:border-blue-500/50"
                    }`}
                >
                  <div className="relative w-full overflow-hidden bg-gray-900" style={{ aspectRatio: "16/10" }}>
                    <img
                      src={movie.cover_poster || movie.poster || "/default-cover.jpg"}
                      alt={movie.title}
                      className={`w-full h-full object-cover transition-all duration-700 ${isActive ? "opacity-30" : "group-hover:opacity-35"}`}
                    />

                    {isActive && (
                      <div className="absolute inset-0 flex items-center justify-center z-10">
                        <div className="p-3 bg-blue-500 rounded-full shadow-2xl animate-pulse">
                          <Play size={18} fill="white" className="text-white" />
                        </div>
                      </div>
                    )}

                    {movie.isTmdbOnly && (
                      <div className="absolute top-2 right-2 bg-blue-600/85 backdrop-blur-md px-2 py-0.5 rounded-md text-[7px] font-black uppercase flex items-center gap-1 border border-blue-400/30 z-10">
                        <Globe size={7} /> Global
                      </div>
                    )}

                    <div className="hidden sm:flex absolute inset-0 opacity-0 group-hover:opacity-100 transition-all duration-300 bg-gradient-to-t from-gray-950 via-gray-950/40 to-transparent flex-col justify-end p-3 pointer-events-none z-20">
                      <div className="flex items-center gap-1.5 mb-1.5">
                        {movie.imdb_rating && (
                          <>
                            <div className="bg-[#f5c518] text-black px-1.5 rounded-[3px] font-black text-[8px]">IMDb</div>
                            <span className="text-[9px] font-black text-white">{movie.imdb_rating}</span>
                          </>
                        )}
                        {movie.content_type === "tv" && (
                          <div className="flex items-center gap-0.5 text-[8px] font-black text-yellow-400 uppercase ml-1">
                            <ListVideo size={9} /> TV
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <div className="p-1.5 bg-white rounded-full text-black shadow-xl">
                          <Play size={9} fill="currentColor" />
                        </div>
                        <span className="text-[8px] font-black uppercase tracking-tight">View Details</span>
                      </div>
                    </div>
                  </div>

                  <CardTitleStrip movie={movie} />
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Desktop Centered Modal */}
      {selectedMovie && !isMobile && (
        <DetailPanel
          movie={selectedMovie}
          onClose={() => setSelectedMovie(null)}
          onNavigate={handleNavigate}
          isMuted={isMuted}
          setIsMuted={setIsMuted}
        />
      )}

      {/* Mobile Sheet */}
      {selectedMovie && isMobile && (
        <SearchMobileSheet
          movie={selectedMovie}
          onClose={() => setSelectedMovie(null)}
          onNavigate={handleNavigate}
          isMuted={isMuted}
          setIsMuted={setIsMuted}
        />
      )}
    </div>
  );
};

export default SearchPage;
