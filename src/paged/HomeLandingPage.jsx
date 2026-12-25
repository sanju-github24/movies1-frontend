import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { absUrl } from '../utils/seo';
import { fetchHomeRows, fetchArtists, fetchArtistStation, warmSongHead } from '../utils/saavn';
import { toast } from 'react-toastify';
import MusicSearchBar from '../components/MusicSearchBar';
import { Music, Play, Flame, ChevronRight, Loader2, Radio } from 'lucide-react';
import { POSTER_SHELL } from "../utils/posterGrid";
import PlaylistPanel from "../components/PlaylistPanel";
import ProgressiveImg from "../components/ProgressiveImg";
import AddToPlaylist from "../components/AddToPlaylist";
import { useMusicPlayer } from "../context/MusicPlayerContext";
import PlayNextButton from "../components/PlayNextButton";

// Sentinel for the "everything" chip — a language will never be named this.
const ALL_LANGUAGES = '__all__';

// ─────────────────────────────────────────────────────────────────────────
// Deterministic color from any string — instant, no CORS
// ─────────────────────────────────────────────────────────────────────────
function deriveRgbFromStr(str) {
  if (!str) return { base: '20, 28, 48', light: '100, 160, 240' };
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (Math.imul(31, h) + str.charCodeAt(i)) | 0;
  const hue  = Math.abs(h) % 360;
  const sat  = 55 + (Math.abs(h >> 8)  % 25);
  const ligB = 18 + (Math.abs(h >> 16) % 12);
  const ligL = 55 + (Math.abs(h >> 24) % 25);
  const hsl = (H, S, L) => {
    const s = S/100, l = L/100;
    const c = (1 - Math.abs(2*l-1))*s;
    const x = c*(1 - Math.abs((H/60)%2 - 1));
    const m = l - c/2;
    let r,g,b;
    if      (H<60)  {r=c;g=x;b=0;}
    else if (H<120) {r=x;g=c;b=0;}
    else if (H<180) {r=0;g=c;b=x;}
    else if (H<240) {r=0;g=x;b=c;}
    else if (H<300) {r=x;g=0;b=c;}
    else            {r=c;g=0;b=x;}
    return `${Math.round((r+m)*255)}, ${Math.round((g+m)*255)}, ${Math.round((b+m)*255)}`;
  };
  return { base: hsl(hue, sat, ligB), light: hsl(hue, sat, ligL) };
}

