import React, { createContext, useContext, useRef, useState, useEffect, useCallback } from 'react';
import { resolveStream } from "../utils/playlists";
import { fetchRadio, fetchSimilar, warmSongHead } from "../utils/saavn";

export const MusicPlayerContext = createContext(null);

/* Whether one song should be followed by another is a preference, not a
   property of the song, so it outlives the track and lives here. */
const AUTOPLAY_PREF = 'music_autoplay_radio';
const QUEUE_KEY = 'music_queue';

export function useMusicPlayer() {
  return useContext(MusicPlayerContext);
}

// Every music stream goes through the backend proxy (saavncdn needs a
// jiosaavn.com Referer the browser can't send), so the proxy path alone says
// nothing about the format: it may wrap an HLS manifest or a plain audio file,
// which is what a JioSaavn track is (a .mp4). Judge by what it wraps, or hls.js
// gets handed an MP4 and the track never plays.
const isHlsUrl = (url) => {
  if (typeof url !== 'string') return false;
  if (/\.m3u8(\?|#|$)/i.test(url)) return true;
  if (/\/api\/(music\/stream|gaana\/hls|mux\/hls)\b/i.test(url)) {
    try {
      const inner = new URL(url, window.location.href).searchParams.get('url');
      // No ?url= to inspect — assume a manifest, as the path name implies.
      return inner ? /\.m3u8(\?|#|$)/i.test(inner) : true;
    } catch (_) {
      return true;
    }
  }
  return false;
};

export function MusicPlayerProvider({ children }) {
  // ── Single persistent native Audio element — never unmounts ──
  const audioRef = useRef(null);
  if (!audioRef.current) {
    audioRef.current = new Audio();
    audioRef.current.volume = 0.8;
    audioRef.current.preload = 'auto';
  }

  // Active hls.js instance (only used for .m3u8 streams); torn down on each new load.
  const hlsRef = useRef(null);
  // Bumped on every attachSource, so an hls.js load that resolves late for a
  // track the user already skipped past is ignored.
  const attachSeqRef = useRef(0);
  // Interval that watches HLS playback for a mid-song freeze and un-sticks it.
  const stallWatchdogRef = useRef(null);

  const clearStallWatchdog = () => {
    if (stallWatchdogRef.current) {
      clearInterval(stallWatchdogRef.current);
      stallWatchdogRef.current = null;
    }
  };

  // ── Attach a stream to the audio element ──────────────────────
  // Plain MP3 → native <audio> src. HLS (.m3u8) → hls.js (or native src on
  // Safari, which plays HLS directly). `onReady` fires when playback can begin.
  const attachSource = useCallback((url, onReady) => {
    const audio = audioRef.current;

    // Tear down any previous hls.js session before switching sources.
    clearStallWatchdog();
    if (hlsRef.current) {
      try { hlsRef.current.destroy(); } catch (_) {}
      hlsRef.current = null;
    }

    const seq = ++attachSeqRef.current;
    const playNative = () => {
      audio.src = url;
      audio.load();
      if (onReady) audio.addEventListener('canplay', onReady, { once: true });
    };
    // A plain MP3/MP4 (most tracks) plays natively; Safari plays HLS natively too.
    if (!isHlsUrl(url) || audio.canPlayType('application/vnd.apple.mpegurl')) { playNative(); return; }

    /* An HLS stream in a browser with no native HLS. hls.js (~0.5 MB) is
       loaded only here, on demand, instead of at the top of a provider that
       wraps the whole app — so it never weighs on a page that plays no HLS,
       which is most of them (JioSaavn tracks are MP4). */
    import('hls.js').then(({ default: Hls }) => {
      if (seq !== attachSeqRef.current || audioRef.current !== audio) return;   // a newer source won
      if (!Hls.isSupported()) { playNative(); return; }
      // Tuned to behave like a progressive MP3 download: buffer the whole track
      // far ahead so brief segment-load hiccups never interrupt playback, jump
      // small gaps instead of stalling, and retry/nudge aggressively rather than
      // giving up after a few attempts (hls.js defaults stop after ~3 nudges).
      const hls = new Hls({
        enableWorker: true,
        startFragPrefetch: true,
        backBufferLength: 30,
        maxBufferLength: 60,                // ~1 min ahead — smooth, but doesn't
        maxMaxBufferLength: 120,            // pull the whole song through the
        maxBufferSize: 30 * 1000 * 1000,   // proxy at once (keeps backend RAM low)
        maxBufferHole: 0.5,                 // skip tiny gaps between segments
        highBufferWatchdogPeriod: 1,
        nudgeMaxRetry: 20,                  // keep nudging past stalls (default 3)
        nudgeOffset: 0.2,
        fragLoadingMaxRetry: 8,
        fragLoadingMaxRetryTimeout: 64000,
        levelLoadingMaxRetry: 6,
        manifestLoadingMaxRetry: 6,
      });
      hlsRef.current = hls;
      hls.loadSource(url);
      hls.attachMedia(audio);
      if (onReady) hls.once(Hls.Events.MANIFEST_PARSED, onReady);
      // Keep playback alive: nudge past a stalled buffer, and self-heal fatal
      // errors instead of dying permanently.
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (!data) return;
        // Non-fatal stall (buffer ran dry for a moment) — nudge forward slightly.
        if (data.details === Hls.ErrorDetails.BUFFER_STALLED_ERROR) {
          try {
            if (audio.buffered.length && !audio.paused) {
              audio.currentTime = audio.currentTime + 0.1;
            }
          } catch (_) {}
          return;
        }
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          console.warn('[MusicPlayer] HLS network error — retrying load:', data.details);
          try { hls.startLoad(); } catch (_) {}
        } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          console.warn('[MusicPlayer] HLS media error — recovering:', data.details);
          try { hls.recoverMediaError(); } catch (_) {}
        } else {
          console.warn('[MusicPlayer] HLS unrecoverable error — tearing down:', data.details);
          try { hls.destroy(); } catch (_) {}
          if (hlsRef.current === hls) hlsRef.current = null;
        }
      });

      // ── Stall watchdog ──
      // If the track is supposed to be playing but the clock hasn't moved for
      // ~1.5s, un-stick it: nudge past a buffer hole when audio is buffered
      // ahead, otherwise kick the segment loader (and resume if it silently
      // paused). This is what keeps an HLS track from dying mid-song.
      let lastTime = 0;
      let frozenTicks = 0;
      stallWatchdogRef.current = setInterval(() => {
        if (audio.paused || audio.ended || audio.readyState === 0) {
          frozenTicks = 0; lastTime = audio.currentTime; return;
        }
        const t = audio.currentTime;
        let bufferedAhead = false;
        for (let i = 0; i < audio.buffered.length; i++) {
          if (audio.buffered.start(i) <= t + 0.1 && audio.buffered.end(i) > t + 0.5) {
            bufferedAhead = true; break;
          }
        }
        if (Math.abs(t - lastTime) < 0.05) {
          frozenTicks++;
          if (frozenTicks >= 3) {                 // ~1.5s with no progress
            try {
              if (bufferedAhead) {
                audio.currentTime = t + 0.15;      // jump the hole
              } else if (hlsRef.current) {
                hlsRef.current.startLoad();         // refill the buffer
              }
            } catch (_) {}
            if (audio.paused) audio.play().catch(() => {});
            frozenTicks = 0;
          }
        } else {
          frozenTicks = 0;
        }
        lastTime = t;
      }, 500);
    }).catch(() => { if (seq === attachSeqRef.current) playNative(); });   // hls.js chunk failed to load
  }, []);

  const [currentTrack, setCurrentTrack] = useState(null);
  const [isPlaying,    setIsPlaying]    = useState(false);
  /* Between asking for a song and hearing it — the stream is looked up, then
     buffered — which can take a second or two. Shown as a spinner, so a tap
     visibly did something rather than seeming ignored. */
  const [isLoading,    setIsLoading]    = useState(false);
  const [currentTime,  setCurrentTime]  = useState(0);
  const [duration,     setDuration]     = useState(0);
  const [bufferedPct,  setBufferedPct]  = useState(0);
  const [volume,       setVolume]       = useState(0.8);
  const [isMuted,      setIsMuted]      = useState(false);
  const [isMinimized,  setIsMinimized]  = useState(false);
  // True when the current track was restored from a previous visit (localStorage)
  // rather than actively played this session. A restored session's mini player is
  // only shown on /music pages; it becomes a live session once the user plays it.
  const [isRestoredSession, setIsRestoredSession] = useState(false);

  /* The queue, and the order it is played in.
   *
   * Two arrays rather than one shuffled copy: the queue keeps the order the
   * songs were given in, and `order` holds indexes into it. Shuffling rebuilds
   * only the second, so turning shuffle off returns to the album's own order
   * from wherever you are, rather than to a list that has been rearranged
   * under you. */
  const [queue, setQueue] = useState([]);
  /* Where the queue came from — { title, link } — so the song page can say
     "Playing from Workout – Kannada" and list that playlist under the song. */
  const [queueSource, setQueueSource] = useState(null);
  const [queueIndex, setQueueIndex] = useState(-1);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState("off");   // off | all | one

  /* The radio: when a song ends with nothing queued behind it, more in the
     same language are fetched and play on, until the listener says otherwise.
     On by default — a song ending in silence is the thing being fixed. */
  const [autoplay, setAutoplay] = useState(() => {
    try { return localStorage.getItem(AUTOPLAY_PREF) !== 'off'; } catch { return true; }
  });

  /* The audio element's listeners are wired once, so they cannot see state —
     they read these. */
  const queueRef  = useRef([]);
  const orderRef  = useRef([]);
  const posRef    = useRef(-1);
  const repeatRef = useRef("off");
  const shuffleRef = useRef(false);
  const advanceRef = useRef(null);
  /* Consecutive songs that would not resolve. Moving past a dead one is right;
     moving past every one of them in turn, forever, is not — with repeat on,
     a queue nothing in it resolves would circle and ask the server again for
     each, as fast as the requests came back. */
  const failRef = useRef(0);

  const autoplayRef = useRef(true);
  useEffect(() => { autoplayRef.current = autoplay; }, [autoplay]);

  /* Everything played this session, so the radio goes somewhere new rather
     than round the top of the same chart. */
  const playedRef = useRef(new Set());
  /* One refill at a time: `ended` and a failed resolve can both reach for the
     radio at once, and two answers would queue the same songs twice. */
  const radioBusyRef = useRef(false);
  /* The JioSaavn station the radio is following. Seeded from the song playing
     when the queue first runs dry, then asked for more of the same station
     each time, so it keeps moving through similar songs instead of coming
     back to the top of one chart. A new list starts a new station. */
  const stationRef = useRef('');
  // Languages learned while resolving ahead, for songs that did not carry one.
  const langRef = useRef({});
  /* "Play next" picks since the current song started, so several of them play
     in the order they were chosen rather than the last one first. */
  const playNextCountRef = useRef(0);

  /* A stream URL, once resolved, kept for the rest of the session. The next
     song is resolved into here while the current one is still playing, so when
     it ends the switch is a plain `audio.play()` with no fetch in front of it —
     which is the only kind of continuation a phone allows once its screen is
     off. Tokens last hours, far longer than one song, so a value cached a few
     minutes ago is still good. */
  const resolvedRef = useRef({});
  const prefetchRef = useRef(null);
  const prefetchedForRef = useRef(null);
  const warmingTracksRef = useRef(new Set());


  // Ref mirrors currentTrack so event handlers never have stale closures
  const currentTrackRef = useRef(null);
  useEffect(() => { currentTrackRef.current = currentTrack; }, [currentTrack]);

  // ── Restore last session from localStorage on boot ─────────────
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('music_session'));
      if (!saved?.streamUrl || !saved?.id) return;
      const audio = audioRef.current;
      const resumeTime = saved.currentTime || 0;
      if (saved.volume != null) audio.volume = saved.volume;
      // Restore state so mini-player shows the track (music pages only,
      // until the user actually resumes playback)
      setCurrentTrack(saved);
      setIsMinimized(true);
      setIsRestoredSession(true);
      // Load audio but don't play; seek once buffered. Handles both MP3 and
      // HLS sources (a restored token may have expired — that just fails
      // to buffer, the same as any stale stream, and the user can re-open it).
      attachSource(saved.streamUrl, () => {
        audio.currentTime = resumeTime;
        /* It was playing when the page went away (a reload, a back gesture
           that reloaded): carry on. A browser may refuse without a tap; then
           it waits paused, with its queue, for the play button. */
        if (saved.playing) audio.play().catch(() => {});
      });
      /* The queue it was playing from, so the next song still follows. Only
         when it is the queue this song came from. */
      const q = JSON.parse(localStorage.getItem(QUEUE_KEY) || 'null');
      // Where this song sits in it — the saved position may be a song or two
      // behind if the page went away just as one ended.
      const at = q?.tracks?.findIndex((t) => t.id === saved.id) ?? -1;
      if (at >= 0 && q.order?.length) {
        const pos = Math.max(0, q.order.indexOf(at));
        queueRef.current = q.tracks; orderRef.current = q.order; posRef.current = pos;
        setQueue(q.tracks); setQueueIndex(at); setQueueSource(q.source || null);
      }
    } catch (_) {}
  }, []); // eslint-disable-line

  /* The queue survives a reload: saved whenever it, the position or its
     source changes. Streams are left out — their tokens do not outlive the
     hour, and each song asks for its own as it comes up. */
  useEffect(() => {
    try {
      if (!queue.length) return;
      localStorage.setItem(QUEUE_KEY, JSON.stringify({
        tracks: queue.map((t) => { const c = { ...t }; delete c.streamUrl; return c; }),
        order: orderRef.current, pos: posRef.current, source: queueSource,
      }));
    } catch { /* full or private: the queue just will not survive a reload */ }
  }, [queue, queueIndex, queueSource]);

  // ── Wire up native audio events once ──────────────────────────
  useEffect(() => {
    const audio = audioRef.current;

    let lastUiTick = 0, lastPersist = 0;
    const syncBuffered = () => {
      const d = audio.duration;
      if (!Number.isFinite(d) || d <= 0 || !audio.buffered?.length) return;
      const t = audio.currentTime || 0;
      let end = 0;
      for (let i = 0; i < audio.buffered.length; i++) {
        if (audio.buffered.start(i) <= t + 1 && audio.buffered.end(i) > end) {
          end = audio.buffered.end(i);
        }
      }
      if (!end) end = audio.buffered.end(audio.buffered.length - 1);
      setBufferedPct(Math.max(0, Math.min(100, (end / d) * 100)));
    };
    const persist = (t) => {
      try {
        if (audio.src && currentTrackRef.current) {
          localStorage.setItem('music_session', JSON.stringify({
            ...currentTrackRef.current, currentTime: t, volume: audio.volume,
            // Whether to carry on by itself after a reload.
            playing: !audio.paused,
          }));
        }
      } catch (_) {}
    };
    const onTimeUpdate = () => {
      const t = audio.currentTime;
      const now = Date.now();
      /* timeupdate fires four times a second. Backgrounded there is no progress
         bar to move, so re-rendering the whole player each time is pure heat for
         nothing seen — the phone is in a pocket. Skip it there, bar an
         occasional tick to keep the lock-screen scrubber roughly honest;
         onscreen, keep it smooth. */
      if (!document.hidden) {
        setCurrentTime(t);
        syncBuffered();
      } else if (now - lastUiTick > 2000) {
        lastUiTick = now;
        setCurrentTime(t);
      }
      /* Persisting is for surviving a reload, which does not need four
         JSON.stringify-and-write passes a second — every few seconds loses at
         most that much position and saves the rest of the work. */
      if (now - lastPersist > 4000) { lastPersist = now; persist(t); }
    };
    const onLoadedMeta    = () => { setDuration(audio.duration || 0); syncBuffered(); };
    // Playing makes a restored session live again (mini player everywhere).
    // It is also where the next song is lined up — see prefetchNext — once per
    // track, not on every resume.
    const onPlay          = () => {
      setIsPlaying(true); setIsRestoredSession(false);
      const id = currentTrackRef.current?.id;
      if (id && prefetchedForRef.current !== id) {
        prefetchedForRef.current = id;
        prefetchRef.current?.();
      }
    };
    // Keep the last position on pause, so a reload after pausing resumes there
    // rather than up to four seconds back.
    const onPause         = () => { setIsPlaying(false); persist(audio.currentTime); };
    /* Held in a ref because these listeners are wired once and would
       otherwise keep calling the first version of next() forever. */
    const onEnded         = () => {
      setIsPlaying(false); setCurrentTime(0);
      if (advanceRef.current) advanceRef.current();
    };
    const onVolumeChange  = () => { setVolume(audio.volume); setIsMuted(audio.muted); };
    const onWaiting       = () => { if (!audio.paused) setIsLoading(true); };
    const onPlaying       = () => setIsLoading(false);

    audio.addEventListener('timeupdate',    onTimeUpdate);
    audio.addEventListener('loadedmetadata',onLoadedMeta);
    audio.addEventListener('durationchange',onLoadedMeta);
    audio.addEventListener('progress',      syncBuffered);
    audio.addEventListener('play',          onPlay);
    audio.addEventListener('pause',         onPause);
    audio.addEventListener('ended',         onEnded);
    audio.addEventListener('volumechange',  onVolumeChange);
    audio.addEventListener('waiting',       onWaiting);
    audio.addEventListener('playing',       onPlaying);
    audio.addEventListener('error',         onPlaying);

    return () => {
      audio.removeEventListener('timeupdate',    onTimeUpdate);
      audio.removeEventListener('loadedmetadata',onLoadedMeta);
      audio.removeEventListener('durationchange',onLoadedMeta);
      audio.removeEventListener('progress',      syncBuffered);
      audio.removeEventListener('play',          onPlay);
      audio.removeEventListener('pause',         onPause);
      audio.removeEventListener('ended',         onEnded);
      audio.removeEventListener('waiting',       onWaiting);
      audio.removeEventListener('playing',       onPlaying);
      audio.removeEventListener('error',         onPlaying);
      audio.removeEventListener('volumechange',  onVolumeChange);
    };
  }, []);

  // ── Load a new track and auto-play ────────────────────────────
  /* `minimized` decides whether anything is left on screen.
   *
   * This was written for the track page, which draws a full player of its own,
   * so it always expanded. A song started from a card or a playlist plays on
   * the music page, where nothing draws one — so the audio ran with no player
   * visible anywhere and no way to pause it. Those paths ask for the mini
   * player; the track page still asks for the full one. */
  const loadTrack = useCallback(async (trackInfo, { minimized = false } = {}) => {
    const audio = audioRef.current;

    // Reset UI state immediately
    setCurrentTrack(trackInfo);
    setCurrentTime(0);
    setDuration(0);
    setBufferedPct(0);
    setIsPlaying(false);
    setIsLoading(true);
    setIsMinimized(minimized);
    setIsRestoredSession(false);

    // Auto-play once enough data is buffered
    const tryPlay = () => {
      audio.play().catch(err => {
        setIsLoading(false);
        console.warn('[MusicPlayer] Autoplay blocked:', err);
      });
    };

    audio.pause();

    /* A song from a playlist arrives with an id and no stream, because none is
       stored — a saved URL carries a token that dies within hours, so it is
       asked for at the moment of playing instead. A track opened directly
       already has one and skips this entirely.
     
       If the answer is no, the queue moves on rather than stopping: one
       unavailable song should not end the listening. */
    if (trackInfo?.id) playedRef.current.add(trackInfo.id);
    playNextCountRef.current = 0;

    let src = trackInfo.streamUrl;
    if (!src && trackInfo.id && resolvedRef.current[trackInfo.id]) {
      // Prefetched while the previous song played — no fetch, so playback
      // continues the instant the last one ended, screen on or off.
      src = resolvedRef.current[trackInfo.id];
      const lang = langRef.current[trackInfo.id];
      setCurrentTrack((t) => (t && t.id === trackInfo.id
        ? { ...t, streamUrl: src, language: t.language || lang || '' } : t));
    }
    if (!src && trackInfo.id) {
      const wanted = trackInfo.id;
      try {
        const { streamUrl, metadata } = await resolveStream(wanted);
        // Another song may have been chosen while this was in flight.
        if (currentTrackRef.current?.id !== wanted) return;
        resolvedRef.current[wanted] = streamUrl;
        src = streamUrl;
        setCurrentTrack((t) => (t && t.id === wanted
          ? { ...t, streamUrl,
              poster: t.poster || metadata.cover_image || null,
              // What the radio picks its next songs by.
              language: t.language || metadata.language || '' }
          : t));
      } catch (e) {
        console.warn('[MusicPlayer] could not resolve', wanted, e.message);
        failRef.current += 1;
        /* One pass and no further: once every song in the queue has been tried
           there is nothing left to move on to, and going round again only
           repeats the same requests. A single track gets one attempt. */
        const limit = Math.max(1, queueRef.current.length);
        if (failRef.current < limit && advanceRef.current) advanceRef.current();
        else { audioRef.current.pause(); setIsLoading(false); }
        return;
      }
    }
    if (!src) { setIsLoading(false); return; }

    // Something played, so the run of failures is over.
    failRef.current = 0;

    // Load new source (MP3 via native <audio>, HLS via hls.js) and auto-play.
    attachSource(src, tryPlay);
  }, [attachSource]);

  /* Shuffled once per queue, not per song: a fresh order each time would let
     the same track come round twice in a row and never reach others. Fisher
     Yates, with the song playing now pinned to the front so shuffling does not
     interrupt it. */
  const buildOrder = useCallback((len, keepFirst, shuffled) => {
    const idx = Array.from({ length: len }, (_, i) => i);
    if (!shuffled) return idx;
    for (let i = len - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [idx[i], idx[j]] = [idx[j], idx[i]];
    }
    if (keepFirst >= 0) {
      const at = idx.indexOf(keepFirst);
      if (at > 0) { idx.splice(at, 1); idx.unshift(keepFirst); }
    }
    return idx;
  }, []);

  const playQueue = useCallback((tracks, startIndex = 0, source = null) => {
    if (!Array.isArray(tracks) || !tracks.length) return;
    failRef.current = 0;
    setQueueSource(source);
    // Choosing a list to play starts the history over: what was heard before
    // it should not decide what the radio plays after it.
    playedRef.current = new Set();
    stationRef.current = '';
    const order = buildOrder(tracks.length, startIndex, shuffleRef.current);
    const pos = Math.max(0, order.indexOf(startIndex));
    setQueue(tracks); queueRef.current = tracks;
    orderRef.current = order;
    posRef.current = pos; setQueueIndex(order[pos]);
    loadTrack(tracks[order[pos]], { minimized: true });
  }, [buildOrder, loadTrack]);

  /* More songs to follow this one: same language, chart order, nothing already
     heard. Appended to the queue rather than replacing it, so whatever was
     playing keeps its place and its history.

     A song played on its own has no queue at all, so one is started here with
     it at the front — which is what makes a single track picked out of search
     carry on into a session rather than ending in silence.

     Returns whether there is now something to move on to. */
  const extendRadio = useCallback(async () => {
    if (!autoplayRef.current || radioBusyRef.current) return false;
    const seed = currentTrackRef.current;
    if (!seed?.id) return false;
    // A live station has no "songs like it"; the station list is the queue.
    if (seed.live) return false;

    radioBusyRef.current = true;
    try {
      // Heard already, or already waiting in the queue.
      const skip = () => [...playedRef.current, ...queueRef.current.map((t) => t.id)];
      let more = [];
      /* Songs like this one, from JioSaavn's own radio. A batch that is all
         repeats is asked once more before giving up on the station. */
      try {
        for (let tries = 0; tries < 2 && more.length < 3; tries++) {
          const sim = await fetchSimilar(seed.id, stationRef.current, skip());
          stationRef.current = sim.stationid || stationRef.current;
          more = sim.songs;
        }
      } catch (e) {
        console.warn('[MusicPlayer] song radio unavailable, using the charts:', e.message);
        stationRef.current = '';
      }
      if (!more.length) more = await fetchRadio(seed.language || langRef.current[seed.id], skip());
      if (!more.length) {
        /* Every chart we can reach has been heard. The listener has not asked
           to stop, so start the history over and go round again rather than
           going quiet — minus the song playing now, which must not repeat
           straight into itself. */
        playedRef.current = new Set([seed.id]);
        more = await fetchRadio(seed.language, [seed.id]);
        if (!more.length) return false;
      }

      const hadQueue = queueRef.current.length > 0 && orderRef.current.length > 0;
      const base = hadQueue ? queueRef.current : [seed];
      const tracks = [...base, ...more];
      const added = Array.from({ length: more.length }, (_, i) => base.length + i);
      if (shuffleRef.current) {
        for (let i = added.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [added[i], added[j]] = [added[j], added[i]];
        }
      }

      setQueue(tracks);
      queueRef.current = tracks;
      // A queue that already existed keeps its order and its position; a single
      // song becomes position 0 of a new one.
      orderRef.current = hadQueue ? [...orderRef.current, ...added] : [0, ...added];
      if (!hadQueue) { posRef.current = 0; setQueueIndex(0); }
      return true;
    } catch (e) {
      console.warn('[MusicPlayer] radio could not extend:', e.message);
      return false;
    } finally {
      radioBusyRef.current = false;
    }
  }, []);

  /* Get the next song ready before this one ends.
   *
   * Two things stand between a song ending and the next being heard: the radio
   * may need refilling (a fetch), and the next track's stream has to be
   * resolved (another fetch). Done at the moment of ending, that pair of round
   * trips is a gap — and a backgrounded phone treats a gap in playback as the
   * end of it, and will not let script start audio again. Done here, while the
   * current song still has minutes to run, the gap is gone: when it ends the
   * next stream is already in hand and playing it is a single synchronous call.
   *
   * Cheap to call often — it does nothing once the next song is resolved. */
  const prefetchNext = useCallback(async () => {
    if (repeatRef.current === "one") return;

    // Make sure there is a next song at all; extend the station if not.
    if (posRef.current + 1 >= orderRef.current.length) {
      await extendRadio();
    }
    const order = orderRef.current, tracks = queueRef.current;
    const nextPos = posRef.current + 1;
    if (nextPos >= order.length) return;

    const nextTrack = tracks[order[nextPos]];
    const id = nextTrack?.id;
    if (nextTrack?.streamUrl) {
      warmSongHead(nextTrack.streamUrl);
      return;
    }
    if (!id) return;
    if (resolvedRef.current[id]) {
      warmSongHead(resolvedRef.current[id]);
      return;
    }

    try {
      const { streamUrl, metadata } = await resolveStream(id);
      resolvedRef.current[id] = streamUrl;
      if (metadata?.language) langRef.current[id] = metadata.language;
      warmSongHead(streamUrl);
    } catch {
      // It will be tried again the ordinary way when it reaches the front.
    }
  }, [extendRadio]);
  useEffect(() => { prefetchRef.current = prefetchNext; }, [prefetchNext]);

  // Pre-warm a song's opening audio chunk on hover/touch/focus before Play is clicked.
  const warmTrack = useCallback(async (track) => {
    if (!track || track.live) return;
    if (track.streamUrl) { warmSongHead(track.streamUrl); return; }
    const id = track.id;
    if (!id) return;
    if (resolvedRef.current[id]) { warmSongHead(resolvedRef.current[id]); return; }
    if (warmingTracksRef.current.has(id)) return;
    if (warmingTracksRef.current.size >= 150) warmingTracksRef.current.clear();
    warmingTracksRef.current.add(id);
    try {
      const { streamUrl, metadata } = await resolveStream(id);
      resolvedRef.current[id] = streamUrl;
      if (metadata?.language) langRef.current[id] = metadata.language;
      warmSongHead(streamUrl);
    } catch {
      warmingTracksRef.current.delete(id);
    }
  }, []);

  /* step(+1) at the end of the queue stops unless repeat says otherwise;
     step(-1) within the first few seconds of a song goes back, otherwise it
     restarts the one playing — the behaviour every music app has. */
  const step = useCallback(async (delta) => {
    if (delta > 0 && repeatRef.current === "one") {
      audioRef.current.currentTime = 0;
      audioRef.current.play().catch(() => {});
      return;
    }

    /* Running past the end is where the radio comes in — and so is a song
       playing on its own, which reaches here with no queue behind it at all.
       Only forwards: stepping back off the front is not a reason to fetch. */
    if (delta > 0
        && repeatRef.current !== "all"
        && posRef.current + delta >= orderRef.current.length) {
      if (!(await extendRadio())) { audioRef.current.pause(); return; }
    }

    const tracks = queueRef.current, order = orderRef.current;
    if (!tracks.length || !order.length) return;

    let pos = posRef.current + delta;
    if (pos >= order.length) {
      if (repeatRef.current !== "all") { audioRef.current.pause(); return; }
      pos = 0;
    }
    if (pos < 0) {
      if (repeatRef.current !== "all") { audioRef.current.currentTime = 0; return; }
      pos = order.length - 1;
    }
    posRef.current = pos;
    setQueueIndex(order[pos]);
    loadTrack(tracks[order[pos]], { minimized: true });
  }, [loadTrack, extendRadio]);

  const next = useCallback(() => step(1), [step]);
  /* Play a particular song of the queue — tapped in the list on the song
     page — keeping the queue, its order and its source. */
  const jumpTo = useCallback((queueIdx) => {
    const order = orderRef.current, tracks = queueRef.current;
    const pos = order.indexOf(queueIdx);
    if (pos < 0 || !tracks[queueIdx]) return;
    posRef.current = pos; setQueueIndex(queueIdx);
    loadTrack(tracks[queueIdx], { minimized: false });
  }, [loadTrack]);

  /* Put a song in the queue: right after the one playing ("Play next"), or at
     the end. With nothing playing, playing it is what was meant. A song
     playing on its own becomes the start of a queue. */
  const enqueue = useCallback((track, { atEnd = false } = {}) => {
    if (!track?.id) return;
    const current = currentTrackRef.current;
    if (!current) { playQueue([track], 0); return; }
    const hasQueue = queueRef.current.length > 0 && orderRef.current.length > 0;
    const tracks = hasQueue ? queueRef.current : [current];
    const order = hasQueue ? [...orderRef.current] : [0];
    const pos = hasQueue ? posRef.current : 0;
    const added = [...tracks, track];
    const idx = added.length - 1;
    if (atEnd) order.push(idx);
    else {
      order.splice(pos + 1 + playNextCountRef.current, 0, idx);
      playNextCountRef.current += 1;
    }
    setQueue(added); queueRef.current = added;
    orderRef.current = order;
    if (!hasQueue) { posRef.current = 0; setQueueIndex(0); }
    // Have the new next song ready, as the radio's would be.
    prefetchRef.current?.();
  }, [playQueue]);
  const playNext = useCallback((track) => enqueue(track), [enqueue]);
  /* A station's first songs, and the station itself: when they run out the
     radio asks the same station for more rather than starting its own. */
  const playStation = useCallback((tracks, stationid, source = null) => {
    playQueue(tracks, 0, source);
    stationRef.current = stationid || '';
  }, [playQueue]);
  const addToQueue = useCallback((track) => enqueue(track, { atEnd: true }), [enqueue]);
  const previous = useCallback(() => {
    if (audioRef.current.currentTime > 4) { audioRef.current.currentTime = 0; return; }
    step(-1);
  }, [step]);

  /* The one control the radio needs: it runs until it is told not to. The
     choice is remembered, since it is about how someone likes to listen rather
     than about this song. */
  const toggleAutoplay = useCallback(() => {
    setAutoplay((on) => {
      try { localStorage.setItem(AUTOPLAY_PREF, on ? 'off' : 'on'); } catch { /* not remembered */ }
      return !on;
    });
  }, []);

  const toggleShuffle = useCallback(() => {
    setShuffle((on) => {
      const now = !on;
      shuffleRef.current = now;
      const tracks = queueRef.current;
      if (tracks.length) {
        const playing = orderRef.current[posRef.current];
        orderRef.current = buildOrder(tracks.length, playing, now);
        posRef.current = Math.max(0, orderRef.current.indexOf(playing));
      }
      return now;
    });
  }, [buildOrder]);

  const cycleRepeat = useCallback(() => {
    setRepeat((r) => {
      const nextMode = r === "off" ? "all" : r === "all" ? "one" : "off";
      repeatRef.current = nextMode;
      return nextMode;
    });
  }, []);

  useEffect(() => { advanceRef.current = next; }, [next]);

  /* What the phone shows while the screen is off.
   *
   * Without this the lock screen falls back to the tab: our logo and whatever
   * the page is called, which tells nobody what is playing. Given the metadata
   * it shows the song, the artist and the cover art instead, the way a music
   * app does — and its buttons drive the queue rather than only the audio
   * element, so skip moves to the next song instead of doing nothing. */
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    if (!currentTrack) { navigator.mediaSession.metadata = null; return; }

    const art = currentTrack.poster;
    navigator.mediaSession.metadata = new window.MediaMetadata({
      title: currentTrack.title || "Unknown track",
      artist: currentTrack.artist || "",
      album: currentTrack.album || "AnchorHD",
      /* Several sizes because each platform picks its own, and one that has
         to be scaled up looks like a thumbnail on a lock screen. They are the
         same file — the CDN serves whatever it has — so this costs nothing. */
      artwork: art ? [96, 128, 192, 256, 384, 512].map((px) => ({
        src: art, sizes: `${px}x${px}`, type: "image/jpeg",
      })) : [],
    });
  }, [currentTrack]);

  /* The buttons on the lock screen and in the notification. Set once the
     handlers exist; passing null to one removes it, which is how the platform
     knows to grey it out rather than show a control that does nothing.

     Skip-10-seconds is deliberately left off. A phone has room for one pair
     either side of play, and given both it shows the ±10s pair (iOS always
     does), so the lock screen offered no way to change song. Without them it
     shows previous and next, like a music app. The scrubber still seeks. */
  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    const audio = audioRef.current;
    const set = (action, fn) => { try { ms.setActionHandler(action, fn); } catch { /* unsupported here */ } };

    set("play",  () => audio.play().catch(() => {}));
    set("pause", () => audio.pause());
    set("nexttrack",     () => next());
    set("previoustrack", () => previous());
    set("seekbackward", null);
    set("seekforward",  null);
    set("seekto", (d) => { if (d?.seekTime != null) audio.currentTime = d.seekTime; });
    set("stop", () => { audio.pause(); audio.currentTime = 0; });

    return () => {
      ["play","pause","nexttrack","previoustrack","seekbackward","seekforward","seekto","stop"]
        .forEach((a) => set(a, null));
    };
  }, [next, previous]);

  /* Keeps the scrubber on the lock screen honest. Without it the bar sits at
     zero and never moves, whatever the audio is doing. */
  useEffect(() => {
    if (!("mediaSession" in navigator) || !navigator.mediaSession.setPositionState) return;
    if (!duration || !isFinite(duration)) return;
    try {
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate: audioRef.current.playbackRate || 1,
        position: Math.min(currentTime, duration),
      });
    } catch { /* some builds reject a position past duration mid-seek */ }
  }, [currentTime, duration]);

  useEffect(() => {
    if ("mediaSession" in navigator) {
      navigator.mediaSession.playbackState = isPlaying ? "playing" : "paused";
    }
    const bridge = typeof window !== "undefined" ? window.AnchorNative : null;
    if (bridge?.syncMedia) {
      if (!currentTrack) {
        bridge.syncMedia(false, false, "", "", "", true);
      } else {
        bridge.syncMedia(
          true,
          Boolean(isPlaying),
          String(currentTrack.title || "1AnchorMovies Music"),
          String(currentTrack.artist || currentTrack.album || "Music"),
          String(currentTrack.poster || ""),
          true,
        );
      }
    }
  }, [isPlaying, currentTrack]);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    window.__anchorMediaAction = (cmd) => {
      const audio = audioRef.current;
      if (!audio) return;
      if (cmd === "play") audio.play().catch(() => {});
      else if (cmd === "pause") audio.pause();
      else if (cmd === "next") next();
      else if (cmd === "prev") previous();
    };
    return () => {
      if (window.__anchorMediaAction) delete window.__anchorMediaAction;
    };
  }, [next, previous]);

  // ── Toggle play / pause ───────────────────────────────────────
  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio.src && !hlsRef.current) return;
    if (audio.paused) {
      audio.play().catch(() => {
        // If an HLS stream stalled into a media error, recover then retry once
        // so a paused-and-stuck track can resume from the play button.
        if (hlsRef.current) {
          try { hlsRef.current.recoverMediaError(); } catch (_) {}
          audio.play().catch(() => {});
        }
      });
    } else {
      audio.pause();
    }
  }, []);

  // ── Seek ──────────────────────────────────────────────────────
  const seekTo = useCallback((t) => {
    const audio = audioRef.current;
    if (!audio.src) return;
    audio.currentTime = t;
    setCurrentTime(t);
  }, []);

  // ── Volume / mute ─────────────────────────────────────────────
  const changeVolume = useCallback((v) => {
    audioRef.current.volume = v;
  }, []);

  const toggleMute = useCallback(() => {
    audioRef.current.muted = !audioRef.current.muted;
  }, []);

  // ── Minimize / expand / close ─────────────────────────────────
  const minimize = useCallback(() => setIsMinimized(true),  []);
  const restore  = useCallback(() => setIsMinimized(false), []);

  const close = useCallback(() => {
    clearStallWatchdog();
    if (hlsRef.current) {
      try { hlsRef.current.destroy(); } catch (_) {}
      hlsRef.current = null;
    }
    audioRef.current.pause();
    audioRef.current.src = '';
    setCurrentTrack(null);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setBufferedPct(0);
    setIsMinimized(false);
    setIsRestoredSession(false);
    // User dismissed the player — forget the saved session so it does not
    // reappear on the next reload or visit.
    try { localStorage.removeItem('music_session'); } catch (_) {}
  }, []);

  const [trackCache, setTrackCache] = useState({});

  const updateTrackCache = useCallback((trackId, data) => {
    setTrackCache(prev => ({
      ...prev,
      [trackId]: {
        ...(prev[trackId] || {}),
        ...data
      }
    }));
  }, []);

  // Atomic per-singer update — safe for concurrent fetches, never clobbers siblings
  const addArtistRec = useCallback((trackId, singer, songs) => {
    setTrackCache(prev => ({
      ...prev,
      [trackId]: {
        ...(prev[trackId] || {}),
        artistRecs: {
          ...(prev[trackId]?.artistRecs || {}),
          [singer]: songs,
        }
      }
    }));
  }, []);

  const value = {
    currentTrack,
    isPlaying,
    isLoading,
    currentTime,
    setCurrentTime,
    duration,
    bufferedPct,
    volume,
    isMuted,
    isMinimized, setIsMinimized,
    isRestoredSession,
    audioRef,

    // ── Queue, shuffle and repeat ──
    queue, queueIndex, shuffle, repeat,
    playQueue, next, previous, toggleShuffle, cycleRepeat,
    /* Queue a song right after the one playing, or at the end. */
    playNext, addToQueue, playStation, jumpTo,
    /* { title, link } of the list the queue came from, or null. */
    queueSource,
    /* The radio: keeps songs coming in the same language once the queue runs
       dry, until this is turned off. */
    autoplay, toggleAutoplay,
    /* The song playing now, as an index into the queue, so a list can mark it
       without comparing objects. -1 when what is playing did not come from
       one — a single track opened on its own. */
    trackCache,
    updateTrackCache,
    addArtistRec,
    loadTrack,
    warmTrack,
    togglePlay,
    seekTo,
    changeVolume,
    toggleMute,
    minimize,
    restore,
    close,
  };

  return (
    <MusicPlayerContext.Provider value={value}>
      {children}
    </MusicPlayerContext.Provider>
  );
}
