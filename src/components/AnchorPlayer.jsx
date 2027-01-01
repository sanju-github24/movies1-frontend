import React, { useCallback, useEffect, useRef, useState } from "react";
import { Play, Pause, Volume2, VolumeX, Maximize, Minimize, Loader2, Check, Languages, ArrowLeft, MonitorPlay, RotateCcw, RotateCw, SlidersHorizontal, ChevronDown, Captions, PictureInPicture2, Cast, Users, Smile, Tv, ClipboardList } from "lucide-react";
import { useLiveState, formatLiveDelay, getLiveEdgeTarget, NO_DVR_RESUME_JUMP_SEC, STALL_AUTO_SWITCH_SEC, LIVE_PAUSE_STOP_LOAD_SEC } from "../utils/useLiveState";
import { useLiveScoreTicker } from "../utils/liveScore";
import { getLanguageName } from "../utils/audioLabels";
import { computeCatchUpRate } from "../utils/livePlayerHelpers";
import ReactionLayer from "./party/ReactionLayer";
import ReactionPicker from "./party/ReactionPicker";
import { SPORTS_REACTION_IDS } from "./party/reactionCatalog";
import PlayerWatermark from "./PlayerWatermark";

/* AnchorHD's own live player.
 *
 * Plays a source descriptor from utils/liveSources: HLS through hls.js, DASH
 * with ClearKey through Shaka. Everything unusual in here is ported from
 * player.html, where each was learned the hard way — see the notes.
 *
 * The libraries are loaded when something plays, not with the page: together
 * they are most of a megabyte, and most visitors to a sports page never press
 * play. */

const PROXY_EXTRAS = (p) =>
  (p.cookie ? "&cookie=" + encodeURIComponent(p.cookie) : "") +
  (p.ref ? "&ref=" + encodeURIComponent(p.ref) : "") +
  (p.ua ? "&ua=" + encodeURIComponent(p.ua) : "") +
  (p.noref ? "&noref=1" : "");

const viaProxy = (p, url) => p.base + "?url=" + encodeURIComponent(url) + PROXY_EXTRAS(p);

/* How close counts as live. Measured against the true edge, a stream sitting
   exactly where its engine wants it is still several seconds back — about
   eight for HLS — and calling that "behind" would light GO LIVE on a stream
   doing nothing wrong. */
const LIVE_THRESH = 15;

/* One rung per picture height. A stream often offers the same height at two
   bitrates, and a menu listing "720p" twice asks the viewer to choose between
   things they cannot tell apart — so the better of each is kept. */
function rungs(items) {
  const byH = new Map();
  items.forEach((it) => {
    if (!it.height) return;
    const had = byH.get(it.height);
    if (!had || it.bitrate > had.bitrate) byH.set(it.height, it);
  });
  return [...byH.values()].sort((a, b) => b.height - a.height);
}

/* A menu opens upward from the control bar, and on a phone the whole player
   is about two hundred pixels tall — a list of five languages would run off
   its top and be cut by the frame. Held to the room there is, and scrolled. */
const MENU_MAX = "min(18rem, calc(56.25vw - 4.5rem), calc(100dvh - 9rem))";

const qLabel = (h) => (h >= 2160 ? "4K" : `${h}p`);

/* Every load gets this long and this many tries. The proxy, when the public
   address it was using dies, searches the pool for another before it answers,
   and that search takes seconds — a timeout tuned for a CDN would give up on
   a segment that was about to arrive. */
const LOAD_POLICY = (maxLoadTimeMs) => ({
  default: {
    maxTimeToFirstByteMs: maxLoadTimeMs,
    maxLoadTimeMs,
    timeoutRetry: { maxNumRetry: 4, retryDelayMs: 0, maxRetryDelayMs: 0 },
    errorRetry: { maxNumRetry: 6, retryDelayMs: 1000, maxRetryDelayMs: 8000 },
  },
});

/* After hls.js has spent its own retries, the stream is kicked this many more
   times, further apart each time, before the viewer is told it has stopped. */
const REVIVES = 5;

/* A stream read through the proxy is not the same stream read from its CDN,
   and tuning for the CDN is what makes the proxied ones late and stuttery.
   Measured against the Mumbai function: a quarter to half a second added to
   every single request, and an exit whose throughput sits around what a
   1080p live feed needs — so the defaults, which chase the live edge two
   segments back and let ABR climb to the top rung, leave it with nothing in
   hand and it spends the match rebuffering.
 *
 * Proxied, it is told to do the opposite: start on the lowest rung so the
 * picture appears at once, climb only when the bandwidth is really there, and
 * keep a deeper buffer further from the edge. The cost is a few more seconds
 * behind live. The gain is that it plays.  */
const buildLiveHlsTuning = ({ proxied = false, smallOrTv = false } = {}) => ({
  lowLatencyMode: false,
  liveSyncDuration: 6,
  liveMaxLatencyDuration: 14,
  liveDurationInfinity: true,
  maxLiveSyncPlaybackRate: 1.05,
  maxBufferLength: proxied ? 30 : 24,
  maxMaxBufferLength: 36,
  backBufferLength: smallOrTv ? 20 : 60,
  startLevel: proxied ? 0 : -1,
  ...(proxied ? {
    abrEwmaDefaultEstimate: 2_000_000,
    abrBandWidthFactor: 0.8,
    abrBandWidthUpFactor: 0.6,
    nudgeMaxRetry: 8,
  } : {}),
});