// ─────────────────────────────────────────────────────────────────────────
// Track card — exact same style as RecommendCard in TrackDetailPage
// ─────────────────────────────────────────────────────────────────────────
// TrackCard accepts setPreview to open the mini player
function TrackCard({ track, tracks, index, onPlay, onWarm, fluid = false }) {
  const [hov, setHov] = useState(false);
  const { light } = useMemo(() => deriveRgbFromStr(track.poster || track.id), [track.poster, track.id]);

  /* Plays the row from here rather than this one song alone, which is what a
     row of songs implies — and what next and shuffle then have to work with.
     Hovering/touching pre-warms its opening chunk before playback starts. */
  const play = (e) => { e.stopPropagation(); onPlay(tracks, index); };
  const warm = () => { onWarm?.(track); };

  return (
    <div
      onClick={play}
      onMouseEnter={() => { setHov(true); warm(); }}
      onMouseLeave={() => setHov(false)}
      onTouchStart={warm}
      style={{
        flexShrink: 0,
        width: fluid ? '100%' : 152,
        cursor: 'pointer',
        borderRadius: 14,
        overflow: 'hidden',
        border: `1px solid ${hov ? `rgba(${light}, 0.35)` : 'rgba(255,255,255,0.07)'}`,
        background: hov ? `rgba(${light}, 0.12)` : 'rgba(255,255,255,0.04)',
        transition: 'all 0.2s',
        transform: hov ? 'translateY(-4px)' : 'none',
      }}
    >
      {/* Poster */}
      <div style={{ position: 'relative', aspectRatio: '1', overflow: 'hidden', background: 'rgba(255,255,255,0.03)' }}>
        <ProgressiveImg
          src={track.poster}
          alt={track.title}
          fallback="https://images.unsplash.com/photo-1614613535308-eb5fbd3d2c17?w=200&q=80"
          className="w-full h-full object-cover block"
          style={{
            transform: hov ? 'scale(1.07)' : 'scale(1)', transition: 'transform 0.3s, opacity 0.5s',
          }}
        />
        {/* Play overlay */}
        {hov && (
          <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.48)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
            {/* Play (navigate) */}
            <div
              onClick={play}
              style={{
                width: 38, height: 38, borderRadius: '50%',
                background: `rgb(${light})`,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                boxShadow: `0 4px 20px rgba(${light}, 0.5)`,
                cursor: 'pointer',
              }}
            >
              <Play size={14} style={{ fill: '#000', color: '#000', marginLeft: 2 }} />
            </div>
            {/* Where the YouTube preview was. Sending someone to a different
                site to hear thirty seconds of a song this page can play in
                full was the odd one out; keeping it is what it is worth. */}
            <div onClick={(e) => e.stopPropagation()}>
              <AddToPlaylist compact track={track} />
            </div>
            <PlayNextButton track={track} />
          </div>
        )}
        {/* Phones have no hover, so the same action sits on the artwork. */}
        {!hov && (
          <div className="sm:hidden" style={{ position: 'absolute', right: 6, bottom: 6 }}>
            <PlayNextButton track={track} className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-black/60 backdrop-blur-md text-white" />
          </div>
        )}
      </div>

      {/* Text — same sizing as RecommendCard */}
      <div style={{ padding: '9px 10px 11px' }}>
        <p style={{
          fontSize: 12, fontWeight: 700,
          color: hov ? `rgb(${light})` : 'rgba(255,255,255,0.88)',
          margin: 0,
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          lineHeight: 1.3,
          transition: 'color 0.15s',
        }}>
          {track.title}
        </p>
        <p style={{
          fontSize: 10,
          color: 'rgba(255,255,255,0.32)',
          margin: '3px 0 0',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          fontWeight: 500,
        }}>
          {track.artist || 'Various Artists'}
        </p>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// Section (horizontal scroll strip)
// ─────────────────────────────────────────────────────────────────────────
function CategorySection({ name, tracks, onPlay, onWarm, onSeeAll, expanded = false }) {
  const { light } = useMemo(() => deriveRgbFromStr(name), [name]);

  return (
    <section style={{ marginBottom: 12 }}>
      {/* Section header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, paddingRight: 4 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {/* Color dot */}
          <div style={{
            width: 8, height: 8, borderRadius: '50%',
            background: `rgb(${light})`,
            boxShadow: `0 0 8px rgba(${light}, 0.7)`,
            flexShrink: 0,
          }} />
          <h2 style={{
            fontSize: 15, fontWeight: 800, letterSpacing: '-0.01em',
            color: 'rgba(255,255,255,0.9)', margin: 0,
          }}>
            {name}
          </h2>
          <span style={{
            fontSize: 10, fontWeight: 700,
            color: `rgba(${light}, 0.8)`,
            background: `rgba(${light}, 0.1)`,
            border: `1px solid rgba(${light}, 0.2)`,
            padding: '2px 8px', borderRadius: 20,
          }}>
            {tracks.length}
          </span>
        </div>
        <button
          onClick={onSeeAll}
          style={{
            display: 'flex', alignItems: 'center', gap: 2,
            fontSize: 11, fontWeight: 700, letterSpacing: '0.05em',
            color: `rgba(${light}, 0.7)`,
            background: 'none', border: 'none', cursor: 'pointer',
            textTransform: 'uppercase',
            transition: 'color 0.15s',
          }}
          onMouseEnter={e => e.currentTarget.style.color = `rgb(${light})`}
          onMouseLeave={e => e.currentTarget.style.color = `rgba(${light}, 0.7)`}
        >
          See all <ChevronRight size={12} />
        </button>
      </div>

      {/* One language chosen: the whole chart as a grid. Otherwise a strip of
          its first twenty, with the rest behind "See all". */}
      {expanded ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 14 }}>
          {tracks.map((track, i) => (
            <TrackCard key={track.id} track={track} tracks={tracks} index={i} onPlay={(t, n) => onPlay(t, n, name)} onWarm={onWarm} fluid />
          ))}
        </div>
      ) : (
        <div
          className="home-scroll"
          style={{ display: 'flex', gap: 12, overflowX: 'auto', paddingBottom: 10 }}
        >
          {tracks.slice(0, 20).map((track, i) => (
            <TrackCard key={track.id} track={track} tracks={tracks} index={i} onPlay={(t, n) => onPlay(t, n, name)} onWarm={onWarm} />
          ))}
        </div>
      )}
    </section>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// Recommended Artist Stations: the singers people come for, by language.
