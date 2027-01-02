import React, { useEffect, useState, useContext, useRef } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { personLink } from "../utils/person";
import { absUrl, downloadFacets, facetPhrase, languagesFrom, humanList, jsonLd } from "../utils/seo";
import { displayTitle } from "../utils/cleanTitle";
import { supabase } from "../utils/supabaseClient";
import { backendUrl } from "../utils/api";
import { Helmet } from "react-helmet-async";
import { AppContext } from "../context/AppContext";
import { confirmDialog } from "../utils/confirmDialog";
import { v4 as uuidv4 } from "uuid";
import { toast } from "react-toastify";
import EmojiPicker from "emoji-picker-react";
// ✅ Import Icons for a more modern look
import { Download, Share2, MessageSquare, Trash2, Copy, Tv, Play, Plus, Check, X, Star, Volume2, VolumeX, Pause, ArrowLeft } from "lucide-react";
import { useTitleEpisodes } from "../utils/titleEpisodes";
import { inMyList, toggleMyList } from "../utils/myList";
// Note: Film and Monitor icons removed based on request

const MovieDetail = () => {
  const { code } = useParams();
  const [movie, setMovie] = useState(null);
  const [loading, setLoading] = useState(true);

  // Comments
  const [comments, setComments] = useState([]);
  const [newComment, setNewComment] = useState("");
  const [commentLoading, setCommentLoading] = useState(false);

  // Emoji picker
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const emojiPickerRef = useRef(null);

  const { isLoggedIn, userData } = useContext(AppContext);
  const navigate = useNavigate();

  /* The same resolution the overlay uses, so the two cannot describe one title
     differently: backdrop, logo, rating, certification, runtime, genres, cast —
     and a chrome-free trailer when one exists. */
  const { tmdbExtra, trailerMp4 } = useTitleEpisodes(movie);
  const trailerRef = useRef(null);
  const [muted, setMuted] = useState(true);
  const [trailerOn, setTrailerOn] = useState(true);
  const [showDownloads, setShowDownloads] = useState(false);
  const [listed, setListed] = useState(false);
  useEffect(() => { setListed(inMyList(movie?.slug)); }, [movie?.slug]);

  /* Esc closes the downloads, and the page behind it stops scrolling — the
     same as every other dialog on the site. */
  useEffect(() => {
    if (!showDownloads) return;
    const onKey = (e) => { if (e.key === "Escape") setShowDownloads(false); };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [showDownloads]);

  // Fetch movie & comments
  useEffect(() => {
    const fetchMovie = async () => {
      if (!code) return;
      const { data, error } = await supabase
        .from("movies")
        .select("*")
        .eq("slug", code)
        .maybeSingle();
      if (error) {
        console.error("Supabase fetch error:", error.message);
        setMovie(null);
      } else {
        setMovie(data);
        if (data?.id) fetchComments(data.id);
      }
      setLoading(false);
    };
    fetchMovie();
  }, [code]);

  const fetchComments = async (movieId) => {
    const { data, error } = await supabase
      .from("comments")
      .select("*")
      .eq("movie_id", movieId)
      .order("created_at", { ascending: false });
    if (!error) setComments(data);
    else console.error("❌ Failed to fetch comments:", error.message);
  };

  const postComment = async () => {
    if (!newComment.trim()) return toast.error("Comment cannot be empty!");
    if (!isLoggedIn || !userData) return toast.error("Please log in first.");

    setCommentLoading(true);
    const comment = {
      id: uuidv4(),
      movie_id: movie.id,
      user_id: userData._id,
      username: userData.name || userData.email || "Anonymous",
      content: newComment.trim(),
      created_at: new Date().toISOString(),
    };

    const { error } = await supabase.from("comments").insert([comment]);
    if (!error) {
      setComments([comment, ...comments]);
      setNewComment("");
      toast.success("✅ Comment posted!");
    } else {
      console.error("❌ Failed to post comment:", error.message);
      toast.error("Error posting comment");
    }
    setCommentLoading(false);
  };

  const deleteComment = async (commentId) => {
    if (!(await confirmDialog({ title: "Delete comment", message: "Are you sure you want to delete this comment?" }))) return;
    const { error } = await supabase
      .from("comments")
      .delete()
      .eq("id", commentId);
    if (!error) {
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      toast.success("🗑 Comment deleted!");
    } else {
      console.error("❌ Failed to delete comment:", error.message);
      toast.error("Error deleting comment");
    }
  };

  const handleDownload = async (url, filename, index) => {
    const proxyUrl = `${backendUrl}/proxy-download?url=${encodeURIComponent(
      url
    )}&filename=${encodeURIComponent(filename)}`;
    try {
      // ⚠️ Note: Supabase update logic is kept but using direct download link in production might be preferred
      const updatedDownloads = [...movie.downloads];
      updatedDownloads[index] = {
        ...updatedDownloads[index],
        count: (updatedDownloads[index].count || 0) + 1,
      };
      await supabase
        .from("movies")
        .update({ downloads: updatedDownloads })
        .eq("id", movie.id);
      setMovie((prev) => ({ ...prev, downloads: updatedDownloads }));
    } catch (err) {
      console.warn("⚠️ Download count update failed:", err.message);
    }
    setTimeout(async () => {
      try {
        const response = await fetch(proxyUrl);
        if (!response.ok) {
          window.location.href = url;
          return;
        }
        const blob = await response.blob();
        const blobUrl = window.URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(blobUrl);
      } catch {
        // Fallback to direct URL if proxy fails completely
        window.location.href = url;
      }
    }, 300);
  };

  // Close emoji picker on outside click
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (
        emojiPickerRef.current &&
        !emojiPickerRef.current.contains(event.target) &&
        !event.target.closest('button[onClick*="setShowEmojiPicker"]') // Added check for the emoji button itself
      ) {
        setShowEmojiPicker(false);
      }
    };
    if (showEmojiPicker) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [showEmojiPicker]);

  // --- Loading & Not Found States ---
  if (loading)
    return (
      <div className="min-h-screen bg-gray-950 flex items-center justify-center">
        <div className="text-center text-blue-400">
          <svg className="animate-spin h-10 w-10 mx-auto mb-3" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
          </svg>
          <p className="text-lg text-gray-300">Loading Movie Details...</p>
        </div>
      </div>
    );

  if (!movie) {
    return (
      <div className="min-h-screen bg-gray-950 text-center text-white pt-20">
        <h2 className="text-3xl font-bold text-red-500">Movie Not Found 🚫</h2>
        <p className="text-base text-gray-400 mt-2">
          The movie you are looking for does not exist or may have been removed.
        </p>
        <Link to="/" className="mt-4 inline-block text-blue-400 hover:text-blue-300 underline">
          Go to Homepage
        </Link>
      </div>
    );
  }

  // === SEO & Constants ===
  /* This block used to read movie.qualities and movie.year — neither of which
     is a column on this table. Every one of these pages therefore described
     itself as "(HD)" and titled itself with the raw release name, answering
     nobody's search. The facts are in the downloads themselves. */
  const firstDownload = movie.downloads?.[0];
  const dlLabels = (movie.downloads || []).map((d) => `${d?.quality || ""} ${d?.format || ""}`);
  const facets = downloadFacets([...dlLabels, movie.title, ...(movie.subCategory || [])]);
  const quality = facetPhrase(facets);                       // "1080p, 720p and 480p WEB-DL"
  /* The language column is filled in for 977 of 979 rows, so it is trusted
     first; the release names are only a fallback for the two that are not. */
  const langs = (movie.language || []).filter(Boolean).length
    ? movie.language.filter(Boolean)
    : languagesFrom([...dlLabels, movie.title]);
  const sizes = [...new Set((movie.downloads || []).map((d) => (d?.size || "").trim()).filter(Boolean))];
  const movieTitle = displayTitle(movie.title) || movie.title;
  const topTitle = `${movieTitle}${quality ? ` — ${quality}` : ""} Download`;
  /* Said plainly, in the words somebody searching would use: the title, the
     resolutions, the audio languages and the size — all of which this page
     genuinely has on it. */
  const metaDescription = [
    `Download ${movieTitle}${quality ? ` in ${quality}` : " in HD"}`,
    langs.length ? ` — ${humanList(langs)} audio` : "",
    sizes.length ? ` (${sizes.slice(0, 4).join(", ")})` : "",
    `. Watch online or get the direct download link on AnchorMovies.`,
  ].join("").slice(0, 300);
  /* Was hardcoded to 1anchormovies.live — a domain that no longer resolves.
     Every one of these pages told Google its real copy lived somewhere
     unreachable, which is an efficient way to not be indexed. */
  const canonicalUrl = absUrl(`/movie/${code}`);

  /* What the hero shows. Our own row carries the title, the year and the
     poster; everything else that makes a page look like a streaming service —
     backdrop, logo, rating, certification, runtime, genres, cast — comes from
     the TMDB detail the hook already resolved for the overlay. Nothing here is
     required: each piece is drawn only if it arrived. */
  const x = tmdbExtra || {};
  const backdrop = x.cover_poster_url || movie.poster;
  const titleLogo = x.title_logo || "";
  const overview = x.description || "";
  const genres = (x.genres || []).slice(0, 3);
  const cast = (x.cast || []).filter((c) => c && c.name);
  const runtimeLabel = x.runtime
    ? `${Math.floor(x.runtime / 60) ? `${Math.floor(x.runtime / 60)}h ` : ""}${x.runtime % 60}m`
    : "";
  const heroYear = movie.year || x.year;
  const rating = x.imdb_rating && x.imdb_rating !== "0.0" ? x.imdb_rating : "";
  const collection = x.collection || null;
  const playTitle = () => navigate(`/watch/${movie.slug}`);
  const toggleList = () => { toggleMyList(movie); setListed(inMyList(movie.slug)); };


  return (
    // Updated BG/Container for modern dark theme contrast
    <div className="w-full min-h-screen bg-[#0b0b0f]">

      {/* ── Hero ──────────────────────────────────────────────────────────
          The trailer plays behind the text when one resolved, muted and
          looping, and falls back to the backdrop otherwise — so the page looks
          the same whether or not a trailer exists. The scrims are two, not
          one: left-to-right so the words sit on something dark, and bottom-up
          so the hero dissolves into the page instead of ending at a line. */}
      <section data-hero="1" className="relative w-full h-[78vh] min-h-[520px] max-h-[860px] overflow-hidden">
        {trailerMp4 && trailerOn ? (
          <video
            ref={trailerRef}
            src={trailerMp4}
            poster={backdrop}
            autoPlay muted={muted} loop playsInline
            className="absolute inset-0 w-full h-full object-cover"
          />
        ) : (
          backdrop && <img src={backdrop} alt="" className="absolute inset-0 w-full h-full object-cover" />
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-black via-black/75 to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0b0b0f] via-[#0b0b0f]/20 to-black/40" />

        <button
          type="button"
          onClick={() => navigate(-1)}
          aria-label="Go back"
          className="hidden sm:inline-flex items-center justify-center w-10 h-10 rounded-full border border-white/20 bg-black/40 text-white backdrop-blur-md hover:bg-black/70 transition absolute top-5 left-6 sm:pointer-fine:left-[88px] z-30"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>

        <div className="relative z-10 h-full sm:pointer-fine:pl-[72px]">
        <div className="h-full max-w-[1500px] mx-auto px-6 sm:px-12 flex flex-col justify-end pb-16">
          <div className="max-w-2xl">
            {titleLogo ? (
              <img src={titleLogo} alt={movieTitle}
                className="h-20 sm:h-28 w-auto max-w-[420px] object-contain object-left drop-shadow-2xl mb-6" />
            ) : (
              <h2 className="text-4xl sm:text-6xl font-black tracking-tight text-white drop-shadow-2xl mb-6">
                {movieTitle}
              </h2>
            )}

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-gray-200 mb-5">
              {rating && (
                <span className="flex items-center gap-1.5 font-bold">
                  <Star className="w-4 h-4 text-white fill-white" />{rating}
                </span>
              )}
              {heroYear && <span className="text-gray-400">•</span>}
              {heroYear && <span>{heroYear}</span>}
              {x.certification && <><span className="text-gray-400">•</span>
                <span className="px-1.5 py-0.5 border border-white/30 rounded text-xs">{x.certification}</span></>}
              {runtimeLabel && <><span className="text-gray-400">•</span><span>{runtimeLabel}</span></>}
            </div>

            {overview && (
              <p className="text-gray-300 leading-relaxed mb-5 line-clamp-4 max-w-xl">{overview}</p>
            )}

            {genres.length > 0 && (
              <div className="flex items-center gap-3 text-sm text-gray-400 mb-8">
                {genres.map((g, i2) => (
                  <React.Fragment key={g}>
                    {i2 > 0 && <span className="text-gray-600">|</span>}
                    <span>{g}</span>
                  </React.Fragment>
                ))}
              </div>
            )}

            <div className="flex items-center gap-4">
              <button onClick={playTitle}
                className="group flex items-center gap-4 pl-1.5 pr-7 py-1.5 bg-white text-black rounded-full hover:bg-gray-200 transition active:scale-[.98]">
                <span className="w-12 h-12 rounded-full bg-black flex items-center justify-center">
                  <Play className="w-5 h-5 text-white fill-white ml-0.5" />
                </span>
                <span className="text-left leading-tight">
                  <span className="block font-bold">Watch Now</span>
                  <span className="block text-[11px] tracking-wide text-gray-600 uppercase">
                    {movie.subCategory?.includes("Series") ? "Series" : "Movie"}
                  </span>
                </span>
              </button>

              <button onClick={toggleList} title={listed ? "In My List" : "Add to My List"}
                className="w-14 h-14 rounded-full bg-white/10 hover:bg-white/20 border border-white/20 backdrop-blur-xl flex items-center justify-center text-white transition active:scale-95">
                {listed ? <Check className="w-6 h-6" /> : <Plus className="w-6 h-6" />}
              </button>

              {/* The downloads are a dialog now, not a wall below the fold. */}
              <button onClick={() => setShowDownloads(true)} title="Download links"
                className="w-14 h-14 rounded-full bg-white/10 hover:bg-white/20 border border-white/20 backdrop-blur-xl flex items-center justify-center text-white transition active:scale-95">
                <Download className="w-6 h-6" />
              </button>
            </div>
          </div>
        </div>
        </div>

        {/* Trailer controls, where a streaming service puts them. */}
        {trailerMp4 && (
          <div className="absolute bottom-10 right-8 z-20 flex items-center gap-3">
            <button onClick={() => setMuted((m) => !m)} title={muted ? "Unmute" : "Mute"}
              className="w-11 h-11 rounded-full border border-white/30 bg-black/40 backdrop-blur-md flex items-center justify-center text-white hover:bg-black/60 transition">
              {muted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
            </button>
            <button onClick={() => setTrailerOn((t) => !t)} title={trailerOn ? "Pause trailer" : "Play trailer"}
              className="w-11 h-11 rounded-full border border-white/30 bg-black/40 backdrop-blur-md flex items-center justify-center text-white hover:bg-black/60 transition">
              {trailerOn ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
            </button>
          </div>
        )}
      </section>

      {/* ── Collection ───────────────────────────────────────────────────
          A film that belongs to a set says so, and the set is a page of its
          own. Shown only when TMDB names one, which is never for a TV title. */}
      {collection && (
        <section className="max-w-[1500px] mx-auto px-6 sm:px-12 sm:pointer-fine:pl-[calc(72px+3rem)] pt-10">
          <Link to={`/collection/${collection.id}`}
            className="group relative flex items-center gap-5 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04] p-4 transition hover:border-white/25 hover:bg-white/[0.07]">
            {collection.backdrop && (
              <img src={collection.backdrop} alt="" aria-hidden="true"
                className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20 transition duration-500 group-hover:opacity-30" />
            )}
            {collection.poster && (
              <img src={collection.poster} alt=""
                className="relative z-10 h-24 w-16 shrink-0 rounded-lg object-cover shadow-lg" />
            )}
            <div className="relative z-10 min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-widest text-gray-400">Part of a collection</div>
              <div className="truncate text-lg font-bold text-white">{collection.name}</div>
              <div className="mt-1 text-sm text-gray-400 group-hover:text-white">View collection →</div>
            </div>
          </Link>
        </section>
      )}


      {/* ── Actors ───────────────────────────────────────────────────────── */}
      {cast.length > 0 && (
        <section className="max-w-[1500px] mx-auto px-6 sm:px-12 sm:pointer-fine:pl-[calc(72px+3rem)] pt-10 pb-4">
          <h2 className="text-2xl font-bold text-white mb-5">Actors</h2>
          <div className="flex gap-5 overflow-x-auto pb-3 -mx-1 px-1">
            {cast.map((c) => (
              <Link key={`${c.name}-${c.character || ""}`} to={personLink(c) || "#"} title={`${c.name} — see their movies`} className="group shrink-0 w-28 text-center">
                <div className="w-28 h-28 rounded-full overflow-hidden bg-white/5 border border-white/10 group-hover:border-white/40 transition-colors mb-2">
                  {c.profile_url
                    ? <img src={c.profile_url} alt={c.name} loading="lazy" className="w-full h-full object-cover" />
                    : <div className="w-full h-full flex items-center justify-center text-gray-500 text-2xl font-bold">
                        {c.name.charAt(0)}
                      </div>}
                </div>
                <div className="text-xs font-semibold text-white group-hover:text-blue-300 transition-colors truncate">{c.name}</div>
                {c.character && <div className="text-[11px] text-gray-500 truncate">{c.character}</div>}
              </Link>
            ))}
          </div>
        </section>
      )}

      <div className="flex justify-center w-full px-2 sm:px-6 sm:pointer-fine:pl-[96px] pb-10">
      {/* SEO */}
      <Helmet>
        {/* The resolutions and languages replace the two competitors' names that
            used to sit here: they describe what this page really offers, which is
            both what people search for and what Google will not penalise. */}
        <title>{`${movieTitle}${quality ? ` ${quality}` : ""} Download`
          + `${langs.length ? ` — ${humanList(langs.slice(0, 4))}` : ""}`
          + ` | Watch Online | AnchorMovies`}</title>
        <meta name="description" content={metaDescription} />
        <link rel="canonical" href={canonicalUrl} />
        <meta property="og:title" content={`${movieTitle}${quality ? ` ${quality}` : ""} Download | AnchorMovies`} />
        {/* ... other meta tags ... */}
        {/* Structured data: this page had none, so Google could not show it as a
            rich result. A Movie (or TVSeries) with what we actually know, and a
            WatchAction pointing at the player. */}
        <script type="application/ld+json">{jsonLd({
          "@context": "https://schema.org",
          "@type": movie.subCategory?.includes("Series") ? "TVSeries" : "Movie",
          "@id": canonicalUrl,
          name: movieTitle,
          url: canonicalUrl,
          ...(movie.poster || backdrop ? { image: movie.poster || backdrop } : {}),
          description: metaDescription,
          ...(heroYear ? { datePublished: String(heroYear) } : {}),
          ...(genres.length ? { genre: genres } : {}),
          ...(langs.length ? { inLanguage: langs } : {}),
          ...(rating ? { aggregateRating: { "@type": "AggregateRating", ratingValue: String(rating), bestRating: "10", ratingCount: Math.max(1, Number(x.vote_count) || 100) } } : {}),
          ...(cast.length ? { actor: cast.slice(0, 8).map((c) => ({ "@type": "Person", name: c.name })) } : {}),
          potentialAction: { "@type": "WatchAction", target: absUrl(`/watch/${code}`) },
        })}</script>
      </Helmet>

      {/* Movie Content */}
      <div className="bg-gray-800 text-white rounded-xl p-4 sm:p-6 w-full max-w-7xl shadow-2xl shadow-blue-900/50">
        
        {/* Main Title Block */}
        <h1 className="text-center text-xl sm:text-3xl font-extrabold mb-4 break-words leading-snug text-blue-400 border-b border-gray-700 pb-3">
          {topTitle}
        </h1>

        {/* Posted Date & Share Button */}
        <div className="w-full bg-gray-700 text-gray-300 text-xs sm:text-sm px-3 py-2 rounded-lg shadow flex justify-between items-center mb-6">
          <span>
            {/* Removed Film icon */}
            Posted on{" "}
            {movie.created_at ? new Date(movie.created_at).toLocaleDateString() : "Unknown"}
          </span>
          <button
            onClick={() => {
              navigator.clipboard.writeText(window.location.href);
              toast.success("🔗 Link copied!");
            }}
            className="text-blue-400 hover:text-white transition text-sm flex items-center gap-1.5 font-medium p-1 rounded-md hover:bg-blue-600/30"
          >
            <Share2 className="w-4 h-4" /> Share Page
          </button>
        </div>

        {/* Poster & Details */}
        <div className="flex flex-col items-center mb-8">
          <img
            src={movie.poster || "https://via.placeholder.com/400x600?text=No+Image"}
            alt={movie.title || "Movie Poster"}
            className="rounded-xl shadow-2xl w-full max-w-xs border-4 border-blue-900"
          />
        </div>

        {/* Hiring Banner (Styled for dark theme) */}
        <div className="bg-blue-900/30 border border-blue-600 p-3 rounded-lg text-center text-blue-200 mb-6 text-sm shadow-inner">
          <h2 className="text-lg font-bold text-blue-400">We’re Hiring Trusted Uploaders</h2>
          <p className="mt-2">
            Interested? Email us at{" "}
            <a href="mailto:AnchorMovies@proton.me" className="underline font-semibold text-blue-300 hover:text-blue-100 break-all transition">
                AnchorMovies@proton.me
            </a>
          </p>
        </div>

        {/* ── Downloads ───────────────────────────────────────────────────
            A dialog, opened from the hero. They used to sit in a column below
            the fold, so a page about a film was mostly a list of links to it;
            now the page is the film and the links are one click away. */}
        {showDownloads && (
          <div className="fixed inset-0 z-[600] flex items-start justify-center overflow-y-auto p-4 sm:p-8">
            <div className="absolute inset-0 bg-black/80 backdrop-blur-md"
              onClick={() => setShowDownloads(false)} />
            <div className="relative z-10 my-8 w-full max-w-4xl rounded-2xl border border-white/10 bg-[#14141a] p-5 sm:p-7 shadow-2xl">
              <button onClick={() => setShowDownloads(false)} aria-label="Close"
                className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-white/5 text-gray-300 transition hover:bg-white/15 hover:text-white">
                <X className="h-4 w-4" />
              </button>
        {/* Downloads Section */}
        <h2 className="text-2xl font-bold text-red-400 mb-4 border-b border-gray-700 pb-2 flex items-center gap-2">
            <Download className="w-6 h-6" /> Download Links
        </h2>
        <div className="space-y-6">
          {movie.downloads?.map((download, index) => {
            const quality = download.quality || "Unknown";
            const format = download.format || "Unknown Format";
            const filename = `${quality}_${format}_${movie.slug}.torrent`.replace(/[^a-z0-9_\-\.]/gi, "_");

            const isPlayable = /\.(mp4|webm|ogg|mp3|wav)$/i.test(download.url);
            let embedUrl = null;
            const ytMatch = download.url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([^&?/]+)/);
            if (ytMatch) {
              embedUrl = `https://www.youtube.com/embed/${ytMatch[1]}`;
            }
            const isTorrent = /\.torrent$/i.test(download.url);
            const isMagnet = download.magnet;

            // ✅ ENHANCEMENT: Unified Download Box Styling
            return (
              <React.Fragment key={index}>
                <div className="bg-gray-700 border border-blue-700 p-4 rounded-lg shadow-xl shadow-gray-900/50 text-sm space-y-3">
                  {/* Quality + Format Header */}
                  <div className="font-extrabold text-lg mb-2 text-yellow-300 border-b border-gray-600 pb-2 flex items-center justify-between">
                    <span className="flex items-center gap-2">
                        {/* Removed Monitor icon */}
                        {quality} 
                    </span>
                    <span className="bg-red-500 text-xs text-white px-2 py-0.5 rounded-full font-semibold">
                        {format}
                    </span>
                  </div>

                  {/* Media Content Area */}
                  {(embedUrl || isPlayable) && (
                      <div className="mb-4">
                          <p className="text-sm font-semibold mb-2 text-gray-300 flex items-center gap-1">
                              <Tv className="w-4 h-4" /> Watch/Preview:
                          </p>
                          {embedUrl ? (
                              <div className="mt-2 aspect-video">
                                <iframe
                                  src={embedUrl}
                                  title="YouTube video player"
                                  className="w-full h-full rounded-md shadow-lg"
                                  frameBorder="0"
                                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                                  referrerPolicy="strict-origin-when-cross-origin"
                                  allowFullScreen
                                ></iframe>
                              </div>
                          ) : isPlayable ? (
                              <div className="mt-2">
                                  {/\.(mp4|webm|ogg)$/i.test(download.url) ? (
                                      <video src={download.url} controls className="w-full rounded-md shadow-lg" />
                                  ) : (
                                      <audio src={download.url} controls className="w-full rounded-md shadow-lg" />
                                  )}
                              </div>
                          ) : null}
                      </div>
                  )}

                  {/* Action Buttons Row */}
                  <div className="flex flex-wrap gap-3 justify-center pt-2 border-t border-gray-600">
                    
                    {/* Torrent / External Link */}
                    {isTorrent ? (
                      <button
                        onClick={() => handleDownload(download.url, filename, index)}
                        className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg shadow-md transition transform hover:scale-[1.02]"
                      >
                        <Download className="w-5 h-5"/> Download Torrent
                      </button>
                    ) : (
                      <a
                        href={download.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white font-semibold rounded-lg shadow-md transition transform hover:scale-[1.02]"
                      >
                        🌐 External Link
                      </a>
                    )}

                    {/* Magnet Link */}
                    {isMagnet && (
                      <a
                        href={download.magnet}
                        className="flex items-center gap-2 px-4 py-2 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-lg shadow-md transition transform hover:scale-[1.02]"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        🧲 Magnet Link
                      </a>
                    )}
                    
                    {/* Direct Download */}
                    {download.directUrl && (
                        <a
                        href={download.directUrl}
                        download={download.filename}
                        className="flex items-center gap-2 px-4 py-2 bg-green-600 hover:bg-green-700 text-white font-semibold rounded-lg shadow-md transition transform hover:scale-[1.02]"
                        >
                        ⬇️ Direct Download
                        {download.size && (
                            <span className="text-green-200 text-xs font-normal">
                            ({download.size})
                            </span>
                        )}
                        </a>
                    )}

                    {/* Copy Link */}
                    <button
                        onClick={() => {
                        navigator.clipboard.writeText(download.url);
                        toast.success("✅ Original download link copied!");
                        }}
                        className="flex items-center gap-2 px-3 py-2 bg-gray-500 hover:bg-gray-600 text-white text-sm rounded-lg transition"
                    >
                        <Copy className="w-4 h-4"/> Copy URL
                    </button>
                  </div>
                  
                  {/* Seedr Notice (Styled for dark theme) */}
                  {(isTorrent || isMagnet) && (
                    <div className="flex items-center justify-center my-2 pt-3 border-t border-gray-600">
                      <p className="text-gray-300 font-semibold text-xs text-center">
                        🙏 Please seed after downloading torrent/magnet via{" "}
                        <a
                          href="https://www.seedr.cc/?r=4619221"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline font-bold text-blue-400 hover:text-blue-300 transition"
                        >
                          Seedr
                        </a>
                        .
                      </p>
                    </div>
                  )}
                </div>

                {/* Optional GIF (Kept the logic) */}
                {download.showGifAfter && (
                  <div className="flex justify-center my-3">
                    <img
                      src="/torrent1.gif"
                      alt="Torrent GIF"
                      className="w-full max-w-[400px] h-auto object-contain rounded-md shadow-lg"
                    />
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </div>
        </div>
      </div>
    )}

        {/* GP Links Section (Styled for dark theme) */}
        {movie.downloads?.some((d) => d.gpLink) && (
          <div className="bg-gray-700 border border-gray-600 p-4 rounded-lg text-white text-sm mt-8 shadow-lg">
            <h3 className="font-bold text-xl text-yellow-500 mb-3 border-b border-gray-600 pb-2">
                📂 GP Links (Premium)
            </h3>
            <div className="space-y-3">
              {movie.downloads
                .filter((d) => d.gpLink)
                .map((d, idx) => (
                  <div key={idx} className="flex flex-col items-start bg-gray-600 p-3 rounded-md">
                    <span className="font-semibold text-yellow-300 mb-1">{d.size || 'Link'}</span>
                    <a
                      href={d.gpLink}
                      className="text-blue-400 underline hover:text-blue-300 break-all text-xs sm:text-sm"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {d.gpLink}
                    </a>
                  </div>
                ))}
            </div>
          </div>
        )}

        {/* Comments Section */}
        <hr className="border-t-2 border-gray-700 my-10" />
        <h2 className="text-2xl font-bold text-blue-400 mb-6 text-center flex items-center justify-center gap-2">
            <MessageSquare className="w-6 h-6"/> Community Comments
        </h2>

        <div className="max-w-2xl mx-auto w-full">
          {/* Comment List */}
          {comments.length > 0 ? (
            <div className="space-y-6 mb-8">
              {comments.map((c) => (
                <div
                  key={c.id}
                  className="border border-gray-600 rounded-lg overflow-hidden shadow-xl shadow-gray-900/40"
                >
                  {/* Header */}
                  <div className="bg-gradient-to-r from-blue-600 to-blue-700 text-white flex justify-between items-center px-4 py-2">
                    <span className="font-semibold text-sm sm:text-base">{c.username}</span>
                    <span className="text-xs text-blue-200">
                      {new Date(c.created_at).toLocaleDateString()}
                    </span>
                  </div>

                  {/* Body */}
                  <div className="flex flex-col sm:flex-row p-4 bg-gray-700 items-start text-left">
                    {/* Avatar */}
                    <div className="w-10 h-10 rounded-full bg-blue-500 flex items-center justify-center text-white text-xl font-bold mb-3 sm:mb-0 sm:mr-4 flex-shrink-0">
                      {c.username?.charAt(0).toUpperCase()}
                    </div>
                    {/* Content */}
                    <div className="flex-1 min-w-0">
                      {/\.(gif|jpg|jpeg|png)$/i.test(c.content.trim()) ? (
                        <img
                          src={c.content.trim()}
                          alt="User media"
                          className="max-w-xs rounded mt-1 sm:mt-0 max-h-48 object-contain"
                        />
                      ) : (
                        <p className="whitespace-pre-wrap break-words mt-1 text-gray-200">
                          {c.content}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Admin Delete */}
                  {String(userData?.email || "").trim().toLowerCase() === "sanjusanjay0444@gmail.com" && (
                    <div className="px-4 pb-3 bg-gray-700 text-right border-t border-gray-600">
                      <button
                        onClick={() => deleteComment(c.id)}
                        className="text-red-500 hover:text-red-400 text-sm flex items-center justify-end gap-1 ml-auto"
                      >
                        <Trash2 className="w-4 h-4" /> Delete
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-gray-400 mb-8 text-center">
              Be the first to leave a comment!
            </p>
          )}

          {/* Post Comment Form */}
          {isLoggedIn ? (
            <div className="flex flex-col gap-3 relative p-4 bg-gray-700 rounded-lg border border-gray-600">
              <textarea
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                placeholder={`Comment as ${userData.name || 'User'}...`}
                className="border border-gray-500 rounded p-3 w-full bg-gray-800 text-white focus:border-blue-500 outline-none resize-none"
                rows={3}
              />
              <div className="flex gap-3 justify-end items-center">
                <button
                  type="button"
                  onClick={() => setShowEmojiPicker(!showEmojiPicker)}
                  className="bg-gray-500 px-3 py-2 rounded-lg hover:bg-gray-600 text-white transition flex items-center gap-1"
                >
                  {/* Removed Monitor icon */}
                  Emoji
                </button>
                <button
                  onClick={postComment}
                  disabled={commentLoading}
                  className="bg-blue-600 text-white px-5 py-2 rounded-lg hover:bg-blue-700 disabled:bg-gray-500 font-semibold transition flex items-center gap-2"
                >
                  {commentLoading ? (
                    <>
                      <svg className="animate-spin h-5 w-5 text-white" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                      Posting...
                    </>
                  ) : (
                    <>
                      <MessageSquare className="w-5 h-5"/> Post Comment
                    </>
                  )}
                </button>
              </div>
              {showEmojiPicker && (
                <div
                  ref={emojiPickerRef}
                  className="absolute bottom-[105px] right-0 z-50 bg-gray-800 shadow-xl border border-gray-600 rounded-lg overflow-hidden max-w-[280px]"
                >
                  <EmojiPicker
                    onEmojiClick={(emojiObject) =>
                      setNewComment((prev) => prev + emojiObject.emoji)
                    }
                    width="100%"
                    theme="dark"
                  />
                </div>
              )}
            </div>
          ) : (
            <div className="text-center mt-6 p-4 bg-gray-800 rounded-lg border border-gray-700 shadow-lg">
              <p className="text-gray-300 mb-4">You must be logged in to post a comment.</p>
              <Link
                to="/login"
                className="inline-block bg-blue-600 text-white px-6 py-2 rounded-md shadow-lg hover:bg-blue-700 transition duration-200 font-semibold"
              >
                Log in to comment
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
    </div>
  );
  
};

export default MovieDetail;