export default function AnchorPlayer({
  source, title, poster, onPlaying, onError, onStall, onHealthChange, onAutoSwitchTrigger,
  languages, lang, onLanguage, standby = false,
  onBack, note = "", switchPill = "", topExtra = null, autoFull = false,
  isLive = true, isSports = false, matchContext = "", autoSwitch = true, onToggleAutoSwitch, chipFocused = false,
  overlayOpen = false, onOpenMoreLive, hasMoreLive = true,
  partyActive = false, isPartyHost = false, isPartyGuest = false, partyRoomState = null,
  onPartyAction, onOpenWatchTogether, currentUserId = "",
  reactionSprites = [], onRemoveReactionSprite, reactionPickerOpen = false, onToggleReactionPicker,
  reactionCoolingDown = false, onPickReaction,
  showWatermark = true, watermarkPosition = "top-right", watermarkSrc = "/brand/watermark.svg",
  watermarkOpacity = 0.45, watermarkTopOffset = "18%",
  hasScorecard = false, scorecardOpen = false, onToggleScorecard = null,
}) {
  const wrap = useRef(null);
  const vid = useRef(null);
  const engine = useRef(null);            // { kind, inst }
  const trackRef = useRef(null);
  const goLiveBtnRef = useRef(null);
  const seekHoldRef = useRef({ dir: 0, count: 0, lastAt: 0 });
  const pausedAtMsRef = useRef(0);
  const lastManualSeekAtRef = useRef(0);
  const toastTimerRef = useRef(null);
  const firstFrameRef = useRef(false);
  const wasStalledRef = useRef(false);
  const loadStoppedRef = useRef(false);
  const isPartyGuestRef = useRef(false);
  const [tvHidden, setTvHidden] = useState(false);
  const onHealthRef = useRef(onHealthChange);
  onHealthRef.current = onHealthChange;
  const onAutoSwitchRef = useRef(onAutoSwitchTrigger);
  onAutoSwitchRef.current = onAutoSwitchTrigger;
  const [state, setState] = useState("loading");   // loading | playing | reconnecting | error
  const [err, setErr] = useState("");
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [volOpen, setVolOpen] = useState(false);
  const [full, setFull] = useState(false);
  const [canPiP, setCanPiP] = useState(false);
  const [isPiP, setIsPiP] = useState(false);
  const [castMode, setCastMode] = useState(null);
  const [engineAudioTracks, setEngineAudioTracks] = useState([]);
  const [activeAudioKey, setActiveAudioKey] = useState("");
  const [textTracks, setTextTracks] = useState([]);
  const [activeTextKey, setActiveTextKey] = useState("off");
  const [engineIsLive, setEngineIsLive] = useState(isLive ? null : false);
  const [playlistEnded, setPlaylistEnded] = useState(false);
  const [toastMsg, setToastMsg] = useState("");
  const [dragFrac, setDragFrac] = useState(null);
  const [hoverFrac, setHoverFrac] = useState(null);
  const [showBuffering, setShowBuffering] = useState(false);
  const [chrome, setChrome] = useState(true);
  const bufferingTimerRef = useRef(null);
  const [levels, setLevels] = useState([]);      // [{ ref, height, bitrate }]
  const [choice, setChoice] = useState("auto");  // "auto" or a height
  const [playingH, setPlayingH] = useState(0);   // what Auto has actually picked
  const [qOpen, setQOpen] = useState(false);
  const [lOpen, setLOpen] = useState(false);
  const [cOpen, setCOpen] = useState(false);
  const [sOpen, setSOpen] = useState(false);
  const hideTimer = useRef(null);
  const menuOpen = useRef(false);
  const volTimerRef = useRef(null);
  const wakeLockRef = useRef(null);
  isPartyGuestRef.current = Boolean(partyActive && isPartyGuest);
  const partyHostEmitRef = useRef(null);
  partyHostEmitRef.current = (partyActive && isPartyHost && !standby && typeof onPartyAction === "function")
    ? onPartyAction
    : null;
  const audioPrefKey = `anchor_live_audio:${String(title || source?.title || "live").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 60)}`;
  useEffect(() => {
    menuOpen.current = qOpen || lOpen || cOpen || sOpen || volOpen || chipFocused;
    if (qOpen || lOpen || cOpen || sOpen || volOpen || chipFocused) setChrome(true);
  }, [qOpen, lOpen, cOpen, sOpen, volOpen, chipFocused]);
  useEffect(() => () => clearTimeout(volTimerRef.current), []);

  const showToast = useCallback((msg) => {
    setToastMsg(msg);
    clearTimeout(toastTimerRef.current);
    if (msg) toastTimerRef.current = setTimeout(() => setToastMsg(""), 2600);
  }, []);
  useEffect(() => () => clearTimeout(toastTimerRef.current), []);

  const live = useLiveState(vid, engine, {
    engineIsLive: isLive ? engineIsLive : false,
    playlistEnded,
    stalled: state === "reconnecting",
  });

  const fail = useCallback((msg) => {
    setErr(msg); setState("error");
    onHealthRef.current?.("red", msg);
    if (onError) onError(msg);
  }, [onError]);

  /* Given up on this copy of the stream. A caller that can look it up again
     — with a fresh token, through a fresh proxy — is asked to; only one that
     cannot shows the error. */
  const onStallRef = useRef(onStall);
  useEffect(() => { onStallRef.current = onStall; }, [onStall]);
  const giveUp = useCallback((msg) => {
    onHealthRef.current?.("red", msg);
    if (onStallRef.current) onStallRef.current(msg);
    else fail(msg);
  }, [fail]);

  /* A standby player is loading a stream the viewer has not switched to yet,
     behind the one they are watching. It stays silent until it takes over. */
  useEffect(() => {
    const v = vid.current;
    if (v) v.muted = standby;
  }, [standby]);

  /* ── attach ─────────────────────────────────────────────────────────── */
  useEffect(() => {
    if (!source?.url) return;
    let dead = false;
    const v = vid.current;
    firstFrameRef.current = false;
    clearTimeout(bufferingTimerRef.current);
    setShowBuffering(false);
    setState("loading"); setErr(""); setEngineIsLive(isLive ? null : false); setPlaylistEnded(false);
    setLevels([]); setChoice("auto"); setPlayingH(0);
    setEngineAudioTracks([]); setActiveAudioKey(""); setTextTracks([]); setActiveTextKey("off");
    setQOpen(false); setLOpen(false); setCOpen(false); setSOpen(false);

    const teardown = () => {
      const e = engine.current;
      engine.current = null;
      try { if (e?.kind === "hls") e.inst.destroy(); } catch { /* already gone */ }
      try { if (e?.kind === "dash") e.inst.destroy(); } catch { /* already gone */ }
      try { v.removeAttribute("src"); v.load(); } catch { /* nothing loaded */ }
    };

    (async () => {
      try {
        if (source.kind === "hls") {
          const { default: Hls } = await import("hls.js");
          if (dead) return;
          /* An HLS playlist through the proxy is rewritten line by line on the
             way out, so its segments already point back at the proxy with the
             headers attached. Only the first URL needs building here. */
          const url = source.proxy ? viaProxy(source.proxy, source.url) : source.url;

          if (Hls.isSupported()) {
            const smallOrTv = (typeof window !== "undefined" && Math.min(window.innerWidth, window.innerHeight) <= 820)
              || (typeof document !== "undefined" && document.documentElement.classList.contains("is-tv"));
            const hls = new Hls({
              enableWorker: true,
              ...buildLiveHlsTuning({ proxied: Boolean(source.proxy), smallOrTv }),
              fragLoadPolicy: LOAD_POLICY(25000),
              playlistLoadPolicy: LOAD_POLICY(20000),
              manifestLoadPolicy: LOAD_POLICY(25000),
            });
            engine.current = { kind: "hls", inst: hls };

            /* A fatal network error on a live stream is almost always one
               slow or missed segment through the proxy, not the end of it —
               and the picture keeps playing from the buffer meanwhile. So,
               like a bare hls.js player, we reload immediately and quietly;
               "Reconnecting" is shown only if nothing recovers for a few
               seconds, and only then does it count toward giving up. A blip
               never flashes the overlay. */
            let revives = 0, graceTimer = null;
            const recovered = () => {
              clearTimeout(graceTimer); graceTimer = null;
              if (revives) revives = 0;
              setState((s) => (s === "reconnecting" ? "playing" : s));
            };
            hls.on(Hls.Events.FRAG_LOADED, recovered);
            hls.on(Hls.Events.LEVEL_LOADED, (_e, data) => {
              clearTimeout(graceTimer); graceTimer = null;
              if (data?.details) {
                if (typeof data.details.live === "boolean") setEngineIsLive(data.details.live);
                if (data.details.live && Number(data.details.partTarget) > 0 && hls.config) {
                  hls.config.lowLatencyMode = true;
                }
                if (!data.details.live && data.details.endList) setPlaylistEnded(true);
              }
            });
            hls.on(Hls.Events.DESTROYING, () => clearTimeout(graceTimer));
            hls.on(Hls.Events.ERROR, (_e, data) => {
              if (!data.fatal) return;
              if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
                // Recover now, without changing what's on screen.
                try { if (hls.levels?.length) hls.startLoad(); else hls.loadSource(url); } catch { /* destroyed */ }
                if (graceTimer) return;                 // already waiting out this outage
                graceTimer = setTimeout(() => {
                  if (dead) return;
                  graceTimer = null;
                  setState("reconnecting");             // still nothing after the grace — now say so
                  revives += 1;
                  if (revives >= REVIVES) {
                    giveUp("The stream stopped answering — its token may have expired, or the proxy could not reach it.");
                    return;
                  }
                  try { if (hls.levels?.length) hls.startLoad(); else hls.loadSource(url); } catch { /* destroyed */ }
                }, 5000);
              } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
                try { hls.recoverMediaError(); } catch { fail("This stream could not be decoded."); }
              } else {
                fail("This stream could not be played.");
              }
            });
            const syncHlsTracks = () => {
              const atr = (hls.audioTracks || []).map((t, i) => ({
                key: `hls:${i}`,
                ref: i,
                code: String(t.lang || "").toLowerCase() || `t${i}`,
                label: getLanguageName(t),
              }));
              setEngineAudioTracks(atr);
              if (atr.length) {
                let saved = "";
                try { saved = localStorage.getItem(audioPrefKey) || ""; } catch { /* ignore */ }
                const matchIdx = saved ? atr.findIndex((a) => a.code === saved || a.label.toLowerCase() === saved.toLowerCase()) : -1;
                if (matchIdx >= 0 && hls.audioTrack !== matchIdx) {
                  hls.audioTrack = matchIdx;
                }
                const curA = atr[hls.audioTrack >= 0 ? hls.audioTrack : 0];
                if (curA) setActiveAudioKey(curA.key);
              }
              const str = (hls.subtitleTracks || []).map((t, i) => ({
                key: `hls:${i}`,
                ref: i,
                label: getLanguageName(t),
              }));
              setTextTracks(str);
              setActiveTextKey(hls.subtitleTrack >= 0 ? `hls:${hls.subtitleTrack}` : "off");
            };
            hls.on(Hls.Events.MANIFEST_PARSED, () => {
              setLevels(rungs(hls.levels.map((l, i) => ({ ref: i, height: l.height, bitrate: l.bitrate }))));
              syncHlsTracks();
            });
            hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, syncHlsTracks);
            hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, syncHlsTracks);
            hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, syncHlsTracks);
            hls.on(Hls.Events.SUBTITLE_TRACK_SWITCH, syncHlsTracks);
            hls.on(Hls.Events.LEVEL_SWITCHED, (_e, d) => {
              setPlayingH(hls.levels[d.level]?.height || 0);
            });
            hls.loadSource(url);
            hls.attachMedia(v);
          } else if (v.canPlayType("application/vnd.apple.mpegurl")) {
            v.src = url;        // Safari plays HLS natively
          } else {
            throw new Error("This browser cannot play HLS.");
          }
        } else if (source.kind === "dash") {
          const shaka = (await import("shaka-player/dist/shaka-player.compiled.js")).default;
          if (dead) return;
          shaka.polyfill.installAll();
          if (!shaka.Player.isBrowserSupported()) throw new Error("This browser cannot play DASH.");

          const player = new shaka.Player();
          await player.attach(v);
          engine.current = { kind: "dash", inst: player };

          const clearKeys = (() => {
            if (!source.drm) return null;
            const out = {};
            if (source.drm.clearKeys && typeof source.drm.clearKeys === "object") {
              for (const [k, v] of Object.entries(source.drm.clearKeys)) {
                const nk = String(k).replace(/-/g, "").toLowerCase().trim();
                const nv = String(v).replace(/-/g, "").toLowerCase().trim();
                if (nk && nv) out[nk] = nv;
              }
            }
            if (source.drm.keyId && source.drm.key) {
              const nk = String(source.drm.keyId).replace(/-/g, "").toLowerCase().trim();
              const nv = String(source.drm.key).replace(/-/g, "").toLowerCase().trim();
              if (nk && nv) out[nk] = nv;
            }
            return Object.keys(out).length ? out : null;
          })();

          const smallOrTv = (typeof window !== "undefined" && Math.min(window.innerWidth, window.innerHeight) <= 820)
            || (typeof document !== "undefined" && document.documentElement.classList.contains("is-tv"));
          player.configure({
            streaming: {
              bufferingGoal: smallOrTv ? 8 : 10,
              rebufferingGoal: 2,
              bufferBehind: smallOrTv ? 20 : 60,
              liveSync: {
                enabled: true,
                targetLatency: 8,
                minPlaybackRate: 0.95,
                maxPlaybackRate: 1.05,
              },
              retryParameters: { maxAttempts: 6, baseDelay: 800, backoffFactor: 2 },
              ignoreTextStreamFailures: true,
            },
            manifest: {
              retryParameters: { maxAttempts: 6, baseDelay: 800 },
              defaultPresentationDelay: 8,
              dash: { ignoreSuggestedPresentationDelay: true },
            },
            ...(clearKeys ? { drm: { clearKeys } } : {}),
          });

          const net = player.getNetworkingEngine();

          /* Jio signs each request, and on the URL a token signs the manifest
             and nothing after it — the manifest loads and the picture never
             starts. Added to every request to Jio's CDN BEFORE wrapping in
             proxy URLs so __hdnea__ stays inside the encoded target URL. */
          if (source.jioCookie) {
            const tok = source.jioCookie;
            net.registerRequestFilter((_type, req) => {
              req.uris = req.uris.map((u) => {
                if (!/cdn\.jio\.com/i.test(u) || u.includes("__hdnea__")) return u;
                return u + (u.includes("?") ? "&" : "?") + "__hdnea__=" + tok;
              });
            });
          }

          /* DASH through the proxy needs every request rewritten, not just the
             manifest: there is no line-by-line pass for a .mpd the way there
             is for a playlist. The proxy gives each manifest an absolute
             BaseURL, so a segment resolves to a real address first
             and is wrapped here on its way out. */
          if (source.proxy) {
            const P = source.proxy;
            net.registerRequestFilter((type, req) => {
              const LICENSE = window.shaka?.net?.NetworkingEngine?.RequestType?.LICENSE;
              if (type === LICENSE) return;
              req.uris = req.uris.map((u) => {
                if (u.startsWith(P.base)) return u;
                if (!/^https?:/i.test(u)) return u;
                return viaProxy(P, u);
              });
            });
          }

          player.addEventListener("error", (ev) => {
            // Shaka reports what it is already retrying; only a critical
            // error has stopped playback.
            if (ev.detail?.severity !== shaka.util.Error.Severity.CRITICAL) return;
            const code = ev.detail?.code;
            if (code >= 1000 && code < 2000) {       // network: look it up again
              giveUp(`The stream stopped answering (Shaka ${code}).`);
              return;
            }
            fail(code >= 6000 && code < 7000
              ? `Could not decrypt this stream (Shaka ${code}) — its key may be wrong or out of date.`
              : `This stream could not be played (Shaka ${code}).`);
          });

          await player.load(source.url);
          if (dead) return;

          /* Variants for the audio already playing only. A channel carrying
             several languages lists each height once per language, and
             picking a height must not quietly swap the commentary. */
          const readLadder = () => {
            const all = player.getVariantTracks();
            const active = all.find((t) => t.active);
            const same = active ? all.filter((t) => t.language === active.language) : all;
            setLevels(rungs(same.map((t) => ({ ref: t.id, height: t.height, bitrate: t.bandwidth }))));
            if (active?.height) setPlayingH(active.height);

            const langsSeen = [];
            for (const t of all) {
              const lc = String(t.language || "").toLowerCase() || "und";
              if (!langsSeen.some((x) => x.code === lc)) {
                langsSeen.push({ key: `dash:${lc}`, ref: lc, code: lc, label: getLanguageName({ lang: lc, name: t.label || "" }) });
              }
            }
            setEngineAudioTracks(langsSeen);
            if (langsSeen.length > 1) {
              let saved = "";
              try { saved = localStorage.getItem(audioPrefKey) || ""; } catch { /* ignore */ }
              const hit = saved ? langsSeen.find((a) => a.code === saved) : null;
              if (hit && active?.language && hit.ref !== active.language) {
                try { player.selectAudioLanguage(hit.ref); } catch { /* ignore */ }
              }
              const curCode = hit?.ref || active?.language || langsSeen[0]?.code || "";
              setActiveAudioKey(curCode ? `dash:${curCode.toLowerCase()}` : "");
            }

            const tTracks = (player.getTextTracks?.() || []).map((t) => ({
              key: `dash:${t.id}`,
              ref: t,
              label: getLanguageName({ lang: t.language, name: t.label || "" }),
            }));
            setTextTracks(tTracks);
            const activeTxt = (player.getTextTracks?.() || []).find((t) => t.active);
            setActiveTextKey(player.isTextTrackVisible?.() && activeTxt ? `dash:${activeTxt.id}` : "off");
          };
          readLadder();
          player.addEventListener("adaptation", readLadder);
          player.addEventListener("variantchanged", readLadder);
          player.addEventListener("trackschanged", readLadder);

          /* Far enough back to have something buffered, near enough to be
             live. Two seconds left nothing in hand and stalled on the first
             slow segment. */
          setEngineIsLive(Boolean(player.isLive()));
          if (player.isLive()) {
            const sk = v.seekable;
            if (sk.length) v.currentTime = Math.max(sk.start(0), sk.end(sk.length - 1) - 4);
          }
        } else {
          throw new Error("Unknown stream type.");
        }

        v.play().catch(() => setPaused(true));   // autoplay can be refused
      } catch (e) {
        if (!dead) fail(e.message || "This stream could not be played.");
      }
    })();

    return () => { dead = true; teardown(); };
  }, [source, fail, giveUp]);

  /* ── element events ─────────────────────────────────────────────────── */
  useEffect(() => {
    const v = vid.current;
    const onPlay = () => {
      setPaused(false);
      if (loadStoppedRef.current && engine.current?.kind === "hls") {
        loadStoppedRef.current = false;
        try { engine.current.inst.startLoad(v.currentTime ?? -1); } catch { /* ignore */ }
      }
      if (pausedAtMsRef.current) {
        const pausedFor = Date.now() - pausedAtMsRef.current;
        pausedAtMsRef.current = 0;
        if (!live.hasDvr && pausedFor >= NO_DVR_RESUME_JUMP_SEC * 1000) {
          const target = getLiveEdgeTarget(v, engine.current);
          if (target > 0) {
            try { v.currentTime = target; } catch { /* ignore */ }
            showToast("Jumped back to live");
          }
        }
      }
      partyHostEmitRef.current?.("play", { position: live.hasDvr && live.liveEdge > 0 ? Math.max(0, Math.round(live.liveEdge - (Number(v.currentTime) || 0))) : 0 });
    };
    const onPause = () => {
      setPaused(true);
      pausedAtMsRef.current = Date.now();
      if (v.playbackRate !== 1) {
        try { v.playbackRate = 1; } catch { /* ignore */ }
      }
      partyHostEmitRef.current?.("pause", { position: live.hasDvr && live.liveEdge > 0 ? Math.max(0, Math.round(live.liveEdge - (Number(v.currentTime) || 0))) : 0 });
    };
    const onPlayingEv = () => {
      firstFrameRef.current = true;
      clearTimeout(bufferingTimerRef.current);
      setShowBuffering(false);
      setState("playing");
      onHealthRef.current?.("green");
      if (onPlaying) onPlaying();
    };
    const onWaitingEv = () => {
      if (firstFrameRef.current) {
        wasStalledRef.current = true;
        onHealthRef.current?.("amber");
        clearTimeout(bufferingTimerRef.current);
        bufferingTimerRef.current = setTimeout(() => setShowBuffering(true), 400);
      }
    };
    const onEndedEv = () => {
      if (isLive) setPlaylistEnded(true);
    };
    const onVol = () => {
      setMuted(v.muted);
      setVolume(v.muted ? 0 : (Number.isFinite(v.volume) ? v.volume : 1));
    };
    v.addEventListener("play", onPlay);
    v.addEventListener("pause", onPause);
    v.addEventListener("playing", onPlayingEv);
    v.addEventListener("waiting", onWaitingEv);
    v.addEventListener("ended", onEndedEv);
    v.addEventListener("volumechange", onVol);
    return () => {
      clearTimeout(bufferingTimerRef.current);
      v.removeEventListener("play", onPlay);
      v.removeEventListener("pause", onPause);
      v.removeEventListener("playing", onPlayingEv);
      v.removeEventListener("waiting", onWaitingEv);
      v.removeEventListener("ended", onEndedEv);
      v.removeEventListener("volumechange", onVol);
    };
  }, [onPlaying, live.hasDvr, showToast]);

  // Health & stall monitor: 10s without first frame OR 10s without currentTime progress
  useEffect(() => {
    if (standby || !source?.url || state === "error") return undefined;
    const attachAt = Date.now();
    let lastTime = Number(vid.current?.currentTime) || 0;
    let lastAdvanceAt = Date.now();
    let triggered = false;
    const id = setInterval(() => {
      const v = vid.current;
      if (!v || v.paused || triggered) {
        lastAdvanceAt = Date.now();
        return;
      }
      const now = Date.now();
      const cur = Number(v.currentTime) || 0;
      if (!firstFrameRef.current) {
        if (now - attachAt >= STALL_AUTO_SWITCH_SEC * 1000) {
          triggered = true;
          onHealthRef.current?.("amber", "No first frame within 10s");
          onAutoSwitchRef.current?.("no_first_frame");
        }
        return;
      }
      if (Math.abs(cur - lastTime) > 0.05) {
        lastTime = cur;
        lastAdvanceAt = now;
        onHealthRef.current?.("green");
      } else if (now - lastAdvanceAt >= STALL_AUTO_SWITCH_SEC * 1000) {
        triggered = true;
        onHealthRef.current?.("amber", "Stalled 10s");
        onAutoSwitchRef.current?.("stalled_10s");
      }
    }, 1000);
    return () => clearInterval(id);
  }, [standby, source?.url, state]);

  // 30s live pause policy: stopLoad if no DVR; with DVR keep loading with capped buffer
  useEffect(() => {
    if (!paused || standby) return undefined;
    const t = setTimeout(() => {
      const e = engine.current;
      if (!e || e.kind !== "hls" || !e.inst) return;
      if (!live.hasDvr) {
        loadStoppedRef.current = true;
        try { e.inst.stopLoad(); } catch { /* ignore */ }
      } else if (e.inst.config) {
        e.inst.config.maxBufferLength = Math.min(e.inst.config.maxBufferLength || 30, 30);
      }
    }, LIVE_PAUSE_STOP_LOAD_SEC * 1000);
    return () => clearTimeout(t);
  }, [paused, standby, live.hasDvr]);

  // Post-stall 1.05x catch-up when behind > 10s (disabled when paused, recent rewind, or party guest)
  useEffect(() => {
    const v = vid.current;
    if (!v || standby) return;
    if (state === "reconnecting") wasStalledRef.current = true;
    const nextRate = computeCatchUpRate({
      isLive: live.isLive,
      paused,
      behindSeconds: live.behindSeconds,
      wasStalled: wasStalledRef.current,
      lastManualSeekAt: lastManualSeekAtRef.current,
      isPartyGuest: isPartyGuestRef.current,
      currentRate: v.playbackRate || 1,
    });
    if (Math.abs((v.playbackRate || 1) - nextRate) > 0.01) {
      try { v.playbackRate = nextRate; } catch { /* ignore */ }
    }
    if (nextRate === 1 && live.behindSeconds <= 4) {
      wasStalledRef.current = false;
    }
  }, [standby, state, live.isLive, live.behindSeconds, paused]);

  const goLive = useCallback(() => {
    const v = vid.current;
    const target = getLiveEdgeTarget(v, engine.current);
    if (!v || target <= 0) return;
    pausedAtMsRef.current = 0;
    try { v.currentTime = target; } catch { /* ignore */ }
    v.play().catch(() => {});
    partyHostEmitRef.current?.("seek", { position: 0 });
  }, []);

  const seekRelative = useCallback((deltaSec) => {
    const v = vid.current;
    if (!v || !live.hasDvr || live.liveEdge <= live.seekableStart) return;
    if (deltaSec > 0 && live.atLiveEdge) return;
    lastManualSeekAtRef.current = Date.now();
    const raw = (Number(v.currentTime) || 0) + deltaSec;
    const safeMax = Math.max(live.seekableStart, live.liveEdge - 1);
    const clamped = Math.max(live.seekableStart, Math.min(safeMax, raw));
    if (deltaSec > 0 && clamped >= live.liveEdge - 4) {
      goLive();
      return;
    }
    try { v.currentTime = clamped; } catch { /* ignore */ }
    partyHostEmitRef.current?.("seek", { position: Math.max(0, Math.round(live.liveEdge - clamped)) });
  }, [live.hasDvr, live.liveEdge, live.seekableStart, live.atLiveEdge, goLive]);

  // Watch Together live sync: only play/pause & live-edge/DVR offset (host -> room, guests follow within 2s)
  const getCurrentOffsetSec = useCallback(() => {
    const v = vid.current;
    if (!v || !live.hasDvr || live.liveEdge <= 0) return 0;
    const behind = Math.max(0, live.liveEdge - (Number(v.currentTime) || 0));
    return behind <= 4 ? 0 : Math.round(behind);
  }, [live.hasDvr, live.liveEdge]);

  useEffect(() => {
    if (!partyActive || !isPartyHost || standby || typeof onPartyAction !== "function") return undefined;
    const sendHeartbeat = () => {
      const v = vid.current;
      if (!v) return;
      onPartyAction(v.paused ? "pause" : "play", { position: getCurrentOffsetSec() });
    };
    const id = setInterval(sendHeartbeat, 10_000);
    return () => clearInterval(id);
  }, [partyActive, isPartyHost, standby, onPartyAction, getCurrentOffsetSec]);

  useEffect(() => {
    const v = vid.current;
    if (!partyActive || !isPartyGuest || !partyRoomState || !v || standby) return;
    if (typeof partyRoomState.playing === "boolean") {
      if (partyRoomState.playing && v.paused) v.play().catch(() => {});
      else if (!partyRoomState.playing && !v.paused) v.pause();
    }
    const hostOffset = Number(partyRoomState.position);
    if (!Number.isFinite(hostOffset) || hostOffset < 0) return;
    if (!live.hasDvr) {
      if (hostOffset <= 4 && live.behindSeconds > 8) {
        const edge = getLiveEdgeTarget(v, engine.current);
        if (edge > 0) {
          try { v.currentTime = edge; } catch { /* ignore */ }
        }
      }
      return;
    }
    if (live.liveEdge > live.seekableStart) {
      const desired = hostOffset <= 4
        ? (getLiveEdgeTarget(v, engine.current) || live.liveEdge)
        : Math.max(live.seekableStart, Math.min(live.liveEdge - 1, live.liveEdge - hostOffset));
      if (desired > 0 && Math.abs((Number(v.currentTime) || 0) - desired) > 2) {
        try { v.currentTime = desired; } catch { /* ignore */ }
      }
    }
  }, [partyActive, isPartyGuest, partyRoomState, standby, live.hasDvr, live.liveEdge, live.seekableStart, live.behindSeconds]);

  /* Auto hands the choice back to the engine. A fixed height turns the
     engine's own switching off, or it would move off the choice on the next
     change in bandwidth and the menu would be lying. */
  const pickQuality = (h) => {
    const e = engine.current;
    setChoice(h); setQOpen(false);
    if (!e) return;

    if (e.kind === "hls") {
      if (h === "auto") { e.inst.currentLevel = -1; return; }
      const lvl = levels.find((l) => l.height === h);
      if (lvl) e.inst.currentLevel = lvl.ref;   // switches now, not at the next segment
      return;
    }

    if (e.kind === "dash") {
      if (h === "auto") { e.inst.configure({ abr: { enabled: true } }); return; }
      const lvl = levels.find((l) => l.height === h);
      const track = e.inst.getVariantTracks().find((t) => t.id === lvl?.ref);
      if (!track) return;
      e.inst.configure({ abr: { enabled: false } });
      // Clearing the buffer makes the change visible at once instead of after
      // the dozen seconds already downloaded at the old height.
      e.inst.selectVariantTrack(track, true);
    }
  };

  const toggle = useCallback(() => { const v = vid.current; if (v.paused) v.play().catch(() => {}); else v.pause(); }, []);
  const mute = useCallback(() => { vid.current.muted = !vid.current.muted; }, []);
  const setVol = useCallback((val) => {
    const v = vid.current;
    if (!v) return;
    const clamped = Math.max(0, Math.min(1, Number(val)));
    v.volume = clamped;
    v.muted = clamped === 0;
    setVolume(clamped);
    setMuted(v.muted);
  }, []);

  // PiP & Cast / AirPlay detection (hidden on TV)
  useEffect(() => {
    const v = vid.current;
    if (!v) return undefined;
    let cancelled = false;
    let watchId = null;
    const syncCap = () => {
      if (cancelled) return;
      let pipOk = false;
      try {
        pipOk = Boolean(
          (document.pictureInPictureEnabled && typeof v.requestPictureInPicture === "function")
          || (typeof v.webkitSupportsPresentationMode === "function" && v.webkitSupportsPresentationMode("picture-in-picture")),
        );
      } catch { /* ignore */ }
      setCanPiP(pipOk);
    };
    syncCap();
    try {
      if (typeof v.webkitShowPlaybackTargetPicker === "function") {
        setCastMode("airplay");
      } else if (v.remote && typeof v.remote.prompt === "function") {
        if (typeof v.remote.watchAvailability === "function") {
          v.remote.watchAvailability((avail) => { if (!cancelled) setCastMode(avail ? "remote" : null); })
            .then((id) => { watchId = id; })
            .catch(() => { if (!cancelled) setCastMode("remote"); });
        } else {
          setCastMode("remote");
        }
      }
    } catch { /* ignore */ }
    const onEnterPip = () => setIsPiP(true);
    const onLeavePip = () => setIsPiP(false);
    const onWebkitPip = () => {
      try { setIsPiP(v.webkitPresentationMode === "picture-in-picture"); } catch { /* ignore */ }
    };
    const onAirplayAvail = (ev) => {
      if (!cancelled && ev?.availability) setCastMode(ev.availability === "available" ? "airplay" : null);
    };
    v.addEventListener("loadedmetadata", syncCap);
    v.addEventListener("enterpictureinpicture", onEnterPip);
    v.addEventListener("leavepictureinpicture", onLeavePip);
    v.addEventListener("webkitpresentationmodechanged", onWebkitPip);
    v.addEventListener("webkitplaybacktargetavailabilitychanged", onAirplayAvail);
    return () => {
      cancelled = true;
      v.removeEventListener("loadedmetadata", syncCap);
      v.removeEventListener("enterpictureinpicture", onEnterPip);
      v.removeEventListener("leavepictureinpicture", onLeavePip);
      v.removeEventListener("webkitpresentationmodechanged", onWebkitPip);
      v.removeEventListener("webkitplaybacktargetavailabilitychanged", onAirplayAvail);
      try { if (watchId != null) v.remote?.cancelWatchAvailability?.(watchId)?.catch?.(() => {}); } catch { /* ignore */ }
    };
  }, []);

  const togglePiP = async () => {
    const v = vid.current;
    if (!v) return;
    try {
      if (document.pictureInPictureElement === v) await document.exitPictureInPicture?.();
      else if (document.pictureInPictureEnabled && typeof v.requestPictureInPicture === "function") await v.requestPictureInPicture();
      else if (typeof v.webkitSetPresentationMode === "function") {
        v.webkitSetPresentationMode(v.webkitPresentationMode === "picture-in-picture" ? "inline" : "picture-in-picture");
      }
    } catch { /* ignore */ }
  };

  const openCastPicker = async () => {
    const v = vid.current;
    if (!v) return;
    try {
      if (typeof v.webkitShowPlaybackTargetPicker === "function") v.webkitShowPlaybackTargetPicker();
      else if (v.remote && typeof v.remote.prompt === "function") await v.remote.prompt();
    } catch { /* ignore */ }
  };

  // Media Session & Wake Lock
  useEffect(() => {
    if (standby || typeof navigator === "undefined" || !("mediaSession" in navigator)) return undefined;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: title || "Live Stream",
        artist: "AnchorMovies Live",
        ...(poster ? { artwork: [{ src: poster, sizes: "512x512", type: "image/jpeg" }] } : {}),
      });
      navigator.mediaSession.setActionHandler("play", () => vid.current?.play?.().catch(() => {}));
      navigator.mediaSession.setActionHandler("pause", () => vid.current?.pause?.());
    } catch { /* ignore */ }
    return () => {
      try { navigator.mediaSession.setActionHandler("play", null); navigator.mediaSession.setActionHandler("pause", null); } catch { /* ignore */ }
    };
  }, [standby, title, poster]);

  useEffect(() => {
    if (standby || typeof navigator === "undefined" || !navigator.wakeLock?.request) return undefined;
    let active = true;
    const release = () => {
      const s = wakeLockRef.current;
      wakeLockRef.current = null;
      if (s && !s.released) s.release?.().catch?.(() => {});
    };
    const syncWakeLock = async () => {
      if (!active || paused || state === "error" || document.visibilityState !== "visible") { release(); return; }
      if (wakeLockRef.current && !wakeLockRef.current.released) return;
      try { wakeLockRef.current = await navigator.wakeLock.request("screen"); } catch { /* ignore */ }
    };
    syncWakeLock();
    const onVis = () => syncWakeLock();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVis);
      release();
    };
  }, [standby, paused, state]);

  const pickAudioOption = (opt) => {
    setLOpen(false);
    if (!opt) return;
    try { localStorage.setItem(audioPrefKey, opt.code || opt.label || ""); } catch { /* ignore */ }
    if (languages?.length > 1 && onLanguage && !String(opt.key || "").startsWith("hls:") && !String(opt.key || "").startsWith("dash:")) {
      if (opt.code !== lang) onLanguage(opt.id);
      return;
    }
    const e = engine.current;
    if (!e) return;
    if (e.kind === "hls") {
      e.inst.audioTrack = opt.ref;
      setActiveAudioKey(opt.key);
    } else if (e.kind === "dash") {
      try { e.inst.selectAudioLanguage(opt.ref); } catch { /* ignore */ }
      setActiveAudioKey(opt.key);
    }
  };

  const pickTextTrack = (opt) => {
    setCOpen(false);
    const e = engine.current;
    if (!e) return;
    if (e.kind === "hls") {
      e.inst.subtitleTrack = opt ? opt.ref : -1;
      e.inst.subtitleDisplay = Boolean(opt);
      setActiveTextKey(opt ? opt.key : "off");
    } else if (e.kind === "dash") {
      try {
        if (!opt) {
          e.inst.setTextTrackVisibility(false);
          setActiveTextKey("off");
        } else {
          e.inst.setTextTrackVisibility(true);
          e.inst.selectTextTrack(opt.ref);
          setActiveTextKey(opt.key);
        }
      } catch { /* ignore */ }
    }
  };

  /* Full screen, the whole screen: the browser's own bars go, and a phone
     turns on its side. Android and desktop take the player itself; an
     iPhone, which has no element full screen, takes the video in its own
     — the only way there to be rid of the address and tab bars. */
  const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
  const enterFull = async () => {
    const el = wrap.current;
    const req = el?.requestFullscreen || el?.webkitRequestFullscreen;
    if (req) {
      try {
        await req.call(el, { navigationUI: "hide" });
        try { await screen.orientation?.lock?.("landscape"); } catch { /* not allowed here */ }
        return;
      } catch { /* refused */ }
    }
    try { vid.current?.webkitEnterFullscreen?.(); } catch { /* not available */ }
  };
  const exitFull = async () => {
    try { screen.orientation?.unlock?.(); } catch { /* nothing locked */ }
    if (fsEl()) { try { await (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch { /* already out */ } }
  };
  const fullscreen = () => (fsEl() ? exitFull() : enterFull());
  const back = async () => { await exitFull(); onBack?.(); };

  useEffect(() => {
    const onFs = () => setFull(!!fsEl());
    document.addEventListener("fullscreenchange", onFs);
    document.addEventListener("webkitfullscreenchange", onFs);
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      document.removeEventListener("webkitfullscreenchange", onFs);
    };
  }, []);

  /* iPhone: closing Apple's fullscreen player can leave the page's video
     detached from its picture and sound (a black frame, the clock running) —
     an iOS Safari fault, worst with hls.js on iOS 17+. On webkitendfullscreen
     the stream is reconnected and playback carried on: hls.js re-attaches its
     media, Shaka (or a native stream) is simply played again. */
  useEffect(() => {
    const v = vid.current;
    if (!v) return;
    const onEnd = () => setTimeout(() => {
      const e = engine.current;
      if (e?.kind === "hls") { try { e.inst.recoverMediaError(); } catch { /* destroyed */ } }
      v.play().catch(() => {});
    }, 250);
    v.addEventListener("webkitendfullscreen", onEnd);
    return () => v.removeEventListener("webkitendfullscreen", onEnd);
  }, []);

  /* A phone opens straight into full screen, sideways, as the movie player
     does — still inside the tap that opened it, which the browser needs. */
  useEffect(() => {
    if (!autoFull || standby) return;
    const phone = window.matchMedia?.("(pointer: coarse)").matches && Math.min(window.innerWidth, window.innerHeight) < 600;
    if (phone && wrap.current?.requestFullscreen) enterFull();
  }, [autoFull, standby]);   // eslint-disable-line react-hooks/exhaustive-deps

  /* Controls fade after a few seconds of stillness, the way every player's
     do, and come back on any movement or touch. */
  const isLowEndTv = typeof document !== "undefined" && document.documentElement.classList.contains("tv-low");
  const liveScore = useLiveScoreTicker({
    title,
    enabled: Boolean(isLive && isSports && !standby),
    intervalMs: isLowEndTv ? 30_000 : 20_000,
  });
  const contextLine = [
    matchContext || liveScore?.contextLine || "",
    liveScore?.result || "",
  ].filter(Boolean).join(" · ");

  const wake = useCallback(() => {
    setTvHidden(false);
    setChrome(true);
    clearTimeout(hideTimer.current);
    const delay = typeof document !== "undefined" && document.documentElement.classList.contains("is-tv") ? 5000 : 3000;
    hideTimer.current = setTimeout(() => {
      // Not while a menu or server chip has focus.
      if (!vid.current?.paused && !menuOpen.current) setChrome(false);
    }, delay);
  }, []);
  useEffect(() => () => clearTimeout(hideTimer.current), []);

  const isTv = typeof document !== "undefined" && document.documentElement.classList.contains("is-tv");
  const atLive = live.atLiveEdge;
  const shown = (chrome || paused || showBuffering || state === "reconnecting" || Boolean(switchPill) || qOpen || lOpen || cOpen || sOpen || volOpen || chipFocused || dragFrac !== null)
    && !(tvHidden && !qOpen && !lOpen && !cOpen && !sOpen && dragFrac === null);
  const wasShownRef = useRef(false);

  // On TV, first focus target when controls open is GO LIVE
  useEffect(() => {
    if (isTv && shown && !wasShownRef.current && !standby && !overlayOpen) {
      const raf = requestAnimationFrame(() => {
        goLiveBtnRef.current?.focus?.();
      });
      wasShownRef.current = shown;
      return () => cancelAnimationFrame(raf);
    }
    wasShownRef.current = shown;
    return undefined;
  }, [isTv, shown, standby, overlayOpen]);

  useEffect(() => {
    if (standby) return undefined;
    const accelStep = (dir) => {
      const now = Date.now();
      const prev = seekHoldRef.current;
      const count = prev.dir === dir && now - prev.lastAt < 600 ? prev.count + 1 : 0;
      seekHoldRef.current = { dir, count, lastAt: now };
      if (count >= 9) return 60;
      if (count >= 5) return 30;
      if (count >= 2) return 20;
      return 10;
    };
    const onKey = (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const k = String(e.key || "");
      const low = k.toLowerCase();

      // Back / Escape: close open player menu, or hide TV controls before exiting
      if ((k === "Escape" || k === "Backspace" || k === "GoBack" || e.keyCode === 10009) && !overlayOpen) {
        if (qOpen || lOpen || cOpen || sOpen) {
          e.preventDefault();
          e.stopPropagation();
          setQOpen(false); setLOpen(false); setCOpen(false); setSOpen(false);
          return;
        }
        if (isTv && shown) {
          e.preventDefault();
          e.stopPropagation();
          clearTimeout(hideTimer.current);
          setChrome(false);
          setTvHidden(true);
          return;
        }
      }

      if (overlayOpen) return;

      if (isTv && (k === "Enter" || k === "NumpadEnter") && tag !== "BUTTON" && tag !== "A") {
        e.preventDefault();
        if (!shown) {
          wake();
          requestAnimationFrame(() => goLiveBtnRef.current?.focus?.());
        } else {
          toggle();
        }
        return;
      }

      const canDpadSeek = !isTv || !shown || document.activeElement === trackRef.current || document.activeElement === vid.current || document.activeElement === document.body;
      if ((k === "ArrowLeft" && canDpadSeek) || low === "j") {
        if (!live.hasDvr) return;
        e.preventDefault();
        wake();
        seekRelative(-(k === "ArrowLeft" ? accelStep(-1) : 10));
      } else if ((k === "ArrowRight" && canDpadSeek) || low === "l") {
        if (!live.hasDvr || live.atLiveEdge) return;
        e.preventDefault();
        wake();
        seekRelative(k === "ArrowRight" ? accelStep(1) : 10);
      } else if (low === "g" || k === "End") {
        e.preventDefault();
        wake();
        goLive();
      } else if (low === "k" || k === " ") {
        if (tag === "BUTTON" || tag === "A") return;
        e.preventDefault();
        wake();
        if (isTv && !shown) requestAnimationFrame(() => goLiveBtnRef.current?.focus?.());
        else toggle();
      } else if (low === "m") {
        e.preventDefault();
        wake();
        mute();
      } else if (low === "f") {
        e.preventDefault();
        fullscreen();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [standby, isTv, shown, overlayOpen, qOpen, lOpen, cOpen, sOpen, live.hasDvr, live.atLiveEdge, seekRelative, goLive, wake, toggle, mute]);
  const activeTopPill = switchPill || (state === "reconnecting" ? "Reconnecting…" : showBuffering ? "Buffering…" : "");
  const replayFromStart = useCallback(() => {
    const v = vid.current;
    if (!v || !live.hasDvr) return;
    setPlaylistEnded(false);
    try { v.currentTime = live.seekableStart; } catch { /* ignore */ }
    v.play().catch(() => {});
  }, [live.hasDvr, live.seekableStart]);
  const audioOptions = (languages?.length > 1)
    ? languages.map((l) => ({ ...l, key: l.id || l.code, label: getLanguageName(l) }))
    : engineAudioTracks;
  const currentAudioLabel = (languages?.length > 1 ? lang : audioOptions.find((a) => a.key === activeAudioKey)?.code) || "";
  const win = live.windowSeconds;
  const pos = !live.hasDvr || (atLive && dragFrac === null)
    ? 1
    : dragFrac !== null
      ? dragFrac
      : Math.max(0, Math.min(1, 1 - live.behindSeconds / Math.max(1, win)));

  const fracFromClientX = (clientX) => {
    const el = trackRef.current;
    if (!el) return 1;
    const r = el.getBoundingClientRect();
    return r.width > 0 ? Math.max(0, Math.min(1, (clientX - r.left) / r.width)) : 1;
  };
  const commitFraction = (f) => {
    const v = vid.current;
    if (!v || !live.hasDvr || win <= 0) return;
    lastManualSeekAtRef.current = Date.now();
    if (f > 0.985) { goLive(); return; }
    const target = Math.max(live.seekableStart, Math.min(live.liveEdge - 1, live.seekableStart + f * win));
    try { v.currentTime = target; } catch { /* ignore */ }
    partyHostEmitRef.current?.("seek", { position: Math.max(0, Math.round(live.liveEdge - target)) });
  };
  const activePreviewFrac = dragFrac !== null ? dragFrac : hoverFrac;
  const previewBehindSec = activePreviewFrac !== null && win > 0 ? Math.max(0, (1 - activePreviewFrac) * win) : 0;
  const qText = choice === "auto" ? (playingH ? `Auto - ${qLabel(playingH)}` : "Auto") : qLabel(choice);
  const menuCls = "absolute top-full right-0 mt-2 w-44 rounded-xl bg-gray-900/95 ring-1 ring-white/10 shadow-2xl p-1 backdrop-blur overflow-y-auto overscroll-contain z-20";
  const upMenuCls = "absolute bottom-full right-0 mb-2 w-48 rounded-xl bg-gray-900/95 ring-1 ring-white/10 shadow-2xl p-1 backdrop-blur overflow-y-auto overscroll-contain z-30";
  const menuStyle = { maxHeight: MENU_MAX, touchAction: "pan-y", WebkitOverflowScrolling: "touch" };

  return (
    <div
      ref={wrap}
      onMouseMove={wake}
      onTouchStart={wake}
      className="relative w-full h-full bg-black overflow-hidden select-none text-white"
      style={{ cursor: chrome ? "default" : "none" }}
    >
      <video
        ref={vid}
        playsInline
        poster={poster || undefined}
        onClick={() => { if (!chrome) wake(); else toggle(); }}
        className="absolute inset-0 w-full h-full object-contain bg-black"
      />

      {showWatermark && (
        <PlayerWatermark
          src={watermarkSrc}
          position={watermarkPosition}
          opacity={watermarkOpacity}
          isLive={isLive}
          liveTopOffset={watermarkTopOffset}
          partyActive={partyActive}
          visible={
            !standby
            && state !== "loading"
            && state !== "error"
            && live.status !== "ended"
            && !shown
            && !qOpen
            && !lOpen
            && !cOpen
            && !sOpen
            && !overlayOpen
            && !chipFocused
            && !showBuffering
          }
        />
      )}

      {state === "loading" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 pointer-events-none bg-black/60">
          <Loader2 className="w-9 h-9 animate-spin text-white/85" aria-hidden="true" />
          <p className="text-[11px] font-black uppercase tracking-[0.2em] text-white/60">
            Starting live stream
          </p>
        </div>
      )}

      {activeTopPill && state !== "loading" && state !== "error" && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-40 px-4"
        >
          <span className="inline-flex items-center gap-2 rounded-full bg-black/80 border border-white/15 px-3.5 py-1.5 text-xs font-bold text-white shadow-xl">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" aria-hidden="true" />
            <span>{activeTopPill}</span>
          </span>
        </div>
      )}

      {live.status === "ended" && state !== "error" && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 bg-black/80 p-6">
          <p className="text-lg sm:text-xl font-bold text-white">Stream ended</p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            {live.hasDvr && (
              <button
                type="button"
                onClick={replayFromStart}
                className="min-h-11 px-4 py-2 rounded-lg bg-white text-black text-sm font-bold hover:bg-white/90"
              >
                Replay
              </button>
            )}
            {typeof onOpenMoreLive === "function" && (
              <button
                type="button"
                onClick={onOpenMoreLive}
                className="min-h-11 px-4 py-2 rounded-lg bg-sky-500 text-black text-sm font-bold hover:bg-sky-400"
              >
                More live matches
              </button>
            )}
          </div>
        </div>
      )}

      {state === "error" && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/85 p-6">
          <p className="max-w-md text-center text-sm text-gray-200 leading-relaxed">{err}</p>
        </div>
      )}

      {partyActive && (
        <ReactionLayer
          sprites={reactionSprites}
          currentUserId={currentUserId}
          visible={shown}
          onSpriteEnd={onRemoveReactionSprite}
        />
      )}

      {toastMsg && (
        <div role="status" aria-live="polite"
          className="pointer-events-none absolute top-14 inset-x-0 z-40 flex justify-center px-4">
          <span className="rounded-full bg-black/85 border border-white/15 px-3.5 py-1.5 text-xs font-bold text-white shadow-xl">
            {toastMsg}
          </span>
        </div>
      )}

      {/* Keep small Go Live pill visible when controls are hidden and viewer is behind live */}
      {!shown && !atLive && (
        <button
          type="button"
          data-tv-focus="true"
          onClick={goLive}
          aria-label={`Go live (${formatLiveDelay(live.behindSeconds)} behind)`}
          className="absolute bottom-4 left-4 sm:bottom-6 sm:left-8 z-30 min-h-9 tv:min-h-12 px-3 tv:px-4 py-1.5 rounded-full bg-black/75 border border-white/20 text-xs tv:text-base font-bold text-white flex items-center gap-1.5 shadow-xl hover:bg-black/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <span className="w-2 h-2 rounded-full bg-white/60" />
          <span>GO LIVE</span>
          <span className="text-white/70 tabular-nums">-{formatLiveDelay(live.behindSeconds)}</span>
        </button>
      )}

      {/* ── top: back and title; only Quality keeps its top-right spot (avoids broadcaster logo zone) ── */}
      <div className={`absolute inset-x-0 top-0 transition-opacity duration-300 tv-low:transition-none ${shown ? "opacity-100" : "opacity-0 pointer-events-none"}`}
        style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))", paddingLeft: "env(safe-area-inset-left)", paddingRight: "env(safe-area-inset-right)" }}>
        <div className="absolute inset-x-0 top-0 h-[160px] touch-land:h-[110px] bg-gradient-to-b from-black/70 via-black/30 to-transparent pointer-events-none" />
        <div className="relative flex items-start justify-between gap-3 px-3 sm:px-8 touch-land:px-3 pt-2 sm:pt-4 touch-land:pt-1.5">
          <div className="min-w-0 flex-1 flex items-start gap-2 sm:gap-4 sm:max-w-[76%]">
            {onBack && (
              <button type="button" data-tv-focus="true" onClick={back} aria-label="Back"
                className="shrink-0 min-h-11 min-w-11 tv:min-h-12 tv:min-w-12 flex items-center justify-center p-1.5 -ml-1 rounded-full hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white">
                <ArrowLeft className="w-6 h-6 sm:w-7 sm:h-7 tv:w-8 tv:h-8" />
              </button>
            )}
            <div className="min-w-0 flex-1 pt-0.5">
              <p className="text-base sm:text-2xl touch-land:text-sm tv:text-3xl font-semibold leading-tight truncate">{title}</p>
              {contextLine && (
                <p className="mt-0.5 text-[11px] sm:text-xs touch-land:text-[10px] tv:text-sm font-medium text-white/75 truncate">
                  {contextLine}
                </p>
              )}
              {liveScore?.scoreLine && (
                <p
                  aria-label={`${liveScore.scoreLine} — updated ${liveScore.ageSec}s ago`}
                  className="mt-0.5 text-[11px] sm:text-xs touch-land:text-[10px] tv:text-sm font-semibold text-emerald-300/95 tabular-nums truncate"
                >
                  {liveScore.scoreLine}
                </p>
              )}
              {note && <p className="mt-0.5 text-[11px] sm:text-xs tv:text-sm font-bold uppercase tracking-wider text-amber-300/90">{note}</p>}
              {topExtra}
            </div>
          </div>

          {levels.length > 1 && (
            <div className="relative shrink-0">
              <button type="button" data-tv-focus="true" onClick={() => { setLOpen(false); setSOpen(false); setQOpen((o) => !o); }}
                aria-haspopup="menu" aria-expanded={qOpen} aria-label={`Quality ${qText}`}
                className="min-h-11 tv:min-h-12 flex items-center gap-1.5 sm:gap-2 px-2.5 tv:px-3.5 py-1.5 rounded-lg hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white">
                <MonitorPlay className="w-5 h-5 tv:w-6 tv:h-6" />
                <span className="hidden sm:inline text-sm tv:text-base font-semibold">Quality</span>
                <span className="text-xs sm:text-sm tv:text-base text-white/75 tabular-nums">{qText}</span>
                <ChevronDown className="w-4 h-4 text-white/70" />
              </button>
              {qOpen && (
                <div role="menu" className={menuCls} style={menuStyle} onTouchMove={(e) => e.stopPropagation()}>
                  <p className="px-3 pt-2 pb-1 text-[10px] font-black uppercase tracking-widest text-gray-500">Quality</p>
                  {[{ key: "auto" }, ...levels.map((l) => ({ key: l.height, l }))].map(({ key, l }) => (
                    <button key={key} type="button" role="menuitemradio" aria-checked={choice === key}
                      onClick={() => pickQuality(key)}
                      className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-white/10">
                      <span className="w-4 shrink-0">{choice === key && <Check className="w-4 h-4" />}</span>
                      <span className="flex-1">
                        {key === "auto" ? "Auto" : qLabel(key)}
                        {key === "auto" && playingH ? <span className="ml-1.5 text-[11px] text-gray-400">({qLabel(playingH)})</span> : null}
                      </span>
                      {l?.bitrate ? <span className="text-[10px] text-gray-500 tabular-nums">{(l.bitrate / 1e6).toFixed(1)} Mb/s</span> : null}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── bottom: live bar, then play, sound and right controls ── */}
      <div className={`absolute inset-x-0 bottom-0 transition-opacity duration-300 tv-low:transition-none ${shown ? "opacity-100" : "opacity-0 pointer-events-none"}`}
        style={{ paddingBottom: "max(0.375rem, env(safe-area-inset-bottom))", paddingLeft: "env(safe-area-inset-left)", paddingRight: "env(safe-area-inset-right)" }}>
        <div className="absolute inset-x-0 bottom-0 h-[160px] touch-land:h-[120px] bg-gradient-to-t from-black/85 via-black/50 to-transparent pointer-events-none" />
        <div className="relative px-2.5 sm:px-8 touch-land:px-3 pt-4 sm:pt-5 touch-land:pt-2">
          <div className="flex items-center gap-3 sm:gap-4">
            {live.hasDvr ? (
              <div
                ref={trackRef}
                role="slider"
                aria-label="Live DVR timeline"
                aria-valuemin={0}
                aria-valuemax={Math.round(win)}
                aria-valuenow={Math.round(Math.max(0, win - live.behindSeconds))}
                aria-valuetext={atLive ? "Live" : `${formatLiveDelay(live.behindSeconds)} behind live`}
                tabIndex={0}
                onMouseMove={(e) => setHoverFrac(fracFromClientX(e.clientX))}
                onMouseLeave={() => setHoverFrac(null)}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  const f = fracFromClientX(e.clientX);
                  setDragFrac(f);
                  try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
                }}
                onPointerMove={(e) => {
                  if (dragFrac === null) return;
                  setDragFrac(fracFromClientX(e.clientX));
                }}
                onPointerUp={(e) => {
                  if (dragFrac === null) return;
                  const f = fracFromClientX(e.clientX);
                  setDragFrac(null);
                  commitFraction(f);
                }}
                onPointerCancel={() => setDragFrac(null)}
                className="relative flex-1 py-3 -my-1.5 cursor-pointer group touch-none"
              >
                {activePreviewFrac !== null && (
                  <div
                    className="pointer-events-none absolute -top-7 -translate-x-1/2 whitespace-nowrap rounded-md bg-black/90 border border-white/15 px-2 py-0.5 text-[11px] font-bold tabular-nums text-white shadow-lg"
                    style={{ left: `${Math.max(6, Math.min(94, activePreviewFrac * 100))}%` }}
                  >
                    {previewBehindSec <= 4 ? "LIVE" : `-${formatLiveDelay(previewBehindSec)} behind live`}
                  </div>
                )}
                <div className="relative h-1 group-hover:h-1.5 rounded-full bg-white/25 overflow-visible">
                  <div className="h-full bg-sky-500 rounded-full" style={{ width: `${pos * 100}%` }} />
                  <span
                    className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-white shadow ring-2 ring-sky-400 transition-[opacity,transform] duration-150 tv-low:transition-none ${
                      dragFrac !== null
                        ? "opacity-100 scale-110"
                        : "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
                    }`}
                    style={{ left: `${pos * 100}%` }}
                  />
                </div>
              </div>
            ) : (
              <div className="relative flex-1 py-2 pointer-events-none" aria-hidden="true">
                <div className="h-1 rounded-full bg-white/25 overflow-hidden">
                  <div className="h-full w-full bg-sky-500 rounded-full" />
                </div>
              </div>
            )}
          </div>
          <div className="flex items-center justify-between gap-2 pb-0.5">
            {/* Left group: Play/Pause, Back 10 / Forward 10 (DVR), Volume, LIVE/GO LIVE */}
            <div className="flex items-center gap-0.5 sm:gap-3 min-w-0 shrink-0">
              <button type="button" data-tv-focus="true" onClick={toggle} aria-label={paused ? "Play" : "Pause"}
                className="min-h-11 min-w-9 sm:min-w-11 tv:min-h-12 tv:min-w-12 flex items-center justify-center p-1 sm:p-2 rounded-full hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white">
                {paused ? <Play className="w-6 h-6 sm:w-7 sm:h-7 tv:w-8 tv:h-8 fill-white" /> : <Pause className="w-6 h-6 sm:w-7 sm:h-7 tv:w-8 tv:h-8 fill-white" />}
              </button>
              {live.hasDvr && (
                <button type="button" data-tv-focus="true" onClick={() => seekRelative(-10)} aria-label="Back 10 seconds" title="Back 10s"
                  className="min-h-11 min-w-11 tv:min-h-12 tv:min-w-12 flex items-center justify-center p-1.5 sm:p-2 rounded-full hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white gap-0.5">
                  <RotateCcw className="w-5 h-5 tv:w-6 tv:h-6" />
                  <span className="text-[10px] tv:text-xs font-black tabular-nums">10</span>
                </button>
              )}
              {live.hasDvr && !atLive && (
                <button type="button" data-tv-focus="true" onClick={() => seekRelative(10)} aria-label="Forward 10 seconds" title="Forward 10s"
                  className="min-h-11 min-w-11 tv:min-h-12 tv:min-w-12 flex items-center justify-center p-1.5 sm:p-2 rounded-full hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white gap-0.5">
                  <RotateCw className="w-5 h-5 tv:w-6 tv:h-6" />
                  <span className="text-[10px] tv:text-xs font-black tabular-nums">10</span>
                </button>
              )}
              {!isTv && (
                <div
                  className="tv:hidden relative flex items-center"
                  onMouseEnter={() => { clearTimeout(volTimerRef.current); setVolOpen(true); }}
                  onMouseLeave={() => { clearTimeout(volTimerRef.current); volTimerRef.current = setTimeout(() => setVolOpen(false), 250); }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      const coarse = window.matchMedia?.("(pointer: coarse)")?.matches;
                      if (coarse && !volOpen) { setVolOpen(true); return; }
                      mute();
                    }}
                    aria-label={muted ? "Unmute" : "Mute"}
                    className="min-h-11 min-w-11 flex items-center justify-center p-1.5 sm:p-2 rounded-full hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    {muted || volume === 0 ? <VolumeX className="w-5 h-5 sm:w-6 sm:h-6" /> : <Volume2 className="w-5 h-5 sm:w-6 sm:h-6" />}
                  </button>
                  {volOpen && (
                    <div className="ml-1 w-20 sm:w-24 flex items-center pr-2" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={muted ? 0 : volume}
                        onChange={(e) => setVol(e.target.value)}
                        aria-label="Volume"
                        className="hs-volume w-full cursor-pointer"
                        style={{ "--fill": `${Math.round((muted ? 0 : volume) * 100)}%` }}
                      />
                    </div>
                  )}
                </div>
              )}
              <button
                ref={goLiveBtnRef}
                type="button"
                data-tv-focus="true"
                onClick={goLive}
                aria-current={atLive ? "true" : undefined}
                aria-label={atLive ? "Watching live" : `Go live (${formatLiveDelay(live.behindSeconds)} behind)`}
                title={atLive ? "Watching live" : "Jump to live edge"}
                className={`shrink-0 min-h-11 tv:min-h-12 px-1.5 sm:px-2.5 tv:px-4 py-1 rounded-full inline-flex items-center gap-1 sm:gap-1.5 text-[11px] sm:text-sm tv:text-base font-bold tracking-wide transition-colors tv-low:transition-none focus:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                  atLive ? "cursor-default text-white" : "cursor-pointer bg-white/15 hover:bg-white/25 text-white"
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${atLive ? "bg-red-500" : "bg-white/55"}`} />
                {atLive ? "LIVE" : `GO LIVE -${formatLiveDelay(live.behindSeconds)}`}
              </button>
            </div>

            {/* Right group: Audio/Commentary, Captions, Quality, PiP, Cast/AirPlay, Scorecard, Watch Together, More live, Settings, Fullscreen */}
            <div className="flex items-center justify-end gap-0 sm:gap-1.5 min-w-0">
              {audioOptions.length > 1 && (
                <div className="relative shrink-0">
                  <button type="button" data-tv-focus="true" onClick={() => { setQOpen(false); setCOpen(false); setSOpen(false); setLOpen((o) => !o); }}
                    aria-haspopup="menu" aria-expanded={lOpen} aria-label="Audio commentary language"
                    className="min-h-11 min-w-11 tv:min-h-12 tv:min-w-12 flex items-center justify-center gap-1 px-2 rounded-full hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white">
                    <Languages className="w-5 h-5 tv:w-6 tv:h-6" />
                    {currentAudioLabel && <span className="text-[11px] tv:text-sm font-black uppercase">{currentAudioLabel}</span>}
                  </button>
                  {lOpen && (
                    <div role="menu" className={upMenuCls} style={menuStyle} onTouchMove={(e) => e.stopPropagation()}>
                      <p className="px-3 pt-2 pb-1 text-[10px] font-black uppercase tracking-widest text-gray-500">Audio language</p>
                      {audioOptions.map((l) => {
                        const selected = (languages?.length > 1) ? l.code === lang : l.key === activeAudioKey;
                        return (
                          <button key={l.key} type="button" role="menuitemradio" aria-checked={selected}
                            onClick={() => pickAudioOption(l)}
                            className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-white/10">
                            <span className="w-4 shrink-0">{selected && <Check className="w-4 h-4" />}</span>
                            <span className="flex-1">{l.label}</span>
                            <span className="text-[10px] text-gray-500 uppercase">{l.code}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {textTracks.length > 0 && (
                <div className="relative shrink-0">
                  <button type="button" data-tv-focus="true" onClick={() => { setQOpen(false); setLOpen(false); setSOpen(false); setCOpen((o) => !o); }}
                    aria-haspopup="menu" aria-expanded={cOpen} aria-label="Captions"
                    className={`min-h-11 min-w-11 tv:min-h-12 tv:min-w-12 flex items-center justify-center p-2 rounded-full hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white ${activeTextKey !== "off" ? "text-sky-400" : ""}`}>
                    <Captions className="w-5 h-5 tv:w-6 tv:h-6" />
                  </button>
                  {cOpen && (
                    <div role="menu" className={upMenuCls} style={menuStyle} onTouchMove={(e) => e.stopPropagation()}>
                      <p className="px-3 pt-2 pb-1 text-[10px] font-black uppercase tracking-widest text-gray-500">Captions</p>
                      <button type="button" role="menuitemradio" aria-checked={activeTextKey === "off"}
                        onClick={() => pickTextTrack(null)}
                        className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-white/10">
                        <span className="w-4 shrink-0">{activeTextKey === "off" && <Check className="w-4 h-4" />}</span>
                        <span className="flex-1">Off</span>
                      </button>
                      {textTracks.map((t) => (
                        <button key={t.key} type="button" role="menuitemradio" aria-checked={activeTextKey === t.key}
                          onClick={() => pickTextTrack(t)}
                          className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-white/10">
                          <span className="w-4 shrink-0">{activeTextKey === t.key && <Check className="w-4 h-4" />}</span>
                          <span className="flex-1">{t.label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {levels.length > 1 && (
                <button type="button" data-tv-focus="true" onClick={() => { setLOpen(false); setCOpen(false); setSOpen(false); setQOpen((o) => !o); }}
                  aria-label="Quality"
                  className="sm:hidden min-h-11 min-w-11 tv:min-h-12 tv:min-w-12 flex items-center justify-center p-2 rounded-full hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white">
                  <MonitorPlay className="w-5 h-5" />
                </button>
              )}

              {canPiP && !isTv && (
                <button
                  type="button"
                  onClick={togglePiP}
                  aria-label={isPiP ? "Exit Picture in Picture" : "Picture in Picture"}
                  title={isPiP ? "Exit Picture in Picture" : "Picture in Picture"}
                  className={`tv:hidden min-h-11 min-w-11 flex items-center justify-center p-2 rounded-full hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white ${isPiP ? "text-sky-400" : ""}`}>
                  <PictureInPicture2 className="w-5 h-5" />
                </button>
              )}

              {castMode && !isTv && (
                <button
                  type="button"
                  onClick={openCastPicker}
                  aria-label={castMode === "airplay" ? "AirPlay" : "Cast"}
                  title={castMode === "airplay" ? "AirPlay" : "Cast"}
                  className="tv:hidden min-h-11 min-w-9 sm:min-w-11 flex items-center justify-center p-1.5 sm:p-2 rounded-full hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white">
                  <Cast className="w-5 h-5" />
                </button>
              )}

              {partyActive && typeof onToggleReactionPicker === "function" && (
                <div className="relative shrink-0">
                  <button
                    type="button"
                    data-tv-focus="true"
                    onClick={() => { setQOpen(false); setLOpen(false); setCOpen(false); setSOpen(false); onToggleReactionPicker(); }}
                    aria-expanded={reactionPickerOpen}
                    aria-label="Send reaction"
                    title="Send reaction"
                    className={`min-h-11 min-w-9 sm:min-w-11 flex items-center justify-center p-1.5 sm:p-2 rounded-full hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white ${reactionPickerOpen ? "bg-white/15 text-amber-300" : ""}`}
                  >
                    <Smile className="w-5 h-5" />
                  </button>
                  <ReactionPicker
                    open={reactionPickerOpen}
                    coolingDown={reactionCoolingDown}
                    reactionIds={isSports ? SPORTS_REACTION_IDS : null}
                    onPick={onPickReaction}
                  />
                </div>
              )}

              {hasScorecard && !isTv && typeof onToggleScorecard === "function" && (
                <button
                  type="button"
                  onClick={() => {
                    setQOpen(false); setLOpen(false); setCOpen(false); setSOpen(false);
                    if (typeof document !== "undefined" && document.fullscreenElement) {
                      document.exitFullscreen?.().catch?.(() => {});
                    }
                    onToggleScorecard();
                  }}
                  aria-pressed={scorecardOpen}
                  aria-label={scorecardOpen ? "Hide Scorecard" : "Scorecard"}
                  title={scorecardOpen ? "Hide Scorecard" : "Live Scorecard"}
                  className={`tv:hidden min-h-11 min-w-9 sm:min-w-11 min-[560px]:px-2.5 flex items-center justify-center gap-1.5 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                    scorecardOpen ? "bg-sky-500/25 text-sky-300 ring-1 ring-sky-400/50" : "hover:bg-white/10 text-white"
                  }`}
                >
                  <ClipboardList className="w-5 h-5 shrink-0" />
                  <span className="hidden min-[560px]:inline text-xs font-bold whitespace-nowrap">Scorecard</span>
                </button>
              )}

              {typeof onOpenWatchTogether === "function" && (
                <button
                  type="button"
                  data-tv-focus="true"
                  onClick={() => { setQOpen(false); setLOpen(false); setCOpen(false); setSOpen(false); onOpenWatchTogether(); }}
                  aria-label="Watch Together"
                  title="Watch Together"
                  className={`min-h-11 min-w-9 sm:min-w-11 min-[900px]:px-2.5 flex items-center justify-center gap-1.5 rounded-full hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white ${partyActive ? "bg-amber-400/20 text-amber-300" : ""}`}
                >
                  <Users className="w-5 h-5 shrink-0" />
                  <span className="hidden min-[900px]:inline text-xs font-bold whitespace-nowrap">{partyActive ? "Party" : "Watch Together"}</span>
                </button>
              )}

              {hasMoreLive && typeof onOpenMoreLive === "function" && (
                <button
                  type="button"
                  data-tv-focus="true"
                  onClick={() => { setQOpen(false); setLOpen(false); setCOpen(false); setSOpen(false); onOpenMoreLive(); }}
                  aria-label="More live matches"
                  title="More live matches"
                  className="min-h-11 min-w-9 sm:min-w-11 min-[900px]:px-2.5 flex items-center justify-center gap-1.5 rounded-full hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <Tv className="w-5 h-5 shrink-0" />
                  <span className="hidden min-[900px]:inline text-xs font-bold whitespace-nowrap">More live</span>
                </button>
              )}

              {typeof onToggleAutoSwitch === "function" && (
                <div className="relative shrink-0">
                  <button
                    type="button"
                    data-tv-focus="true"
                    onClick={() => { setQOpen(false); setLOpen(false); setCOpen(false); setSOpen((o) => !o); }}
                    aria-haspopup="menu"
                    aria-expanded={sOpen}
                    aria-label="Live settings"
                    title="Live settings"
                    className="min-h-11 min-w-9 sm:min-w-11 tv:min-h-12 tv:min-w-12 flex items-center justify-center p-1.5 sm:p-2 rounded-full hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white">
                    <SlidersHorizontal className="w-5 h-5 tv:w-6 tv:h-6" />
                  </button>
                  {sOpen && (
                    <div role="menu" className={`${upMenuCls} w-56`} style={menuStyle} onTouchMove={(e) => e.stopPropagation()}>
                      <p className="px-3 pt-2 pb-1 text-[10px] font-black uppercase tracking-widest text-gray-500">Live settings</p>
                      <button type="button" role="menuitemcheckbox" aria-checked={autoSwitch}
                        onClick={() => onToggleAutoSwitch()}
                        className="w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-sm hover:bg-white/10">
                        <span>Auto switch servers</span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${autoSwitch ? "bg-emerald-500/20 text-emerald-300" : "bg-white/10 text-gray-400"}`}>
                          {autoSwitch ? "On" : "Off"}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              <button type="button" data-tv-focus="true" onClick={fullscreen} aria-label={full ? "Exit full screen" : "Full screen"}
                className="min-h-11 min-w-11 tv:min-h-12 tv:min-w-12 flex items-center justify-center p-1.5 sm:p-2 rounded-full hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white">
                {full ? <Minimize className="w-5 h-5 sm:w-6 sm:h-6 tv:w-7 tv:h-7" /> : <Maximize className="w-5 h-5 sm:w-6 sm:h-6 tv:w-7 tv:h-7" />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