// One tap plays the artist's own JioSaavn station — their songs, one after
// another — and the player keeps asking that station for more.
// ─────────────────────────────────────────────────────────────────────────
const ARTISTS_BY_LANG = {
  Kannada:   ['Vijay Prakash', 'Rajesh Krishnan', 'Sonu Nigam', 'Sanjith Hegde', 'Vasuki Vaibhav', 'Raghu Dixit', 'Puneeth Rajkumar', 'S. P. Balasubrahmanyam', 'Arjun Janya', 'Chandan Shetty', 'Anuradha Bhat', 'Kailash Kher'],
  Hindi:     ['Arijit Singh', 'Shreya Ghoshal', 'Atif Aslam', 'Sonu Nigam', 'Jubin Nautiyal', 'Neha Kakkar', 'KK', 'Kishore Kumar', 'Lata Mangeshkar', 'Badshah', 'Darshan Raval', 'Vishal Mishra'],
  Tamil:     ['Anirudh Ravichander', 'Sid Sriram', 'A.R. Rahman', 'Yuvan Shankar Raja', 'Ilaiyaraaja', 'Harris Jayaraj', 'Dhanush', 'G. V. Prakash Kumar', 'Chinmayi', 'Hiphop Tamizha'],
  Telugu:    ['Sid Sriram', 'Devi Sri Prasad', 'S. Thaman', 'Anurag Kulkarni', 'Mangli', 'M. M. Keeravani', 'Kaala Bhairava', 'Armaan Malik', 'Sunitha', 'Rahul Sipligunj'],
  Malayalam: ['K. J. Yesudas', 'K. S. Chithra', 'Vineeth Sreenivasan', 'Sushin Shyam', 'Shaan Rahman', 'Vidhu Prathap', 'Sithara Krishnakumar', 'M. G. Sreekumar', 'Hesham Abdul Wahab'],
  English:   ['Taylor Swift', 'Ed Sheeran', 'The Weeknd', 'Justin Bieber', 'Billie Eilish', 'Dua Lipa', 'Coldplay', 'Imagine Dragons', 'Ariana Grande', 'Bruno Mars'],
  Punjabi:   ['Diljit Dosanjh', 'Sidhu Moose Wala', 'AP Dhillon', 'Karan Aujla', 'Shubh', 'Guru Randhawa', 'B Praak', 'Jasmine Sandlas'],
  Marathi:   ['Ajay-Atul', 'Avadhoot Gupte', 'Shankar Mahadevan', 'Bela Shende', 'Swapnil Bandodkar'],
};
const ARTIST_LANG_CODE = { kan: 'Kannada', hin: 'Hindi', tam: 'Tamil', tel: 'Telugu', mal: 'Malayalam', eng: 'English', pan: 'Punjabi', mar: 'Marathi' };

/* The row's singers. One language chosen: that language's. Otherwise a mix,
   led by the viewer's own language — the biggest names of each. */
function artistNames(language) {
  if (ARTISTS_BY_LANG[language]) return ARTISTS_BY_LANG[language];
  let pref = 'Kannada';
  try {
    const p = String(localStorage.getItem('preferred_audio_lang') || '').toLowerCase();
    pref = ARTIST_LANG_CODE[p.slice(0, 3)] || Object.keys(ARTISTS_BY_LANG).find((l) => l.toLowerCase() === p) || pref;
  } catch { /* private mode */ }
  const order = [pref, ...Object.keys(ARTISTS_BY_LANG).filter((l) => l !== pref)];
  const out = [];
  for (const l of order) for (const n of ARTISTS_BY_LANG[l].slice(0, l === pref ? 5 : 2)) if (!out.includes(n)) out.push(n);
  return out.slice(0, 18);
}

function ArtistStations({ language }) {
  const { playStation } = useMusicPlayer();
  const navigate = useNavigate();
  const names = useMemo(() => artistNames(language), [language]);
  const [artists, setArtists] = useState([]);
  const [busy, setBusy] = useState('');

  useEffect(() => {
    let alive = true;
    const key = `artists:${names.join('|')}`;
    try {
      const cached = JSON.parse(sessionStorage.getItem(key) || 'null');
      if (cached?.length) { setArtists(cached); return; }
    } catch { /* ask */ }
    setArtists(names.map((n) => ({ name: n, query: n, image: '' })));   // names first, photos as they come
    fetchArtists(names)
      .then((list) => {
        if (!alive || !list.length) return;
        // In the row's own order, whatever order the answers came back in.
        const byQuery = new Map(list.map((a) => [a.query, a]));
        const ordered = names.map((n) => byQuery.get(n)).filter(Boolean);
        setArtists(ordered);
        try { sessionStorage.setItem(key, JSON.stringify(ordered)); } catch { /* full */ }
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [names]);

  const play = async (a) => {
    if (busy) return;
    setBusy(a.query);
    try {
      // Their songs in the language being browsed — or, on All, their own.
      const lang = ARTISTS_BY_LANG[language] ? language
        : Object.keys(ARTISTS_BY_LANG).find((l) => ARTISTS_BY_LANG[l].includes(a.query)) || '';
      const { stationid, songs } = await fetchArtistStation(a.query, lang);
      if (!songs.length) throw new Error('empty');
      playStation(songs, stationid, { title: `${a.name} radio`, link: a.id ? `/music/artist/${a.id}` : '/music' });
    } catch {
      toast.error(`Couldn't start ${a.name}'s station`);
    } finally { setBusy(''); }
  };

  if (!artists.length) return null;
  return (
    <section className="mb-10">
      <h2 className="text-lg sm:text-[22px] font-bold text-white tracking-tight mb-4">Recommended Artist Stations</h2>
      <div className="home-scroll flex gap-5 sm:gap-7 overflow-x-auto pb-3">
        {artists.map((a) => (
          <button key={a.query} type="button" onClick={() => (a.id ? navigate(`/music/artist/${a.id}`) : play(a))}
            aria-label={`Open ${a.name}`}
            className="group shrink-0 w-28 sm:w-36 text-center focus:outline-none">
            <span className="relative block w-28 h-28 sm:w-36 sm:h-36 rounded-full overflow-hidden bg-white/[0.06] ring-1 ring-white/10 group-hover:ring-white/40 group-focus-visible:ring-2 group-focus-visible:ring-blue-400 transition">
              {a.image
                ? <img src={a.image} alt="" loading="lazy" className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105" />
                : <span className="absolute inset-0 flex items-center justify-center text-3xl font-black text-white/25">{a.name[0]}</span>}
              <span className={`absolute inset-0 flex items-center justify-center bg-black/45 transition ${busy === a.query ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}>
                {busy === a.query
                  ? <Loader2 className="w-8 h-8 text-white animate-spin" />
                  : <span className="w-12 h-12 rounded-full bg-white text-black flex items-center justify-center"><Play size={18} style={{ fill: '#000', marginLeft: 2 }} /></span>}
              </span>
            </span>
            <span className="block mt-2.5 text-sm font-semibold text-white truncate">{a.name}</span>
            <span className="block text-xs text-gray-500">Artist</span>
          </button>
        ))}
      </div>
    </section>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// Moods: JioSaavn's playlists for "<language> <mood> songs", opened on the
// explore page, where they keep loading as the list is scrolled.
// ─────────────────────────────────────────────────────────────────────────
const MOODS = [
  ['Love', '#e11d48'], ['Romantic', '#db2777'], ['Sad', '#4f46e5'], ['Party', '#f59e0b'],
  ['Rap', '#0ea5e9'], ['Melody', '#14b8a6'], ['Hits', '#ef4444'], ['Devotional', '#d97706'],
  ['90s', '#8b5cf6'], ['Workout', '#22c55e'], ['Folk', '#a16207'], ['Retro', '#be123c'],
  ['Lofi', '#64748b'], ['Wedding', '#c026d3'],
];
const MOOD_LANGS = ['Kannada', 'Hindi', 'Tamil', 'Telugu', 'Malayalam', 'English', 'Punjabi', 'Marathi'];
const CODE_LANG = { kan: 'Kannada', hin: 'Hindi', tam: 'Tamil', tel: 'Telugu', mal: 'Malayalam', eng: 'English', pan: 'Punjabi', mar: 'Marathi' };

function MoodSection({ language }) {
  const preferred = () => {
    try {
      const p = String(localStorage.getItem('preferred_audio_lang') || '').toLowerCase();
      return CODE_LANG[p.slice(0, 3)] || MOOD_LANGS.find((l) => l.toLowerCase() === p) || 'Kannada';
    } catch { return 'Kannada'; }
  };
  const [lang, setLang] = useState(() => (MOOD_LANGS.includes(language) ? language : preferred()));
  useEffect(() => { if (MOOD_LANGS.includes(language)) setLang(language); }, [language]);

  return (
    <section className="mb-10">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h2 className="text-lg sm:text-[22px] font-bold text-white tracking-tight">Moods & playlists</h2>
        <div className="flex gap-1.5 overflow-x-auto scrollbar-hide">
          {MOOD_LANGS.map((l) => (
            <button key={l} type="button" onClick={() => setLang(l)} aria-pressed={lang === l}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold border transition
                ${lang === l ? 'bg-white text-black border-white' : 'bg-white/[0.04] text-gray-300 border-white/10 hover:bg-white/10'}`}>
              {l}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {MOODS.map(([mood, color]) => (
          <Link key={mood} to={`/music/explore?q=${encodeURIComponent(`${lang} ${mood} songs`.toLowerCase())}`}
            className="group relative overflow-hidden rounded-xl h-20 sm:h-24 p-3 flex items-end focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
            style={{ background: `linear-gradient(135deg, ${color} 0%, ${color}99 55%, #111827 120%)` }}>
            <span aria-hidden="true" className="absolute -right-3 -top-4 text-6xl font-black text-white/10 group-hover:scale-110 transition-transform">♪</span>
            <span className="relative">
              <span className="block text-[11px] font-semibold text-white/75">{lang}</span>
              <span className="block text-base sm:text-lg font-black text-white leading-tight">{mood}</span>
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// Sections are named for their chart ("Hindi Top 50"); the chips show just the
// language, so trim the chart part off.
const sectionLanguage = (name) => name.replace(/\s+Top 50$/i, '');

export default function HomeLandingPage() {
  const [categories, setCategories] = useState({});
  const [loading,    setLoading]    = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error,      setError]      = useState(null);
  const musicPlayer = useMusicPlayer();
  const startRow = useCallback((rowTracks, index, name) => {
    if (!rowTracks?.length) return;
    musicPlayer.playQueue(rowTracks, index, name ? { title: name, link: '/music' } : null);
  }, [musicPlayer]);
  const warmCard = useCallback((track) => {
    musicPlayer?.warmTrack?.(track);
  }, [musicPlayer]);
  const [activeLang, setActiveLang] = useState(ALL_LANGUAGES);
  const navigate = useNavigate();

  useEffect(() => {
    let alive = true;
    setLoadingMore(true);
    fetchHomeRows(50, (rows, meta) => {
      if (!alive) return;
      setCategories(rows);
      setLoading(false);
      setLoadingMore(!meta?.done);
    })
      .then((data) => {
        if (!alive) return;
        setCategories(data);
        setLoading(false);
        setLoadingMore(false);
      })
      .catch((err) => {
        if (!alive) return;
        setError(err.message);
        setLoading(false);
        setLoadingMore(false);
      });
    return () => { alive = false; };
  }, []);

  const allTracks     = Object.values(categories).flat();
  const featuredTrack = allTracks[0] || null;
  const { base: heroBase, light: heroLight } = useMemo(
    () => deriveRgbFromStr(featuredTrack?.poster || featuredTrack?.id || ''),
    [featuredTrack?.poster, featuredTrack?.id]
  );

  // Pre-warm the opening chunk of the featured hero track and top 2 cards once charts appear.
  useEffect(() => {
    const firstRow = Object.values(categories)[0];
    if (!firstRow?.length) return;
    const t = setTimeout(() => {
      firstRow.slice(0, 3).forEach((tr) => {
        if (tr?.streamUrl) warmSongHead(tr.streamUrl);
      });
    }, 250);
    return () => clearTimeout(t);
  }, [featuredTrack?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="min-h-dvh bg-gray-950 text-white flex flex-col">
      {/* Otherwise this inherits index.html's site-wide movie-download title. */}
      <Helmet prioritizeSeoTags>
        <title>Trending Songs by Language — Hindi, Tamil, Telugu, Punjabi & More</title>
        <meta
          name="description"
          content="Trending songs across Hindi, English, Punjabi, Tamil, Telugu, Kannada, Malayalam and Marathi, updated daily."
        />
        <link rel="canonical" href={absUrl('/music')} />
        <meta property="og:type" content="website" />
        <meta property="og:title" content="Trending Songs by Language" />
        <meta property="og:url" content={absUrl('/music')} />
      </Helmet>


      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes shimmer { from { opacity: 0.4; } to { opacity: 0.8; } }
        .home-scroll::-webkit-scrollbar { height: 4px; }
        .home-scroll::-webkit-scrollbar-track { background: rgba(255,255,255,0.03); border-radius:2px; }
        .home-scroll::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.12); border-radius:2px; }
      `}</style>

      <div className={`flex-1 ${POSTER_SHELL} px-4 sm:px-6 lg:px-8 2xl:px-12 pb-24 pt-8 sm:pt-10`}>

        <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black uppercase tracking-tighter italic mb-6 sm:mb-8">
          Music
        </h1>

        {/* Searching is the main thing you come here to do, so it sits on the
            page rather than behind the rail's search panel. Above the rows and
            outside the loading branch: it works while the charts are still
            arriving, and it stays put if they fail to. */}
        <div className="mb-8 sm:mb-10 max-w-2xl">
          <MusicSearchBar />
        </div>

        {/* ── Your playlists ──
            Above the charts rather than under them. What someone kept is the
            reason they came back; what we are recommending is the reason they
            came the first time. It draws nothing at all until there is
            something to draw, so the charts stay at the top for anyone who has
            saved nothing yet. */}
        <PlaylistPanel />

        {/* ── Live radio ── the way into the FM and online stations. */}
        <Link to="/music/radio"
          className="group mt-8 mb-10 flex items-center gap-4 rounded-2xl p-4 sm:p-5 bg-gradient-to-r from-red-500/15 via-fuchsia-500/10 to-transparent ring-1 ring-white/[0.07] hover:ring-white/20 transition">
          <span className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-red-500/20 flex items-center justify-center shrink-0">
            <Radio className="w-6 h-6 sm:w-7 sm:h-7 text-red-300" />
          </span>
          <span className="flex-1 min-w-0">
            <span className="flex items-center gap-2">
              <span className="text-base sm:text-lg font-black tracking-tight">Live Radio</span>
              <span className="inline-flex items-center gap-1 rounded-full bg-red-500/20 text-red-300 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider">
                <span className="w-1.5 h-1.5 rounded-full bg-red-400 animate-pulse" /> On air
              </span>
            </span>
            <span className="block text-xs sm:text-sm text-gray-400 truncate">FM and online stations in Kannada, Hindi, Tamil, Telugu and more</span>
          </span>
          <ChevronRight className="w-5 h-5 text-gray-400 group-hover:translate-x-0.5 transition-transform shrink-0" />
        </Link>

        {/* ── Loading ─────────────────────────────────────────────── */}
        {loading ? (
          <div className="space-y-10" aria-busy="true" aria-label="Loading music">
            <div className="h-[220px] rounded-2xl shimmer" />
            <div className="flex gap-2">
              {Array.from({ length: 5 }, (_, i) => <div key={i} className="h-8 w-24 rounded-full shimmer" />)}
            </div>
            {Array.from({ length: 2 }, (_, r) => (
              <div key={r} className="space-y-3">
                <div className="h-4 w-40 rounded-full shimmer" />
                <div className="flex gap-4 overflow-hidden">
                  {Array.from({ length: 6 }, (_, i) => (
                    <div key={i} className="shrink-0 w-40">
                      <div className="aspect-square rounded-xl shimmer" />
                      <div className="h-3 w-3/4 rounded-full shimmer mt-3" />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

        ) : error ? (
          <div className="py-24 text-center">
            <Music className="w-10 h-10 text-gray-700 mx-auto mb-4" aria-hidden="true" />
            <p className="text-gray-300 font-black uppercase tracking-widest text-xs">Could not load music</p>
            <p className="text-gray-500 text-[12px] mt-2 max-w-sm mx-auto leading-relaxed">{error}</p>
            <button onClick={() => window.location.reload()}
              className="mt-6 bg-white text-black px-6 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest
                         hover:bg-gray-200 transition-colors">
              Try again
            </button>
          </div>

        ) : Object.keys(categories).length === 0 ? (
          <div className="py-24 text-center">
            <Music className="w-10 h-10 text-gray-700 mx-auto mb-4" aria-hidden="true" />
            <p className="text-gray-300 font-black uppercase tracking-widest text-xs">No tracks right now</p>
            <p className="text-gray-500 text-[12px] mt-2">Trending songs refresh through the day — check back shortly.</p>
          </div>

        ) : (
          <>
            {/* ── Hero Banner ───────────────────────────────────────── */}
            {featuredTrack && (
              <div
                onClick={() => navigate(`/music/track/${featuredTrack.id}`)}
                style={{
                  position: 'relative', borderRadius: 20, overflow: 'hidden',
                  height: 220, cursor: 'pointer', marginBottom: 40, marginTop: 24,
                  background: `rgba(${heroBase}, 0.4)`,
                  border: `1px solid rgba(${heroLight}, 0.12)`,
                }}
                onMouseEnter={e => { e.currentTarget.style.borderColor = `rgba(${heroLight}, 0.28)`; warmCard(featuredTrack); }}
                onTouchStart={() => warmCard(featuredTrack)}
                onMouseLeave={e => e.currentTarget.style.borderColor = `rgba(${heroLight}, 0.12)`}
              >
                {/* Blurred poster background */}
                <div style={{
                  position: 'absolute', inset: 0,
                  backgroundImage: `url(${featuredTrack.poster})`,
                  backgroundSize: 'cover', backgroundPosition: 'center',
                  opacity: 0.18, filter: 'blur(2px)',
                  transform: 'scale(1.05)',
                }} />

                {/* Gradient overlay */}
                <div style={{
                  position: 'absolute', inset: 0,
                  background: `linear-gradient(100deg, rgba(${heroBase}, 0.96) 0%, rgba(${heroBase}, 0.7) 50%, transparent 100%)`,
                }} />

                {/* Ambient glow from hero color */}
                <div style={{
                  position: 'absolute', top: -40, left: -40, width: 300, height: 300,
                  borderRadius: '50%',
                  background: `rgba(${heroLight}, 0.15)`,
                  filter: 'blur(60px)',
                }} />

                {/* Content */}
                <div style={{ position: 'relative', zIndex: 2, height: '100%', display: 'flex', alignItems: 'flex-end', padding: '0 28px 28px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 20, width: '100%' }}>
                    {/* Cover art */}
                    <div style={{
                      width: 110, height: 110, flexShrink: 0, borderRadius: 12,
                      overflow: 'hidden',
                      boxShadow: `0 16px 48px rgba(${heroBase}, 0.8), 0 4px 16px rgba(0,0,0,0.6)`,
                      border: '1px solid rgba(255,255,255,0.12)',
                    }}>
                      <ProgressiveImg
                        src={featuredTrack.poster}
                        alt={featuredTrack.title}
                        eager
                        fallback="https://images.unsplash.com/photo-1614613535308-eb5fbd3d2c17?w=300&q=80"
                        className="w-full h-full object-cover block"
                      />
                    </div>

                    {/* Text */}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                        <Flame size={11} style={{ color: `rgb(${heroLight})`, flexShrink: 0 }} />
                        <span style={{ fontSize: 10, fontWeight: 900, letterSpacing: '0.2em', textTransform: 'uppercase', color: `rgb(${heroLight})` }}>
                          Trending Now
                        </span>
                      </div>
                      <h2 style={{
                        fontSize: 'clamp(18px, 4vw, 30px)', fontWeight: 900, lineHeight: 1.1,
                        color: 'white', margin: '0 0 6px',
                        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                      }}>
                        {featuredTrack.title}
                      </h2>
                      <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.48)', fontWeight: 500, margin: 0 }}>
                        {featuredTrack.artist || 'Various Artists'}
                      </p>
                    </div>

                    {/* Play button */}
                    <div style={{
                      width: 52, height: 52, borderRadius: '50%', flexShrink: 0,
                      background: `rgb(${heroLight})`,
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      boxShadow: `0 8px 32px rgba(${heroLight}, 0.55)`,
                      transition: 'transform 0.2s',
                    }}
                      onMouseEnter={e => e.currentTarget.style.transform = 'scale(1.1)'}
                      onMouseLeave={e => e.currentTarget.style.transform = 'scale(1)'}
                    >
                      <Play size={20} style={{ fill: '#000', color: '#000', marginLeft: 3 }} />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ── Language filter ───────────────────────────────────── */}
            {/* Eight sections is a lot to scroll past to reach the last one, so
                let a language be picked directly. The chips used to take a
                different colour per language, derived from a hash of the
                section name — eight competing accents, none of which meant
                anything. One neutral chip, white when chosen, matches the rest
                of the site and makes the choice legible at a glance. */}
            <div className="flex gap-2 overflow-x-auto scrollbar-hide pb-2 mb-6"
              role="group" aria-label="Filter by language">
              {[ALL_LANGUAGES, ...Object.keys(categories).map(sectionLanguage)].map(lang => {
                const active = activeLang === lang;
                const label  = lang === ALL_LANGUAGES ? 'All' : lang;
                return (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => setActiveLang(lang)}
                    aria-pressed={active}
                    className={`shrink-0 px-4 py-2 rounded-full text-[11px] font-black uppercase tracking-widest
                                border transition-colors duration-200
                                focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400
                                focus-visible:ring-offset-2 focus-visible:ring-offset-gray-950 ${
                      active ? "bg-white text-black border-white"
                             : "bg-white/[0.04] text-gray-300 border-white/10 hover:bg-white/[0.1] hover:text-white"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {/* ── Artist stations ── */}
            <ArtistStations language={activeLang !== ALL_LANGUAGES ? activeLang : ''} />

            {/* ── Moods & playlists ── */}
            <MoodSection language={activeLang !== ALL_LANGUAGES ? activeLang : ''} />

            {/* ── Category sections ─────────────────────────────────── */}
            <div className="flex flex-col gap-10">
              {Object.entries(categories)
                .filter(([name]) => activeLang === ALL_LANGUAGES || sectionLanguage(name) === activeLang)
                .map(([categoryName, tracks]) => (
                  <CategorySection
                    key={categoryName}
                    name={categoryName}
                    tracks={tracks}
                    onPlay={startRow}
                    onWarm={warmCard}
                    expanded={activeLang !== ALL_LANGUAGES}
                    onSeeAll={() => setActiveLang(sectionLanguage(categoryName))}
                  />
                ))}
              {loadingMore && (
                <div className="space-y-3" aria-busy="true" aria-label="Loading more charts">
                  <div className="h-4 w-44 rounded-full shimmer" />
                  <div className="flex gap-3 overflow-hidden">
                    {Array.from({ length: 6 }, (_, i) => (
                      <div key={i} className="shrink-0 w-[152px]">
                        <div className="aspect-square rounded-xl shimmer" />
                        <div className="h-3 w-3/4 rounded-full shimmer mt-2.5" />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>

    </div>
  );
}
