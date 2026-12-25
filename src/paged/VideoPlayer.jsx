import React, { useEffect, useRef, useState, useCallback, useMemo } from "react";
import Hls from "hls.js";
import PausedOverlay from "../components/PausedOverlay";
import PlayerProgressBar from "../components/PlayerProgressBar";
import OnlineSubtitles from "../components/OnlineSubtitles";
import SubtitleStyle, { loadSubStyle, saveSubStyle, subtitleCss } from "../components/SubtitleStyle";
import useWatchParty from "../hooks/useWatchParty";
import usePartyReactions from "../hooks/usePartyReactions";
import { buildLoginReturnUrl, getPartyAuthSession } from "../utils/partyAuth";
import ReactionLayer from "../components/party/ReactionLayer";
import ReactionPicker from "../components/party/ReactionPicker";
import { preloadReactionArtwork } from "../components/party/reactionCatalog";
import { detectLowEndDevice } from "../components/party/reactionEffects";
import ReadyCheck from "../components/party/ReadyCheck";
import PartyHistory from "../components/party/PartyHistory";
import { Avatar } from "../utils/avatars";
import { backendUrl as apiBase } from "../utils/api";
import { isNoticeUrl, isMovieboxUrl, getMovieboxSkipShort, getCachedMovieboxSkipShort } from "../utils/anchorTmdb";
import { parseThumbsVtt } from "../utils/thumbSprites";
import {
  getSavedQualityPref,
  saveQualityPref,
  pickPreferredLevelIndex,
  pickPreferredStreamVersion,
  pickAudioSwitchRecoveryTime,
} from "../utils/playerQuality";

const thumbsVttCache = new Map();
import {
  Settings, Zap,
  Volume1, Loader2, Check, Music, Layers, Activity, Languages,
  Timer, Captions, X as CloseIcon, UploadCloud, ListVideo, ChevronRight,
  Clock, Layers3, Sparkles, MonitorPlay, MessageSquare, ChevronUp, Plus,
  Lock, Unlock, Sun, Ratio, PictureInPicture2, Cast, Users, Copy, Crown, LogOut, Smile
} from "lucide-react";
// The main controls in JioHotstar's style (our own drawings, same names and props).
import {
  Play, Pause, Volume2, VolumeX, Maximize, Minimize, RotateCcw, RotateCw, SkipForward, ChevronLeft,
  ChevronsLeft, ChevronsRight,
} from "../components/playerIcons";

/* Hotstar-style content advisory from the title's genres, when the parent
   hasn't supplied one — a cosmetic line under the rating badge on start. */
const deriveAdvisory = (gs = []) => {
  const g = gs.map((x) => String(x).toLowerCase()).join(" ");
  const out = [];
  if (/action|war|adventure/.test(g)) out.push("Action Sequences");
  if (/crime|thriller|mystery/.test(g)) out.push("Some Violence");
  if (/horror/.test(g)) out.push("Scary Scenes");
  if (/comedy/.test(g)) out.push("Mild Language");
  if (/romance|drama/.test(g) && out.length < 2) out.push("Mature Themes");
  return (out.length ? out.slice(0, 3) : ["Moderate Themes"]).join(", ");
};

const formatTime = (seconds) => {
  if (isNaN(seconds) || seconds === Infinity) return "00:00";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  return `${m}:${s.toString().padStart(2, '0')}`;
};

// Browsers only render WebVTT in a <track>. Convert an SRT (or a header-less VTT)
// to WebVTT: add the WEBVTT header and turn "00:00:01,000" comma timestamps into
// "00:00:01.000" periods. Leaves an already-valid VTT untouched.
const toVtt = (text) => {
  const body = (text || "").replace(/\r+/g, "");
  if (/^\uFEFF?WEBVTT/i.test(body.trim())) return body;              // already VTT
  return "WEBVTT\n\n" + body.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2");
};

// Does an audio track match a preferred language (a name like "Hindi" or a code
// like "hin"/"hi")? Compares codes and names loosely so profile prefs "just work".
const NAME_TO_CODE = { hindi:"hin", tamil:"tam", telugu:"tel", kannada:"kan", malayalam:"mal", english:"eng", bengali:"ben", marathi:"mar", punjabi:"pan", gujarati:"guj", urdu:"urd", odia:"ori", konkani:"kok", assamese:"asm", nepali:"nep" };
const CODE_2_TO_3 = { hi:"hin", ta:"tam", te:"tel", kn:"kan", ml:"mal", en:"eng", bn:"ben", mr:"mar", pa:"pan", gu:"guj", ur:"urd", or:"ori", as:"asm", ne:"nep" };
const audioMatchesLang = (track, pref) => {
  if (!track || !pref) return false;
  const p = String(pref).toLowerCase().trim();
  const code = NAME_TO_CODE[p] || p;                    // "hindi" → "hin"
  const lang = (track.lang || "").toLowerCase();
  const name = (track.name || "").toLowerCase();
  return lang === code || lang === p || lang.slice(0, 2) === code.slice(0, 2)
      || name === p || (NAME_TO_CODE[name] && NAME_TO_CODE[name] === code);
};
const AUDIO_PREF_KEY = "preferred_audio_lang";
// Last sustained throughput (bits/s) — seeds the ABR estimate on the next load so
// the very first fragment is already the right quality. Separate keys for direct
// vs proxied so fast CDN movies don't trick proxied streams into starting at 1080p.
const BW_KEY = "hls_bw_estimate_v1";
const BW_KEY_PROXIED = "hls_bw_proxied_v1";
const PLAYER_PREFS_KEY = "anchorhd_player_prefs_v1";
const loadPlayerPrefs = () => {
  try { return JSON.parse(localStorage.getItem(PLAYER_PREFS_KEY) || "{}") || {}; } catch { return {}; }
};
const savePlayerPrefs = (patch) => {
  try {
    localStorage.setItem(PLAYER_PREFS_KEY, JSON.stringify({ ...loadPlayerPrefs(), ...patch }));
  } catch { /* ignore storage errors */ }
};
const ASPECT_MODES = [
  { id: "fit", label: "Fit", desc: "Original ratio" },
  { id: "fill", label: "Fill", desc: "Crop black bars" },
  { id: "stretch", label: "Stretch", desc: "Fill edges" },
  { id: "zoom", label: "Zoom", desc: "Cinema 20:9 zoom" },
];

// A stream we fetch through a proxy — the StreamX worker or the backend's CORS
// proxy — where every request costs an extra hop.
const isProxied = (u) => /workers\.dev\/\?url=|\/api\/hls-proxy\?|\/api\/hdplay4u\/|\/api\/ph\/master\/cf\//.test(u || "");
const isHlsUrl = (u) => Boolean(u && (u.includes(".m3u8") || /\/api\/(?:hls-proxy|hdplay4u\/(?:proxy|master|playlist)|ph\/master\/)/.test(u)));

// The languages a source names its per-language streams by ("Bastion Tamil HD 720P").
const SOURCE_LANG = /\b(English|Hindi|Tamil|Telugu|Malayalam|Kannada|Bengali|Marathi|Punjabi|Gujarati|Urdu|Odia)\b/i;

const getLanguageName = (track) => {
  if (!track) return "Unknown Audio";
  // both 2- and 3-letter ISO codes (our HLS uses 3-letter: kan, hin, tam…)
const langMap = {
  en: 'English', eng: 'English', english: 'English',
  hi: 'हिंदी', hin: 'हिंदी', hindi: 'हिंदी',
  bn: 'বাংলা', ben: 'বাংলা', bengali: 'বাংলা',
  ta: 'தமிழ்', tam: 'தமிழ்', tamil: 'தமிழ்',
  te: 'తెలుగు', tel: 'తెలుగు', telugu: 'తెలుగు',
  kn: 'ಕನ್ನಡ', kan: 'ಕನ್ನಡ', kannada: 'ಕನ್ನಡ',
  ml: 'മലയാളം', mal: 'മലയാളം', malayalam: 'മലയാളം',
  mr: 'मराठी', mar: 'मराठी', marathi: 'मराठी',
  pa: 'ਪੰਜਾਬੀ', pan: 'ਪੰਜਾਬੀ', punjabi: 'ਪੰਜਾਬੀ',
  ur: 'اردو', urd: 'اردو', urdu: 'اردو',
  gu: 'ગુજરાતી', guj: 'ગુજરાતી', gujarati: 'ગુજરાતી',
  kok: 'कोंकणी', konkani: 'कोंकणी',
  or: 'ଓଡ଼ିଆ', ori: 'ଓଡ଼ିଆ', odia: 'ଓଡ଼ିଆ',
  as: 'অসমীয়া', asm: 'অসমীয়া', assamese: 'অসমীয়া',
  ne: 'नेपाली', nep: 'नेपाली', nepali: 'नेपाली'
};
  const langCode = (track.lang || "").toLowerCase();
  const name = (track.name || "").trim();
  /* Always the language in its own script, however the source named the
     track. A source that labels a track "Hindi" (or "Tamil HD 720p") should
     still read हिंदी / தமிழ் here, the same as a track that only carries the
     "hin" code — so the audio menu looks the same wherever the stream came
     from. The source's wording is kept only when it names no known language
     (a real descriptive label, not a language). */
  if (langMap[langCode]) return langMap[langCode];        // the track's own code → native script
  const m = name.match(SOURCE_LANG);                      // a language word inside the source's label
  if (m) return langMap[m[1].toLowerCase()] || m[1];
  const generic = !name || /^(audio|track|stream|und|unknown)[\s_-]*\d*$/i.test(name);
  if (!generic && isNaN(name)) return name;               // a genuine non-language label
  if (langCode && langCode !== "und") return langCode.toUpperCase();
  return `Track ${(track.id ?? 0) + 1}`;
};

const resolveAudioCodeAndLabel = (track) => {
  if (!track) return null;
  const rawLang = String(track.lang || "").toLowerCase().trim();
  const rawName = String(track.name || "").trim();
  const m = rawName.match(SOURCE_LANG);
  const matchedWord = m ? m[1].toLowerCase() : "";
  const nameWord = rawName.toLowerCase();

  let code = "";
  if (rawLang && rawLang !== "und" && rawLang !== "unknown") {
    code = NAME_TO_CODE[rawLang] || CODE_2_TO_3[rawLang] || rawLang;
  } else if (matchedWord) {
    code = NAME_TO_CODE[matchedWord] || matchedWord;
  } else if (NAME_TO_CODE[nameWord]) {
    code = NAME_TO_CODE[nameWord];
  }

  if (!code) return null;
  const label = getLanguageName({ ...track, lang: code, name: rawName });
  if (!label || /^(unknown audio|track \d+|und)$/i.test(label.trim())) return null;
  return {
    audioLang: code.slice(0, 12),
    audioLabel: label.trim().slice(0, 24),
  };
};

// When a stream includes multiple audio tracks for the same language (e.g. 5.1 & Stereo),
// label them cleanly so viewers can tell them apart.
const formatAudioLabel = (track, allTracks = []) => {
  const base = getLanguageName(track);
  if (!track) return base;
  const dupCount = (allTracks || []).filter((x) => getLanguageName(x) === base).length;
  if (dupCount <= 1) return base;
  const rawName = String(track.name || "");
  const ch = String(track.attrs?.CHANNELS || track.channels || "").split("/")[0].trim();
  const paren = rawName.match(/\(([^)]+)\)/)?.[1]?.trim();
  let tag = "";
  if (/7\.1|8ch/i.test(rawName) || ch === "8") tag = "7.1";
  else if (/5\.1|6ch/i.test(rawName) || ch === "6") tag = "5.1";
  else if (/stereo|2\.0|2ch/i.test(rawName) || ch === "2") tag = "Stereo";
  else if (/mono|1\.0|1ch/i.test(rawName) || ch === "1") tag = "Mono";
  else if (paren && !base.toLowerCase().includes(paren.toLowerCase())) tag = paren;
  return tag && !base.includes(`(${tag})`) ? `${base} (${tag})` : base;
};

/* ── Audio languages ─────────────────────────────────────────────────────
   Some streams put each language in an audio group of its own, with the
   video listed once per group. hls.audioTracks names only the group playing
   now and audioTrack only switches within it, so the menu showed one
   language while another played, and picking a different one did nothing.
   allAudioTracks is every language; setAudioOption moves to the group that
   carries the one picked. A language listed in several groups appears once. */
const audioKey = (t) => `${String(t?.lang || "").toLowerCase()}|${String(t?.name || "").toLowerCase()}`;
const allAudio = (h) => {
  const list = (h?.allAudioTracks?.length ? h.allAudioTracks : h?.audioTracks) || [];
  const seen = new Set();
  return list.filter((t) => { const k = audioKey(t); if (seen.has(k)) return false; seen.add(k); return true; });
};
const playingAudioIndex = (h, list) => {
  const cur = (h?.audioTracks || [])[h?.audioTrack];
  return cur ? list.findIndex((t) => audioKey(t) === audioKey(cur)) : -1;
};
const pickAudio = (h, t) => {
  if (!h || !t) return false;
  if (typeof h.setAudioOption === "function" && h.setAudioOption(t)) return true;
  const i = (h.audioTracks || []).findIndex((x) => audioKey(x) === audioKey(t));
  if (i >= 0) { h.audioTrack = i; return true; }
  return false;
};

const VideoPlayer = ({ 
  src, 
  title, 
  onBackClick, 
  episodes = [], 
  onEpisodeClick, 
  currentEpisodeIndex,
  genres = [],
  logoUrl = "",
  quality = "",
  imdbRating = "0.0", // Prop passed from parent movieMeta
  year = "",          // Prop passed from parent movieMeta
  poster = "",        // TMDB poster (our-HLS playback)
  backdrop = "",      // TMDB backdrop (our-HLS playback)
  description = "",   // TMDB overview (our-HLS playback)
  inline = false,     // true → fill parent container (embedded in watch overlay); false → full viewport
  onProgress,         // optional (currentTime, duration) callback for resume/continue-watching
  startTime = 0,      // resume position (seconds) — seek here once the media loads
  preferredAudioLang = "",  // profile language (e.g. "Hindi") → auto-pick that audio track
  resumeAudioLang = "",     // per-title saved audio code (e.g. "kan") → overrides global pref
  onAudioInfo = null,       // optional ({ audioLang, audioLabel, multiLang }) when known/changed
  onRefreshSource,    // optional (atSeconds) → parent re-signs an expired stream URL
  sources = [],       // optional [{ name, url }] — other streams of the same title
  onSourceSelect,     // optional (source, atSeconds) → parent switches to it
  recommendations = [],       // optional titles for the paused overlay's "More Like This"
  onSelectRecommendation,     // optional (movie) → parent navigates to it
  maturityRating = "",        // e.g. "U/A 13+" — shown as a Hotstar-style badge on start
  contentAdvisory = "",       // e.g. "Some Violence, Action Sequences" — derived from genres if blank
  tmdbId = "",                // for Skip Intro / Next Episode: the title's real timings
  imdbId = "",
  drmClearKey = "",           // "KID:KEY" (hex) for ClearKey DASH (Cricfy premium servers)
  allowShort = false,         // true → skip short-notice (<180s) duration blocking for short clips
  episodeProgress = {},       // optional { [episodeIndex]: 0..1 } watched fraction per episode
  getNextSource = null,       // optional async (nextEpData) => streamUrl for preloading next episode
  watchParty = null,          // optional shared useWatchParty() controller
  partyTitleInfo = null,      // optional { id, slug, title, poster, type, season, episode }
  onPartyEpisodeSync = null,  // optional (partyTitle) => void when host switches episode
  onRequireLogin = null,      // optional (returnTo) => void when logged-out user clicks Watch together
  openPartyOnMount = false,   // open Watch together panel cleanly after party restart
  subtitles = null,           // optional [{ name, lang, url, isDefault }] for non-HLS sources (Castle / MP4)
  thumbsVttUrl = "",          // optional WebVTT storyboard URL (e.g. HDPlay4u seek thumbnails)
}) => {
  const videoRef = useRef(null);
  const containerRef = useRef(null);
  const hlsRef = useRef(null);
  const shakaRef = useRef(null);      // Shaka player for DASH + ClearKey (Cricfy premium)
  const didSeekRef = useRef(false);   // seek to startTime only once per source
  const appliedAudioRef = useRef(false);   // auto-pick preferred audio once per source
  const onAudioInfoRef = useRef(onAudioInfo);
  onAudioInfoRef.current = onAudioInfo;
  const resumeAudioLangRef = useRef(resumeAudioLang);
  resumeAudioLangRef.current = resumeAudioLang;
  const lastAudioReportKeyRef = useRef("");
  const pendingAutoSwitchUrlRef = useRef("");
  const appliedSubRef = useRef(false);     // auto-enable default subtitle once per source
  const langBarShownRef = useRef(false);   // show the audio-language bar once per source
  const langBarTimer = useRef(null);
  const previewRef = useRef(null);         // hidden <video> for scrub-thumbnail preview
  const previewHlsRef = useRef(null);
  const previewSeekTimer = useRef(null);
  const startTimeRef = useRef(startTime);
  startTimeRef.current = startTime;   // read by the loader effect without re-running it
  const showControlsRef = useRef(true);      // read inside timers without re-binding
  const tapRef = useRef({ t: 0, x: 0, id: 0, wasControlsVisible: true });
  const holdTimer = useRef(null);
  const heldRef = useRef(false);             // long-press speed boost is active
  const prevRateRef = useRef(1);
  const hideTimer = useRef(null);
  const lastTouchRef = useRef(0);            // suppress the click that follows a tap
  const nativeCleanupRef = useRef(null);     // listener teardown for the native-HLS path
  const nextPrefetchRef = useRef({ key: "", hls: null, video: null, aborted: false });
  const getNextSourceRef = useRef(getNextSource);
  getNextSourceRef.current = getNextSource;
  const pausedSinceRef = useRef(0);
  const lastPrefetchCheckTimeRef = useRef(0);
  const audioSwitchGuardRef = useRef({ active: false, at: 0, wasPlaying: false, timers: [] });
  const clearAudioSwitchGuard = useCallback(() => {
    const g = audioSwitchGuardRef.current;
    if (g?.timers?.length) g.timers.forEach((id) => clearTimeout(id));
    audioSwitchGuardRef.current = { active: false, at: 0, wasPlaying: false, timers: [] };
  }, []);
  const internalParty = useWatchParty();
  const party = watchParty || internalParty;
  const partyRef = useRef(party);
  partyRef.current = party;
  const partyActive = Boolean(party?.active);
  const partyActiveRef = useRef(partyActive);
  partyActiveRef.current = partyActive;
  const isPartyHost = Boolean(partyActive && party?.isHost);
  const isPartyGuest = Boolean(partyActive && !party?.isHost);
  const canPartyControl = !partyActive || Boolean(party?.canControl);
  const applyingPartyRef = useRef(false);
  const nudgeDirRef = useRef(0);
  const partyPlayTimerRef = useRef(null);
  const lastPartySeqRef = useRef(0);
  const lastPartyEpSyncRef = useRef("");
  const lastDebugLogRef = useRef(0);
  const needsPartySnapRef = useRef(false);
  const localLangSwitchRef = useRef(false);
  const [localLangOffsetSec, setLocalLangOffsetSec] = useState(0);
  const localLangOffsetRef = useRef(0);
  localLangOffsetRef.current = localLangOffsetSec;
  const syncVideoToPartyRef = useRef(null);
  const onPartyEpisodeSyncRef = useRef(onPartyEpisodeSync);
  onPartyEpisodeSyncRef.current = onPartyEpisodeSync;
  const [syncingParty, setSyncingParty] = useState(false);
  const syncingTimerRef = useRef(null);
  const [partyAuthUser, setPartyAuthUser] = useState(null);
  const [partyCodeInput, setPartyCodeInput] = useState("");
  const [partyBusy, setPartyBusy] = useState(false);
  const [partyCopied, setPartyCopied] = useState(false);
  const [partyPanelError, setPartyPanelError] = useState("");
  const partyCopiedTimerRef = useRef(null);
  const [showReactions, setShowReactions] = useState(() => loadPlayerPrefs().showReactions !== false);
  const [reactionEffects, setReactionEffects] = useState(() => {
    const saved = loadPlayerPrefs().reactionEffects;
    if (saved === "full" || saved === "simple") return saved;
    return detectLowEndDevice() ? "simple" : "full";
  });
  const [readyCheckBeforePlay, setReadyCheckBeforePlay] = useState(() => loadPlayerPrefs().readyCheckBeforePlay !== false);
  const readyCheckBeforePlayRef = useRef(readyCheckBeforePlay);
  readyCheckBeforePlayRef.current = readyCheckBeforePlay;
  const readyCheckRunRef = useRef(false);
  const [videoReadyForCheck, setVideoReadyForCheck] = useState(false);
  const [confirmTransferTo, setConfirmTransferTo] = useState(null); // { id, name }
  const [leavePromptOpen, setLeavePromptOpen] = useState(false);
  const partyReactions = usePartyReactions(
    (id, intensity, rid) => partyRef.current?.sendReaction?.(id, intensity, rid),
    { simpleEffects: reactionEffects === "simple" }
  );
  const partySetReactionListener = party?.setReactionListener;
  useEffect(() => {
    if (!partySetReactionListener) return undefined;
    partySetReactionListener(showReactions ? partyReactions.pushReactions : null);
    return () => partySetReactionListener(null);
  }, [partySetReactionListener, showReactions, partyReactions.pushReactions]);
  useEffect(() => {
    if (partyActive) preloadReactionArtwork();
  }, [partyActive]);
  useEffect(() => {
    let alive = true;
    getPartyAuthSession().then((u) => {
      if (alive && u?.loggedIn) setPartyAuthUser(u);
    });
    if (openPartyOnMount) {
      setShowSettings("party");
    }
    return () => { alive = false; };
  }, [openPartyOnMount]);
  const refreshRef = useRef(onRefreshSource);
  refreshRef.current = onRefreshSource;      // used by the loader effect without re-running it
  const mbSkipShortRef = useRef(getCachedMovieboxSkipShort());
  const activeIsMoviebox = useCallback((u = src) => {
    if (isMovieboxUrl(u)) return true;
    const match = (sources || []).find((s) => s?.url === u);
    return Boolean(match && (match.isMoviebox || /^MoviBox\b/i.test(match.name || "")));
  }, [src, sources]);
  useEffect(() => {
    let alive = true;
    getMovieboxSkipShort(apiBase).then((val) => {
      if (alive) mbSkipShortRef.current = !!val;
    }).catch(() => {});
    return () => { alive = false; };
  }, [src]);
  const shouldBlockNoticeDuration = (dur, isLive = false, u = src) => {
    if (allowShort || isLive || !(dur > 0)) return false;
    if (activeIsMoviebox(u)) return mbSkipShortRef.current ? dur < 30 : false;
    return dur < 30 || dur < 180;
  };
  
  // Basic State
  const [isPlaying, setIsPlaying] = useState(false);
  const isPlayingRef = useRef(false);
  /* Up while the paused details screen is showing: every control hides then,
     leaving the details and a progress strip (PausedOverlay). */
  const [pausedDetails, setPausedDetails] = useState(false);
  isPlayingRef.current = isPlaying;
  useEffect(() => {
    pausedSinceRef.current = isPlaying ? 0 : Date.now();
  }, [isPlaying]);
  const [isBuffering, setIsBuffering] = useState(true);
  const [showBuffering, setShowBuffering] = useState(() => !src);
  useEffect(() => {
    if (!isBuffering && src) { setShowBuffering(false); return undefined; }
    const t = setTimeout(() => setShowBuffering(true), src ? 400 : 0);
    return () => clearTimeout(t);
  }, [isBuffering, src]);
  const [currentTime, setCurrentTime] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [duration, setDuration] = useState(0);
  const [showControls, setShowControls] = useState(true);
  const [isFullScreen, setIsFullScreen] = useState(false);
  /* iPhone Safari has no fullscreen for anything but the bare <video>, which
     would trade our controls and language bar for Apple's. There the player is
     made fullscreen with CSS instead, and turned on its side while the phone
     is held upright — the "rotated" state everything touch-related reads. */
  const [cssFullScreen, setCssFullScreen] = useState(false);
  const [portrait, setPortrait] = useState(() => typeof window !== "undefined" && window.innerHeight > window.innerWidth);
  const rotated = cssFullScreen && portrait;
  const rotatedRef = useRef(false);
  rotatedRef.current = rotated;
  // Where a touch is along the player's own width, rotated or not.
  const alongPlayer = useCallback((pt, rect) => (rotatedRef.current
    ? { pos: (pt?.clientY ?? 0) - rect.top, len: rect.height }
    : { pos: (pt?.clientX ?? 0) - rect.left, len: rect.width }), []);
  const [volume, setVolume] = useState(() => {
    const v = Number(loadPlayerPrefs().volume);
    return Number.isFinite(v) && v >= 0 && v <= 1 ? v : 1;
  });
  const [isMuted, setIsMuted] = useState(() => Boolean(loadPlayerPrefs().isMuted));
  const [autoMutedNotice, setAutoMutedNotice] = useState(false);
  useEffect(() => { if (!isMuted) setAutoMutedNotice(false); }, [isMuted]);
  const [showVolumeSlider, setShowVolumeSlider] = useState(false);
  /* On a phone the slider closes itself 3 s after the last touch on it; with a
     mouse it follows hover instead, so this only runs from touch paths. */
  const volumeHideRef = useRef(0);
  const armVolumeHide = () => {
    if (!window.matchMedia?.("(hover: none)").matches) return;
    clearTimeout(volumeHideRef.current);
    volumeHideRef.current = setTimeout(() => setShowVolumeSlider(false), 3000);
  };

  // HLS/Track State
  const [levels, setLevels] = useState([]);
  const [currentLevel, setCurrentLevel] = useState(-1);
  const [playingLevel, setPlayingLevel] = useState(-1);
  const [qualityPref, setQualityPref] = useState(getSavedQualityPref);
  const qualityPrefRef = useRef(qualityPref);
  qualityPrefRef.current = qualityPref;
  const userPinnedQualityRef = useRef(false);
  const streamQualityAppliedRef = useRef("");
  const [audioTracks, setAudioTracks] = useState([]);
  const [currentAudioTrackId, setCurrentAudioTrackId] = useState(-1);
  const [subtitleTracks, setSubtitleTracks] = useState([]);
  const [currentSubtitleId, setCurrentSubtitleId] = useState(-1);
  const [externalSubUrl, setExternalSubUrl] = useState(null);
  const [externalSubLabel, setExternalSubLabel] = useState("Uploaded");   // or the online one's language
  const [onlineSubId, setOnlineSubId] = useState("");
  const [providerSubUrl, setProviderSubUrl] = useState("");
  const providerSubSeqRef = useRef(0);
  const activeSourceSubtitles = useMemo(() => {
    if (Array.isArray(subtitles) && subtitles.length) return subtitles;
    const cur = (sources || []).find((s) => s?.url === src);
    return Array.isArray(cur?.subtitles) ? cur.subtitles : [];
  }, [subtitles, sources, src]);
  const extraProviderSubs = useMemo(
    () => (subtitleTracks.length > 0 ? [] : activeSourceSubtitles.filter((s) => s?.url)),
    [subtitleTracks.length, activeSourceSubtitles],
  );
  // How subtitles look, sit and are timed — chosen in the Subtitles window, kept across visits.
  const [subStyle, setSubStyleState] = useState(loadSubStyle);
  const setSubStyle = (s) => { setSubStyleState(s); saveSubStyle(s); };
  const subStyleRef = useRef(subStyle);
  subStyleRef.current = subStyle;
  const cueShift = useRef(new WeakMap());   // cue → the sync delay already applied to it
  const [showSettings, setShowSettings] = useState(null);
  const openerBtnRef = useRef(null);
  const prevPanelOpenRef = useRef(false);
  const [playbackRate, setPlaybackRate] = useState(() => {
    const r = Number(loadPlayerPrefs().playbackRate);
    return [0.5, 0.75, 1, 1.25, 1.5, 2].includes(r) ? r : 1;
  });
  const playbackRateRef = useRef(playbackRate);
  playbackRateRef.current = playbackRate;
  const [autoSkipIntro, setAutoSkipIntro] = useState(() => Boolean(loadPlayerPrefs().autoSkipIntro));
  const [autoSkipRecap, setAutoSkipRecap] = useState(() => Boolean(loadPlayerPrefs().autoSkipRecap));
  const [autoSkipCredits, setAutoSkipCredits] = useState(() => Boolean(loadPlayerPrefs().autoSkipCredits));
  const [autoPlayNext, setAutoPlayNext] = useState(() => {
    const v = loadPlayerPrefs().autoPlayNext;
    return v === undefined ? true : Boolean(v);
  });
  const [previewHasFrame, setPreviewHasFrame] = useState(false);  // hide black until a frame decodes
  const handlePreviewReady = useCallback(() => setPreviewHasFrame(true), []);
  const [showLangBar, setShowLangBar] = useState(false);   // Hotstar-style audio-language chooser on load
  const [langIntro, setLangIntro] = useState(false);       // intro phase: only the bar shows, controls stay hidden
  const [showRating, setShowRating] = useState(false);     // Hotstar-style rating/advisory card on start
  const [showMoreLike, setShowMoreLike] = useState(false); // "More Like This" grid overlay
  useEffect(() => {
    const open = Boolean(showSettings || showMoreLike);
    if (prevPanelOpenRef.current && !open) {
      try { openerBtnRef.current?.focus?.({ preventScroll: true }); } catch { /* ignore focus error */ }
    }
    prevPanelOpenRef.current = open;
  }, [showSettings, showMoreLike]);
  const ratingShownRef = useRef(false);
  const [selectedSeason, setSelectedSeason] = useState(null); // season tab in the episodes panel
  const [seekFlash, setSeekFlash] = useState(null);   // {side:'back'|'fwd', secs} double-tap ripple
  const [speedBoost, setSpeedBoost] = useState(false);// long-press 2x indicator
  const [reconnecting, setReconnecting] = useState(false);  // recovering from a drop
  const [locked, setLocked] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [lockHint, setLockHint] = useState(false);
  const unlockTimerRef = useRef(null);
  const lockHintTimerRef = useRef(null);
  const lastLockTouchRef = useRef(0);
  const showLockHint = useCallback((ms = 2000) => {
    setLockHint(true);
    clearTimeout(lockHintTimerRef.current);
    if (ms > 0) {
      lockHintTimerRef.current = setTimeout(() => setLockHint(false), ms);
    }
  }, []);
  const hideLockHint = useCallback(() => {
    clearTimeout(lockHintTimerRef.current);
    setLockHint(false);
  }, []);
  const [brightnessDim, setBrightnessDim] = useState(0); // 0..0.75 dimming overlay
  const [swipeHud, setSwipeHud] = useState(null); // { kind, text }
  const swipeHudTimerRef = useRef(null);
  const swipeRef = useRef(null);
  const pinchRef = useRef(null);
  const [aspectMode, setAspectMode] = useState(() => {
    const m = loadPlayerPrefs().aspectMode;
    return ["fit", "fill", "stretch", "zoom"].includes(m) ? m : "fit";
  });
  const aspectModeRef = useRef(aspectMode);
  aspectModeRef.current = aspectMode;
  const applyAspectMode = useCallback((mode) => {
    setAspectMode(mode);
    savePlayerPrefs({ aspectMode: mode });
  }, []);
  const [canPiP, setCanPiP] = useState(false);
  const [isPiP, setIsPiP] = useState(false);
  const [castMode, setCastMode] = useState(null);
  const bumpControlsRef = useRef(null);
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    let cancelled = false;
    let watchId = null;
    const syncCapabilities = () => {
      if (cancelled) return;
      let pipOk = false;
      try {
        pipOk = Boolean(
          (document.pictureInPictureEnabled && typeof v.requestPictureInPicture === "function")
          || (typeof v.webkitSupportsPresentationMode === "function" && v.webkitSupportsPresentationMode("picture-in-picture")),
        );
      } catch { /* ignore PiP check error */ }
      setCanPiP(pipOk);
    };
    syncCapabilities();
    try {
      if (typeof v.webkitShowPlaybackTargetPicker === "function") {
        setCastMode("airplay");
      } else if (v.remote && typeof v.remote.prompt === "function") {
        if (typeof v.remote.watchAvailability === "function") {
          v.remote.watchAvailability((avail) => {
            if (!cancelled) setCastMode(avail ? "remote" : null);
          }).then((id) => {
            watchId = id;
          }).catch(() => {
            if (!cancelled) setCastMode("remote");
          });
        } else {
          setCastMode("remote");
        }
      }
    } catch { /* ignore remote playback error */ }

    const onEnterPiP = () => { setIsPiP(true); setShowSettings(null); };
    const onLeavePiP = () => { setIsPiP(false); bumpControlsRef.current?.(true); };
    const onWebkitMode = () => {
      try {
        const pip = v.webkitPresentationMode === "picture-in-picture";
        setIsPiP(pip);
        if (pip) setShowSettings(null);
        else bumpControlsRef.current?.(true);
      } catch { /* ignore webkit presentation error */ }
    };
    const onAirplayAvail = (e) => {
      if (!cancelled && e?.availability) {
        setCastMode(e.availability === "available" ? "airplay" : null);
      }
    };
    v.addEventListener("loadedmetadata", syncCapabilities);
    v.addEventListener("enterpictureinpicture", onEnterPiP);
    v.addEventListener("leavepictureinpicture", onLeavePiP);
    v.addEventListener("webkitpresentationmodechanged", onWebkitMode);
    v.addEventListener("webkitplaybacktargetavailabilitychanged", onAirplayAvail);
    return () => {
      cancelled = true;
      v.removeEventListener("loadedmetadata", syncCapabilities);
      v.removeEventListener("enterpictureinpicture", onEnterPiP);
      v.removeEventListener("leavepictureinpicture", onLeavePiP);
      v.removeEventListener("webkitpresentationmodechanged", onWebkitMode);
      v.removeEventListener("webkitplaybacktargetavailabilitychanged", onAirplayAvail);
      try {
        if (watchId != null) v.remote?.cancelWatchAvailability?.(watchId)?.catch?.(() => {});
      } catch { /* ignore cancel error */ }
    };
  }, []);

  const togglePiP = async () => {
    const v = videoRef.current;
    if (!v) return;
    try {
      if (document.pictureInPictureElement === v) {
        await document.exitPictureInPicture?.();
      } else if (document.pictureInPictureEnabled && typeof v.requestPictureInPicture === "function") {
        await v.requestPictureInPicture();
      } else if (typeof v.webkitSetPresentationMode === "function") {
        const next = v.webkitPresentationMode === "picture-in-picture" ? "inline" : "picture-in-picture";
        v.webkitSetPresentationMode(next);
      }
    } catch { /* ignore PiP error */ }
  };

  const openCastPicker = async () => {
    const v = videoRef.current;
    if (!v) return;
    try {
      if (typeof v.webkitShowPlaybackTargetPicker === "function") {
        v.webkitShowPlaybackTargetPicker();
      } else if (v.remote && typeof v.remote.prompt === "function") {
        await v.remote.prompt();
      }
    } catch { /* ignore cast picker error */ }
  };
  useEffect(() => () => {
    clearTimeout(unlockTimerRef.current);
    clearTimeout(lockHintTimerRef.current);
    clearTimeout(swipeHudTimerRef.current);
    clearTimeout(partyPlayTimerRef.current);
    clearTimeout(syncingTimerRef.current);
    clearTimeout(partyCopiedTimerRef.current);
  }, []);

  // Normalization
  const currentIndex = Number(currentEpisodeIndex);
  const hasPrevEpisode = Array.isArray(episodes) && currentIndex > 0;
  const hasNextEpisode = Array.isArray(episodes) && currentIndex < episodes.length - 1;
  const epSeason = (ep) => ep.season_number || ep.season || 1;
  const seasonNumbers = [...new Set((episodes || []).map((e) => e.season_number || e.season || 1))].sort((a, b) => a - b);
  const currentSeason = episodes[currentIndex]?.season_number || episodes[currentIndex]?.season || 1;
  const activeSeason = selectedSeason != null ? selectedSeason : currentSeason;
  const prevEpData = hasPrevEpisode ? episodes[currentIndex - 1] : null;
  const nextEpData = hasNextEpisode ? episodes[currentIndex + 1] : null;

  // Current episode for the S·E badge (series only; movies show nothing).
  const isSeries = Array.isArray(episodes) && episodes.length > 0;
  const currentEp = isSeries ? (episodes[currentIndex] || null) : null;
  const currentEpNum = currentEp?.episodeNumberInSeason || currentEp?.episode || currentEp?.episode_number || (currentIndex + 1);

  /* Languages that come as separate streams. A source like Bastion sends one
     stream per language and quality ("Bastion Tamil HD 720P"), audio built in,
     so there is nothing inside the stream for the language bar or the menus
     to read. Those versions arrive as `sources`; read from their names, they
     are offered exactly like audio tracks — the bar on start, the Audio menu,
     the qualities of the current language — and picking one carries on from
     the same second in the other stream. */
  const versions = (sources || []).map((s) => {
    const m = (s?.name || "").match(SOURCE_LANG);
    if (!m) return null;
    const lang = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase();
    const height = Number(((s.name || "").match(/(\d{3,4})\s*p\b/i) || [])[1]) || 0;
    return { ...s, lang, height };
  }).filter(Boolean);
  const playingVersion = versions.find((v) => v.url === src) || null;
  const langOptions = [];
  if (playingVersion && audioTracks.length <= 1) {
    for (const v of versions) {
      if (langOptions.some((o) => o.lang === v.lang)) continue;
      const same = versions.filter((x) => x.lang === v.lang);
      // Same quality as what is playing, else the best matching saved quality this language has.
      langOptions.push(same.find((x) => x.height === playingVersion.height)
        || pickPreferredStreamVersion(same, qualityPrefRef.current)
        || same.reduce((a, b) => (b.height > a.height ? b : a)));
    }
  }
  const streamLangs = langOptions.length > 1;
  /* A stream with several audio tracks can still be missing languages that
     other streams of the title have — MoviBox's Tamil dub as an MP4 beside
     its Telugu+Hindi stream. Those are offered after the tracks; picking one
     switches stream at the same second. One per language, the best quality. */
  const extraLangs = [];
  if (audioTracks.length > 1) {
    for (const v of versions) {
      if (v.url === src || extraLangs.some((o) => o.lang === v.lang)) continue;
      if (audioTracks.some((t) => audioMatchesLang(t, v.lang))) continue;
      extraLangs.push(versions.filter((x) => x.lang === v.lang && x.url !== src).reduce((a, b) => (b.height > a.height ? b : a)));
    }
  }
  /* A per-language stream (MoviBox's MP4s, India4Movies' / HDHub4u's /
     1TamilMV's MKVs) is named by an English word ("Tamil"). Shown everywhere
     in the language's own script — தமிழ், తెలుగు, हिंदी — exactly as an audio
     track inside a stream is, so every menu reads the same whatever the
     source. */
  const versionLangName = (v) => getLanguageName({ name: v.lang, lang: NAME_TO_CODE[v.lang.toLowerCase()] || "" });
  const extraLangName = versionLangName;
  const streamQualities = streamLangs
    ? versions.filter((v) => v.lang === playingVersion.lang)
        .filter((v, i, a) => a.findIndex((x) => x.height === v.height) === i)
        .sort((a, b) => b.height - a.height)
    : [];
  const switchVersion = (v, remember = true) => {
    if (!v || v.url === src) return;
    if (remember) { try { localStorage.setItem(AUDIO_PREF_KEY, v.lang); } catch { /* ignore */ } }
    if (partyActiveRef.current) {
      needsPartySnapRef.current = true;
      localLangSwitchRef.current = true;
      setSyncingParty(true);
      clearTimeout(syncingTimerRef.current);
      syncingTimerRef.current = setTimeout(() => setSyncingParty(false), 3500);
    }
    const at = partyActiveRef.current && partyRef.current?.state
      ? Math.max(0, partyRef.current.computeDesiredPosition() + localLangOffsetRef.current)
      : (videoRef.current?.currentTime || 0);
    onSourceSelect?.(v, at);
  };

  // Per-episode TMDB still — same field logic as WatchPage. Returns "" when the
  // episode has no still, so we never fall back to the wrong series/movie poster.
  const epStill = (ep) => ep?.thumbnail
    || (ep?.still_path ? (ep.still_path.startsWith("http") ? ep.still_path : `https://image.tmdb.org/t/p/w300${ep.still_path}`) : "");
  /* An episode's line under its title, Hotstar-style: "S1 E2 • 25 Sep 2026 • 52m".
     The date and length are left out when TMDB has none. */
  const epNumber = (ep, i) => ep?.episodeNumberInSeason || ep?.episode || ep?.episode_number || (i + 1);
  const epLine = (ep, i) => {
    const parts = [`S${epSeason(ep, i)} E${epNumber(ep, i)}`];
    const d = ep?.air_date ? new Date(`${String(ep.air_date).slice(0, 10)}T00:00:00`) : null;
    if (d && !isNaN(d)) parts.push(d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }));
    const m = Number(ep?.runtime) || 0;
    if (m) parts.push(m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}` : `${m}m`);
    return parts.join(" • ");
  };
  const [showNextCard, setShowNextCard] = useState(false);   // the next episode's card, on hovering Next Episode
  const nextCardTimer = useRef(null);
  const holdNextCard = (on) => {
    clearTimeout(nextCardTimer.current);
    if (on) setShowNextCard(true);
    else nextCardTimer.current = setTimeout(() => setShowNextCard(false), 200);   // time to move onto the card
  };
  const playPrev = () => {
    setShowNextCard(false);
    if (isPartyGuest) return;
    if (hasPrevEpisode && prevEpData) {
      onEpisodeClick(prevEpData, currentIndex - 1);
      if (isPartyHost && !applyingPartyRef.current) {
        party.sendAction("episode", {
          title: {
            id: String(tmdbId || imdbId || partyTitleInfo?.id || partyTitleInfo?.slug || title || "title"),
            slug: partyTitleInfo?.slug,
            title,
            type: "tv",
            season: epSeason(prevEpData, currentIndex - 1),
            episode: epNumber(prevEpData, currentIndex - 1),
          },
          position: 0,
        });
      }
    }
  };
  const playNext = () => {
    setShowNextCard(false);
    if (isPartyGuest) return;
    if (hasNextEpisode) {
      onEpisodeClick(nextEpData, currentIndex + 1);
      if (isPartyHost && !applyingPartyRef.current) {
        party.sendAction("episode", {
          title: {
            id: String(tmdbId || imdbId || partyTitleInfo?.id || partyTitleInfo?.slug || title || "title"),
            slug: partyTitleInfo?.slug,
            title,
            type: "tv",
            season: epSeason(nextEpData, currentIndex + 1),
            episode: epNumber(nextEpData, currentIndex + 1),
          },
          position: 0,
        });
      }
    }
  };

  /* ── Skip Intro, and Next Episode at the credits ──────────────────────
     Where this title's (or this episode's) intro, recap and credits really
     are, from community timing databases (our /api/skip). The button shows
     only while the intro or recap is on screen; the next episode's card
     comes up bottom-right as the credits begin — or in the last half-minute
     when nobody has timed them — and plays it when its count runs out. */
  const [segments, setSegments] = useState(null);
  useEffect(() => {
    setSegments(null);
    if (!tmdbId && !imdbId) return undefined;
    let alive = true;
    const qs = new URLSearchParams({ tmdb: String(tmdbId || ""), imdb: String(imdbId || "") });
    if (isSeries) { qs.set("type", "tv"); qs.set("season", String(currentSeason)); qs.set("episode", String(currentEpNum)); }
    fetch(`${apiBase}/api/skip/segments?${qs}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive && d?.found) setSegments(d); })
      .catch(() => {});
    return () => { alive = false; };
  }, [tmdbId, imdbId, isSeries, currentSeason, currentEpNum]);

  // The span playing now, if it is one worth skipping. Not in its last moment.
  const skipSpan = (() => {
    if (!segments || !duration) return null;
    for (const [kind, label] of [["intro", "Skip Intro"], ["recap", "Skip Recap"]]) {
      const sp = segments[kind];
      const end = Math.min(sp?.end ?? 0, duration - 1);
      if (sp && end > sp.start && currentTime >= sp.start && currentTime < end - 0.5) return { label, end };
    }
    return null;
  })();
  const skipTo = (t) => {
    if (isPartyGuest || !canPartyControl) return;
    jumpToTime(t, { autoResume: true });
  };

  const segmentMarkers = useMemo(() => {
    if (!segments || !(duration > 0)) return [];
    const list = [];
    for (const [kind, label] of [["intro", "Intro"], ["recap", "Recap"], ["credits", "Credits"]]) {
      const sp = segments[kind];
      if (!sp || !(sp.start >= 0)) continue;
      const start = Math.max(0, Math.min(duration, Number(sp.start) || 0));
      const end = Math.max(start, Math.min(duration, Number(sp.end) || duration));
      if (end <= start) continue;
      list.push({
        kind,
        label,
        start,
        end,
        leftPct: (start / duration) * 100,
        widthPct: Math.max(0.6, ((end - start) / duration) * 100),
      });
    }
    return list;
  }, [segments, duration]);

  const handledAutoSkipRef = useRef(new Set());
  const skipToastTimerRef = useRef(null);
  const [skipToast, setSkipToast] = useState(null); // { kind, label, start }
  useEffect(() => {
    handledAutoSkipRef.current = new Set();
    setSkipToast(null);
    clearTimeout(skipToastTimerRef.current);
  }, [src, currentIndex]);
  useEffect(() => () => clearTimeout(skipToastTimerRef.current), []);

  // When the end card comes up: at the credits, if they are timed and fall inside this file.
  const creditsAt = segments?.credits && duration && segments.credits.start < duration - 5 && segments.credits.start > duration * 0.5
    ? segments.credits.start : (duration ? Math.max(0, duration - 30) : Infinity);
  const [endCardDismissed, setEndCardDismissed] = useState(false);
  const [movieEnded, setMovieEnded] = useState(false);
  const [sleepTimer, setSleepTimer] = useState(null); // null | "episode" | { mins, endsAt }
  const [sleepNow, setSleepNow] = useState(() => Date.now());
  useEffect(() => {
    if (!sleepTimer || sleepTimer === "episode" || isPartyGuest) return undefined;
    const ms = Math.max(0, sleepTimer.endsAt - Date.now());
    const fire = setTimeout(() => {
      try { videoRef.current?.pause?.(); } catch { /* ignore */ }
      setSleepTimer(null);
    }, ms);
    const tick = setInterval(() => setSleepNow(Date.now()), 30000);
    return () => { clearTimeout(fire); clearInterval(tick); };
  }, [sleepTimer, isPartyGuest]);
  useEffect(() => { setEndCardDismissed(false); setMovieEnded(false); }, [src, currentIndex]);
  useEffect(() => { if (!showMoreLike) setMovieEnded(false); }, [showMoreLike]);
  const showEndCard = !isPartyGuest && hasNextEpisode && !!nextEpData && !!duration && currentTime >= creditsAt && !endCardDismissed && sleepTimer !== "episode";
  const NEXT_COUNT = 10;
  const [endCount, setEndCount] = useState(NEXT_COUNT);
  useEffect(() => {
    if (!showEndCard || !autoPlayNext) { setEndCount(NEXT_COUNT); return undefined; }
    if (!isPlaying) return undefined;   // paused: the count waits too
    const id = setInterval(() => setEndCount((c) => c - 1), 1000);
    return () => clearInterval(id);
  }, [showEndCard, autoPlayNext, isPlaying]);
  useEffect(() => {
    if (autoPlayNext && showEndCard && endCount <= 0) { setEndCardDismissed(true); playNext(); }
  }, [autoPlayNext, showEndCard, endCount]);   // eslint-disable-line react-hooks/exhaustive-deps

  // A1: Prefetch next episode manifest + first 2-3 segments on direct streams near credits/last 2 min
  const destroyNextPrefetch = useCallback(() => {
    const p = nextPrefetchRef.current;
    p.aborted = true;
    if (p.hls) { try { p.hls.destroy(); } catch { /* ignore */ } p.hls = null; }
    if (p.video) {
      try { p.video.removeAttribute("src"); p.video.load?.(); } catch { /* ignore */ }
      p.video = null;
    }
    p.key = "";
  }, []);

  useEffect(() => () => destroyNextPrefetch(), [destroyNextPrefetch, src, currentIndex]);

  useEffect(() => {
    const cur = lastPrefetchCheckTimeRef.current;
    lastPrefetchCheckTimeRef.current = currentTime;
    const pref = nextPrefetchRef.current;
    // Destroy prefetch if user sought backwards significantly
    if (pref.key && cur - currentTime > 5) {
      destroyNextPrefetch();
      return;
    }
    if (!hasNextEpisode || !nextEpData || !(duration > 0) || !src || isProxied(src)) return;
    const isPhone = typeof window !== "undefined" && Math.min(window.innerWidth, window.innerHeight) <= 820;
    let saveData = false;
    try { saveData = Boolean(navigator.connection?.saveData); } catch { /* ignore */ }
    if (isPhone && saveData) return;
    const pausedLong = !isPlaying && pausedSinceRef.current > 0 && (Date.now() - pausedSinceRef.current > 15000);
    if (pausedLong) return;

    const triggerAt = Math.min(creditsAt, Math.max(0, duration - 120));
    if (currentTime < triggerAt) return;

    const key = `${src}|${currentIndex}`;
    if (pref.key === key) return;
    destroyNextPrefetch();
    const state = { key, hls: null, video: null, aborted: false };
    nextPrefetchRef.current = state;

    const resolveUrl = async () => {
      try {
        if (typeof getNextSourceRef.current === "function") {
          return await getNextSourceRef.current(nextEpData);
        }
        const cand = nextEpData?.playUrl || nextEpData?.hls_url || nextEpData?.direct_url || "";
        return /^https?:/i.test(cand) ? cand : null;
      } catch {
        return null;
      }
    };

    resolveUrl().then((nextUrl) => {
      if (state.aborted || nextPrefetchRef.current !== state) return;
      if (!nextUrl || isProxied(nextUrl) || !isHlsUrl(nextUrl) || !Hls.isSupported()) return;
      const q = nextUrl.includes("?") ? nextUrl.slice(nextUrl.indexOf("?") + 1) : "";
      const pcfg = { maxBufferLength: 6, maxMaxBufferLength: 8, startLevel: 0, autoStartLoad: false };
      if (q) {
        class NextPrefetchTokenLoader extends Hls.DefaultConfig.loader {
          load(context, config, callbacks) {
            if (context?.url && !context.url.includes("?")) context.url += "?" + q;
            super.load(context, config, callbacks);
          }
        }
        pcfg.loader = NextPrefetchTokenLoader;
      }
      const hv = document.createElement("video");
      hv.muted = true;
      hv.playsInline = true;
      hv.preload = "none";
      const nh = new Hls(pcfg);
      state.video = hv;
      state.hls = nh;
      let frags = 0;
      nh.on(Hls.Events.MANIFEST_PARSED, () => {
        if (state.aborted) return;
        try {
          let sd = false;
          try { sd = Boolean(navigator.connection?.saveData); } catch { /* ignore */ }
          const prefIdx = pickPreferredLevelIndex(nh.levels, qualityPrefRef.current, { saveData: sd });
          nh.currentLevel = prefIdx >= 0 ? prefIdx : -1;
          nh.startLoad(0);
        } catch { /* ignore */ }
      });
      nh.on(Hls.Events.FRAG_BUFFERED, () => {
        frags += 1;
        if (frags >= 2) {
          try { nh.stopLoad(); } catch { /* ignore */ }
        }
      });
      nh.loadSource(nextUrl);
      nh.attachMedia(hv);
    });
  }, [hasNextEpisode, nextEpData, duration, creditsAt, currentTime, src, currentIndex, isPlaying, destroyNextPrefetch]);
  // The episode playing is centered inside the episode list itself without scrolling outer containers.
  const epListRef = useRef(null);
  const currentEpRowRef = useRef(null);
  useEffect(() => {
    if (showSettings !== 'episodes') return;
    const t = setTimeout(() => {
      const list = epListRef.current;
      const row = currentEpRowRef.current;
      if (!list || !row) return;
      const delta = row.getBoundingClientRect().top - list.getBoundingClientRect().top;
      list.scrollTop = Math.max(0, list.scrollTop + delta - (list.clientHeight - row.offsetHeight) / 2);
    }, 50);
    return () => clearTimeout(t);
  }, [showSettings, activeSeason]);

  // New Feature: Auto-Play Logic
  const progressCbRef = useRef(onProgress);
  progressCbRef.current = onProgress;

  useEffect(() => {
    const flushProgress = () => {
      const v = videoRef.current;
      if (v && v.duration > 0 && progressCbRef.current) {
        progressCbRef.current(v.currentTime, v.duration, { immediate: true });
      }
    };
    const onVis = () => {
      if (document.visibilityState === "hidden") flushProgress();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      flushProgress();
    };
  }, []);

  const handleVideoEnd = useCallback(() => {
    const v = videoRef.current;
    if (v && v.duration > 0 && progressCbRef.current && !isPartyGuest) {
      progressCbRef.current(v.duration, v.duration, { immediate: true });
    }
    if (sleepTimer === "episode" && !isPartyGuest) {
      try { videoRef.current?.pause?.(); } catch { /* ignore */ }
      setSleepTimer(null);
      return;
    }
    if (hasNextEpisode) {
      if (!isPartyGuest && !endCardDismissed && autoPlayNext) {
        onEpisodeClick(nextEpData, currentIndex + 1);
        if (isPartyHost && !applyingPartyRef.current) {
          partyRef.current?.sendAction?.("episode", {
            title: {
              id: String(tmdbId || imdbId || partyTitleInfo?.id || partyTitleInfo?.slug || title || "title"),
              slug: partyTitleInfo?.slug,
              title,
              type: "tv",
              season: epSeason(nextEpData, currentIndex + 1),
              episode: epNumber(nextEpData, currentIndex + 1),
            },
            position: 0,
          });
        }
      }
    } else if (!isPartyGuest) {
      setMovieEnded(true);
      setShowMoreLike(true);
    }
  }, [sleepTimer, isPartyGuest, isPartyHost, hasNextEpisode, endCardDismissed, autoPlayNext, nextEpData, currentIndex, onEpisodeClick, tmdbId, imdbId, partyTitleInfo, title]);

  /* ── Controls visibility ───────────────────────────────────────────────
     One helper for every input (mouse, touch, keyboard): show the HUD and
     re-arm the auto-hide. Kept in a ref too so timers can read it. */
  const bumpControls = useCallback((show = true) => {
    setShowControls(show);
    showControlsRef.current = show;
    clearTimeout(hideTimer.current);
    if (show) {
      hideTimer.current = setTimeout(() => {
        if (videoRef.current && !videoRef.current.paused) {
          setShowControls(false);
          showControlsRef.current = false;
        }
      }, 3200);
    }
  }, []);
  bumpControlsRef.current = bumpControls;

  const syncBuffered = useCallback((v) => {
    if (!v) return;
    try {
      const b = v.buffered;
      const t = v.currentTime || 0;
      if (!b || !b.length) { setBufferedEnd(0); return; }
      let bestEnd = 0;
      for (let i = 0; i < b.length; i++) {
        const st = b.start(i);
        const en = b.end(i);
        if (st <= t + 0.5 && en >= t) {
          if (en > bestEnd) bestEnd = en;
        }
      }
      if (!bestEnd) bestEnd = b.end(b.length - 1);
      setBufferedEnd(bestEnd);
    } catch { /* ignore */ }
  }, []);

  const applyLocalSeek = useCallback((targetSec, { autoResume = false } = {}) => {
    const v = videoRef.current;
    if (!v) return 0;
    const max = Number.isFinite(v.duration) && v.duration > 0 ? Math.max(0, v.duration - 0.5) : Infinity;
    const clamped = Math.max(0, Math.min(max, Number(targetSec) || 0));

    let inBuffer = false;
    try {
      const b = v.buffered;
      for (let i = 0; i < (b?.length || 0); i++) {
        if (clamped >= b.start(i) && clamped <= b.end(i) - 0.15) {
          inBuffer = true;
          break;
        }
      }
    } catch { /* ignore */ }

    v.currentTime = clamped;
    setCurrentTime(clamped);
    syncBuffered(v);

    // Outside current buffer: abort stale forward prefetch & load target fragment right away
    if (!inBuffer && hlsRef.current) {
      setIsBuffering(true);
      try { hlsRef.current.startLoad(clamped); } catch { /* ignore */ }
    } else if (!inBuffer && v.readyState < 3) {
      setIsBuffering(true);
    }
    if (autoResume && v.paused) v.play().catch(() => {});
    return clamped;
  }, [syncBuffered]);

  // Single playback action entry point: applies locally AND broadcasts via Watch Party when not replaying remote state.
  const dispatchPlayback = useCallback((action) => {
    const v = videoRef.current;
    const p = partyRef.current;
    const inParty = Boolean(p?.active);
    const allowed = !inParty || Boolean(p?.canControl);
    if (!action || (!applyingPartyRef.current && !allowed)) return;

    if (action.type === "play") {
      // C3: On host's first Play press of a fresh party (< 5s, >= 2 connected members, no check run yet), run Ready Check.
      const connectedCount = p?.members?.filter((m) => m.connected).length || 0;
      if (
        !applyingPartyRef.current &&
        inParty &&
        p?.isHost &&
        readyCheckBeforePlayRef.current &&
        !readyCheckRunRef.current &&
        !p?.readyCheck &&
        (v?.currentTime || 0) < 5 &&
        connectedCount >= 2
      ) {
        readyCheckRunRef.current = true;
        p.startReadyCheck?.();
        return;
      }
      if (v) {
        if (action.position != null && Math.abs((v.currentTime || 0) - action.position) > 0.5) {
          applyLocalSeek(action.position);
        }
        v.play().catch(() => {});
        setIsPlaying(true);
      }
      if (!applyingPartyRef.current && inParty) {
        p.sendAction("play", { position: action.position ?? (v?.currentTime || 0) });
      }
      return;
    }

    if (action.type === "pause") {
      const pos = action.position ?? (v?.currentTime || 0);
      if (v) {
        try { v.pause(); } catch { /* ignore */ }
        setIsPlaying(false);
      }
      if (!applyingPartyRef.current && inParty) {
        p.sendAction("pause", { position: pos });
      }
      return;
    }

    if (action.type === "seek") {
      const clamped = applyLocalSeek(action.position, { autoResume: Boolean(action.autoResume) });
      if (!applyingPartyRef.current && inParty) {
        p.sendAction("seek", {
          position: clamped,
          playing: action.autoResume ? true : !(v?.paused ?? true),
        });
      }
      return;
    }

    if (action.type === "rate") {
      const r = Number(action.rate) || 1;
      setPlaybackRate(r);
      savePlayerPrefs({ playbackRate: r });
      if (v) v.playbackRate = r;
      if (!applyingPartyRef.current && inParty) {
        p.sendAction("rate", { rate: r, position: v?.currentTime || 0 });
      }
    }
  }, [applyLocalSeek]);

  const jumpToTime = useCallback((targetSec, opts = {}) => {
    dispatchPlayback({ type: "seek", position: targetSec, autoResume: Boolean(opts?.autoResume) });
  }, [dispatchPlayback]);

  // A2: Auto-skip Intro / Recap / Credits once per span with 4s Undo toast (disabled for party guests)
  useEffect(() => {
    if (isPartyGuest || !segments || !(duration > 0)) return;
    const checks = [
      ["intro", autoSkipIntro, "Skipped intro"],
      ["recap", autoSkipRecap, "Skipped recap"],
      ["credits", autoSkipCredits, "Skipped credits"],
    ];
    for (const [kind, enabled, label] of checks) {
      if (!enabled || handledAutoSkipRef.current.has(kind)) continue;
      const sp = segments[kind];
      if (!sp) continue;
      const start = Math.max(0, Number(sp.start) || 0);
      const end = Math.min(Number(sp.end) || 0, Math.max(0, duration - 0.5));
      if (end > start && currentTime >= start && currentTime < end - 0.5) {
        handledAutoSkipRef.current.add(kind);
        jumpToTime(end, { autoResume: false });
        setSkipToast({ kind, label, start });
        clearTimeout(skipToastTimerRef.current);
        skipToastTimerRef.current = setTimeout(() => setSkipToast(null), 4000);
        break;
      }
    }
  }, [isPartyGuest, segments, duration, currentTime, autoSkipIntro, autoSkipRecap, autoSkipCredits, jumpToTime]);

  const seekFlashRef = useRef({ side: null, total: 0, at: 0, timer: null });
  /** Relative seek that stays inside the media and accumulates rapid seeks in the ripple. */
  const nudgeSeek = useCallback((secs, side) => {
    const v = videoRef.current;
    if (!v) return;
    jumpToTime((v.currentTime || 0) + secs);
    if (side) {
      const now = Date.now();
      const prev = seekFlashRef.current;
      const stacked = prev.side === side && now - prev.at < 850 ? prev.total + Math.abs(secs) : Math.abs(secs);
      if (prev.timer) clearTimeout(prev.timer);
      const timer = setTimeout(() => {
        setSeekFlash(null);
        seekFlashRef.current = { side: null, total: 0, at: 0, timer: null };
      }, 700);
      seekFlashRef.current = { side, total: stacked, at: now, timer };
      setSeekFlash({ side, secs: stacked });
    }
  }, [jumpToTime]);

  // Media Session API (lock-screen / notification metadata and transport controls)
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return undefined;
    const epSub = isSeries ? `S${currentSeason} E${currentEpNum}${currentEp?.title ? ` · ${currentEp.title}` : ""}` : "";
    const art = (isSeries && currentEp && (currentEp.thumbnail || (currentEp.still_path ? (currentEp.still_path.startsWith("http") ? currentEp.still_path : `https://image.tmdb.org/t/p/w300${currentEp.still_path}`) : ""))) || backdrop || poster || "";
    try {
      if (typeof MediaMetadata === "function") {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: title || "AnchorHD",
          artist: epSub || "AnchorHD",
          album: title || "",
          ...(art ? { artwork: [{ src: art, sizes: "512x512" }] } : {}),
        });
      }
    } catch { /* ignore unsupported MediaMetadata */ }

    const setHandler = (action, fn) => {
      try { navigator.mediaSession.setActionHandler(action, fn); } catch { /* unsupported action */ }
    };
    setHandler("play", () => dispatchPlayback({ type: "play" }));
    setHandler("pause", () => dispatchPlayback({ type: "pause" }));
    setHandler("seekbackward", (d) => nudgeSeek(-(d?.seekOffset || 10), "back"));
    setHandler("seekforward", (d) => nudgeSeek(d?.seekOffset || 10, "fwd"));
    setHandler("nexttrack", hasNextEpisode && !isPartyGuest ? () => keyActionsRef.current?.playNext?.() : null);
    setHandler("previoustrack", hasPrevEpisode && prevEpData && !isPartyGuest ? () => keyActionsRef.current?.playPrev?.() : null);

    return () => {
      ["play", "pause", "seekbackward", "seekforward", "nexttrack", "previoustrack"].forEach((a) => setHandler(a, null));
    };
  }, [title, isSeries, currentSeason, currentEpNum, currentEp, poster, backdrop, hasNextEpisode, hasPrevEpisode, prevEpData, dispatchPlayback, nudgeSeek, isPartyGuest]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    try { navigator.mediaSession.playbackState = isPlaying ? "playing" : "paused"; } catch { /* ignore */ }
  }, [isPlaying]);

  // Screen Wake Lock while playing: acquire on play, release on pause/unmount, re-acquire on visibilitychange
  const wakeLockRef = useRef(null);
  useEffect(() => {
    let active = true;
    const releaseLock = () => {
      try {
        const wl = wakeLockRef.current;
        wakeLockRef.current = null;
        wl?.release?.().catch(() => { /* ignore */ });
      } catch { /* ignore */ }
    };
    const requestLock = async () => {
      if (!active || !isPlaying || typeof navigator === "undefined" || !navigator.wakeLock?.request) return;
      if (document.visibilityState !== "visible") return;
      if (wakeLockRef.current && !wakeLockRef.current.released) return;
      try {
        const sentinel = await navigator.wakeLock.request("screen");
        if (!active) {
          sentinel?.release?.().catch(() => { /* ignore */ });
          return;
        }
        wakeLockRef.current = sentinel;
      } catch { /* unsupported or blocked */ }
    };
    const onVis = () => { if (document.visibilityState === "visible") requestLock(); };
    if (isPlaying) {
      requestLock();
      document.addEventListener("visibilitychange", onVis);
    } else {
      releaseLock();
    }
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVis);
      releaseLock();
    };
  }, [isPlaying]);

  const keyActionsRef = useRef({});
  const handleKeyDown = useCallback((e) => {
    if (locked) return;
    const k = e.key.toLowerCase();
    if (k === "escape") {
      e.preventDefault();
      if (partyReactions.pickerOpen) { partyReactions.closePicker(); bumpControls(); return; }
      if (showSettings) { setShowSettings(null); bumpControls(); return; }
      if (showMoreLike) { setShowMoreLike(false); bumpControls(); return; }
      if (onBackClick) onBackClick();
      return;
    }
    if (showSettings || showMoreLike) return;
    const v = videoRef.current;
    if (!v) return;
    if (/^[0-9]$/.test(k) && v.duration) {          // 0-9 → jump to 0%…90%
      e.preventDefault();
      jumpToTime((Number(k) / 10) * v.duration);
      bumpControls();
      return;
    }
    const { togglePlay: doTogglePlay, handleFullscreen: doFullscreen, changeSubtitles: doChangeSubtitles, applySpeed: doApplySpeed } = keyActionsRef.current;
    switch (k) {
      case " ": case "k": e.preventDefault(); doTogglePlay?.(); break;
      case "f": e.preventDefault(); doFullscreen?.(); break;
      case "m": setIsMuted(prev => { const next = !prev; savePlayerPrefs({ isMuted: next }); return next; }); break;
      case "arrowright": case "l": nudgeSeek(10, "fwd"); break;
      case "arrowleft":  case "j": nudgeSeek(-10, "back"); break;
      case "arrowup":   e.preventDefault(); setVolume(v2 => { const n = Math.min(1, +(v2 + 0.1).toFixed(2)); savePlayerPrefs({ volume: n, isMuted: false }); return n; }); setIsMuted(false); break;
      case "arrowdown": e.preventDefault(); setVolume(v2 => { const n = Math.max(0, +(v2 - 0.1).toFixed(2)); savePlayerPrefs({ volume: n }); return n; }); break;
      case "c": doChangeSubtitles?.(currentSubtitleId === -1 ? (subtitleTracks.length ? 0 : -1) : -1); break;
      case ">": case ".": if (!isPartyGuest) doApplySpeed?.(Math.min(2, playbackRate + 0.25)); break;
      case "<": case ",": if (!isPartyGuest) doApplySpeed?.(Math.max(0.5, playbackRate - 0.25)); break;
      case "n": if (hasNextEpisode && !isPartyGuest) keyActionsRef.current?.playNext?.(); break;
      case "p": if (hasPrevEpisode && prevEpData && !isPartyGuest) keyActionsRef.current?.playPrev?.(); break;
      default: break;
    }
    bumpControls();
  }, [locked, showSettings, showMoreLike, cssFullScreen, isFullScreen, isPlaying, hasNextEpisode, hasPrevEpisode, prevEpData, isPartyGuest,
      partyReactions, bumpControls, nudgeSeek, jumpToTime, currentSubtitleId, subtitleTracks, playbackRate, onBackClick]);

  /* ── Touch gestures (mobile) ───────────────────────────────────────────
     Tap #1 only reveals the controls — it never pauses, which is what makes
     a phone player feel right. Tap #2 (while they're visible) toggles play.
     Double-tap the left/right third seeks ±10s, hold-for-2x plays at 2x,
     and >12px swipes control horizontal scrub / right-side volume / left-side brightness dim. */
  const playerCoords = useCallback((pt, rect) => {
    if (!rect) return { x: 0, y: 0, w: 1, h: 1 };
    if (rotatedRef.current) {
      return {
        x: (pt?.clientY ?? 0) - rect.top,
        y: rect.right - (pt?.clientX ?? 0),
        w: rect.height || 1,
        h: rect.width || 1,
      };
    }
    return {
      x: (pt?.clientX ?? 0) - rect.left,
      y: (pt?.clientY ?? 0) - rect.top,
      w: rect.width || 1,
      h: rect.height || 1,
    };
  }, []);

  const flashSwipeHud = useCallback((kind, text, persist = false) => {
    clearTimeout(swipeHudTimerRef.current);
    setSwipeHud({ kind, text });
    if (!persist) {
      swipeHudTimerRef.current = setTimeout(() => setSwipeHud(null), 700);
    }
  }, []);

  const onVideoTouchStart = useCallback((e) => {
    heldRef.current = false;
    swipeRef.current = null;
    if (!locked && !showSettings && !showMoreLike && e.touches && e.touches.length === 2) {
      clearTimeout(holdTimer.current);
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY,
      );
      pinchRef.current = { startDist: dist, handled: false };
      return;
    }
    pinchRef.current = null;
    if (locked || showSettings || showMoreLike || (e.touches && e.touches.length !== 1)) {
      clearTimeout(holdTimer.current);
      return;
    }
    const touch = e.touches?.[0];
    const rect = containerRef.current?.getBoundingClientRect();
    const { x, y, w, h } = playerCoords(touch, rect);
    const v = videoRef.current;
    clearTimeout(holdTimer.current);
    holdTimer.current = setTimeout(() => {
      if (!v || v.paused || swipeRef.current?.dir || partyActiveRef.current) return;
      heldRef.current = true;
      prevRateRef.current = v.playbackRate;
      v.playbackRate = 2;
      setSpeedBoost(true);
    }, 550);
    tapRef.current.x = x;
    tapRef.current.wasControlsVisible = showControlsRef.current;
    swipeRef.current = {
      startX: x,
      startY: y,
      startTime: v?.currentTime || 0,
      startVol: isMuted ? 0 : volume,
      startDim: brightnessDim,
      side: x < w / 2 ? "left" : "right",
      dir: null,
      scrubTarget: null,
      w,
      h,
    };
  }, [locked, showSettings, showMoreLike, playerCoords, isMuted, volume, brightnessDim]);

  const endHold = useCallback(() => {
    clearTimeout(holdTimer.current);
    if (!heldRef.current) return false;
    heldRef.current = false;
    const v = videoRef.current;
    if (v) v.playbackRate = prevRateRef.current || playbackRate;
    setSpeedBoost(false);
    return true;                     // swallow the tap that ended the hold
  }, [playbackRate]);

  const onVideoTouchMove = useCallback((e) => {
    if (pinchRef.current && e.touches && e.touches.length === 2) {
      if (!pinchRef.current.handled && pinchRef.current.startDist > 10) {
        const dist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY,
        );
        const ratio = dist / pinchRef.current.startDist;
        if (ratio >= 1.18) {
          pinchRef.current.handled = true;
          applyAspectMode("fill");
          flashSwipeHud("aspect", "Picture: Fill");
        } else if (ratio <= 0.85) {
          pinchRef.current.handled = true;
          applyAspectMode("fit");
          flashSwipeHud("aspect", "Picture: Fit");
        }
      }
      return;
    }
    const sw = swipeRef.current;
    if (!sw || locked || showSettings || showMoreLike || (e.touches && e.touches.length !== 1)) return;
    if (heldRef.current) return;
    const touch = e.touches?.[0];
    const rect = containerRef.current?.getBoundingClientRect();
    const { x, y } = playerCoords(touch, rect);
    const dx = x - sw.startX;
    const dy = y - sw.startY;
    if (!sw.dir) {
      if (Math.hypot(dx, dy) < 12) return;
      sw.dir = Math.abs(dx) > Math.abs(dy) ? "horiz" : "vert";
      clearTimeout(holdTimer.current);
    }
    if (sw.dir === "horiz") {
      if (!(duration > 0)) return;
      const span = Math.min(180, Math.max(60, duration * 0.25));
      const delta = (dx / Math.max(180, sw.w)) * span;
      const target = Math.max(0, Math.min(duration - 0.5, sw.startTime + delta));
      sw.scrubTarget = target;
      const actualDelta = Math.round(target - sw.startTime);
      const sign = actualDelta >= 0 ? "+" : "-";
      flashSwipeHud("scrub", `${sign}${formatTime(Math.abs(actualDelta))} → ${formatTime(target)}`, true);
    } else if (sw.dir === "vert") {
      const deltaPct = -dy / Math.max(150, sw.h * 0.65);
      if (sw.side === "right") {
        const nextVol = Math.max(0, Math.min(1, +(sw.startVol + deltaPct).toFixed(2)));
        setVolume(nextVol);
        setIsMuted(nextVol === 0);
        if (videoRef.current) {
          videoRef.current.volume = nextVol;
          videoRef.current.muted = nextVol === 0;
        }
        savePlayerPrefs({ volume: nextVol, isMuted: nextVol === 0 });
        flashSwipeHud("vol", `Volume ${Math.round(nextVol * 100)}%`, true);
      } else {
        const nextDim = Math.max(0, Math.min(0.75, sw.startDim - deltaPct * 0.75));
        setBrightnessDim(nextDim);
        flashSwipeHud("bright", `Brightness ${Math.round((1 - nextDim / 0.75) * 100)}%`, true);
      }
    }
  }, [locked, showSettings, showMoreLike, playerCoords, duration, flashSwipeHud, applyAspectMode]);

  const onVideoTouchEnd = useCallback((e) => {
    if (pinchRef.current) {
      if (!e.touches || e.touches.length === 0) pinchRef.current = null;
      return;
    }
    const sw = swipeRef.current;
    swipeRef.current = null;
    if (sw?.dir) {
      endHold();
      if (sw.dir === "horiz" && sw.scrubTarget != null) {
        jumpToTime(sw.scrubTarget, { autoResume: false });
      }
      clearTimeout(swipeHudTimerRef.current);
      swipeHudTimerRef.current = setTimeout(() => setSwipeHud(null), 700);
      return;
    }
    if (endHold()) return;
    if (locked) return;
    if (showSettings) { setShowSettings(null); return; }

    const touch = e.changedTouches?.[0];
    const x = (rotatedRef.current ? touch?.clientY : touch?.clientX) ?? 0;
    const rect = containerRef.current?.getBoundingClientRect();
    const a = rect ? alongPlayer(touch, rect) : null;
    const zone = a && a.len ? a.pos / a.len : 0.5;
    const now = Date.now();
    const prev = tapRef.current;
    const hadControlsAtStart = Boolean(prev.wasControlsVisible);
    const zoneSide = zone < 0.35 ? "back" : zone > 0.65 ? "fwd" : null;

    if (zoneSide && seekFlashRef.current.side === zoneSide && now - seekFlashRef.current.at < 700) {
      tapRef.current = { t: 0, x, id: 0, wasControlsVisible: showControlsRef.current };
      nudgeSeek(zoneSide === "back" ? -10 : 10, zoneSide);
      bumpControls();
      return;
    }

    if (now - prev.t < 320 && Math.abs(x - prev.x) < 80) {   // ── double tap ──
      tapRef.current = { t: 0, x, id: 0, wasControlsVisible: showControlsRef.current };
      if (zone < 0.35) nudgeSeek(-10, "back");
      else if (zone > 0.65) nudgeSeek(10, "fwd");
      else if (hadControlsAtStart) keyActionsRef.current?.togglePlay?.();
      bumpControls();
      return;
    }

    if (!hadControlsAtStart) {
      // Controls were hidden when this tap started: only show controls cleanly, never pause!
      tapRef.current = { t: now, x, id: 0, wasControlsVisible: true };
      bumpControls(true);
      return;
    }

    const id = now;
    tapRef.current = { t: now, x, id, wasControlsVisible: true };
    setTimeout(() => {
      if (tapRef.current.id !== id) return;      // a double tap consumed it
      keyActionsRef.current?.togglePlay?.();
      bumpControls(true);
    }, 300);
  }, [locked, alongPlayer, endHold, showSettings, nudgeSeek, bumpControls, jumpToTime]);

  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleKeyDown]);

  // Always start playing (unless Watch Party is paused/pending — then align to party state cleanly).
  const tryAutoplay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (partyActiveRef.current && partyRef.current?.state) {
      syncVideoToPartyRef.current?.();
      return;
    }
    const p = v.play();
    if (p && p.catch) p.catch(() => {
      v.muted = true;
      setIsMuted(true);
      setAutoMutedNotice(true);
      v.play().catch(() => { /* ignore */ });
    });
  };

  /* MoviBox's MP4 server refuses any request that carries a Referer — it
     answers 429 with an HTML page, which the video element reports as a
     format error, and the player retried it as "Reconnecting…" forever. A
     <video> cannot set its own referrer policy, so while one of those files
     is the source the page sends none, and the usual policy comes back after.
     Declared before the source effect below, so it is in place first. */
  useEffect(() => {
    if (!src || /\.m3u8(\?|$)/i.test(src) || !/^https:\/\/[^/?#]*hakunaymatata\.com\//i.test(src)) return undefined;
    const meta = document.createElement("meta");
    meta.name = "referrer";
    meta.content = "no-referrer";
    document.head.appendChild(meta);
    return () => {
      // Removing the tag does not undo it; setting the default back does.
      meta.setAttribute("content", "strict-origin-when-cross-origin");
      meta.remove();
    };
  }, [src]);

  useEffect(() => {
    const video = videoRef.current;
    if (!src) {
      setIsBuffering(true);
      return;
    }
    if (!video) return;
    /* Block MovieBox notice / warning m3u8 streams aggressively.  The raw
       URL or a worker-wrapped version of it (where the original lives inside
       an encoded query parameter) must both be caught. */
    const decodedSrc = (() => { try { return decodeURIComponent(src); } catch { return src; } })();
    if ((!activeIsMoviebox(src) || mbSkipShortRef.current) && (isNoticeUrl(src) || isNoticeUrl(decodedSrc))) {
      console.warn('[VideoPlayer] Blocked notice URL, refreshing source:', src);
      refreshRef.current?.(0);
      return;
    }
    setIsBuffering(true);
    setBufferedEnd(0);
    setPlayingLevel(-1);
    setCurrentLevel(-1);
    userPinnedQualityRef.current = typeof qualityPrefRef.current === "number";
    clearAudioSwitchGuard();
    setAudioTracks([]);
    setCurrentAudioTrackId(-1);
    setDuration(0);
    lastAudioReportKeyRef.current = "";
    didSeekRef.current = false;        // new source → allow one resume-seek
    appliedAudioRef.current = false;   // new source → re-apply preferred audio
    appliedSubRef.current = false;     // new source → re-apply default subtitle
    langBarShownRef.current = false;   // new source → offer the language bar again
    // tear down the old scrub-preview so it re-inits against the new source
    if (previewHlsRef.current) { try { previewHlsRef.current.destroy(); } catch { /* ignore */ } previewHlsRef.current = null; }
    if (previewRef.current) { try { previewRef.current.removeAttribute("src"); delete previewRef.current.dataset.ready; } catch { /* ignore */ } }
    setPreviewHasFrame(false);

    if (isHlsUrl(src) && Hls.isSupported()) {
      // Some external CDNs put an auth token in the master URL's query (e.g. ?in=…)
      // and require it on EVERY request, but hls.js doesn't carry a playlist's query
      // onto its children — so audio renditions/segments would load without it and
      // fail. Append the master's query to any child request that has none. Our own
      // R2 children already carry ?t=… (worker-rewritten), so they're skipped.
      const q = src.includes("?") ? src.slice(src.indexOf("?") + 1) : "";

      /* ── Tuning ──────────────────────────────────────────────────────────
         Desktop was fast and phones weren't, because with the defaults hls.js
         buffers ~30s/60MB, keeps the whole back-buffer, and never caps the
         rendition to the screen — a phone would pull 1080p segments over a
         mobile link before it could show frame one. On small screens we cap
         the level to the player size, keep buffers phone-sized, start from a
         conservative bandwidth estimate and let ABR climb, and (crucially)
         hand hls.js the resume position up front so it fetches the segment we
         actually need instead of loading from 0 and then seeking. */
      const smallScreen = Math.min(window.innerWidth, window.innerHeight) <= 820
        || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
      const link = navigator.connection || {};
      const proxied = isProxied(src);
      const saveData = !!navigator.connection?.saveData;
      // Remember what this device actually sustained last time (separate direct vs proxy).
      const bwKey = proxied ? BW_KEY_PROXIED : BW_KEY;
      const remembered = Number(localStorage.getItem(bwKey)) || 0;
      const fallbackEst = proxied ? (smallScreen ? 1.1e6 : 2.0e6) : (smallScreen ? 1.5e6 : 3.2e6);
      const estimate = remembered > 300e3
        ? (proxied ? Math.min(remembered, 4.5e6) : remembered)
        : (link.downlink ? Math.max(600e3, Math.min(proxied ? 3.0e6 : Infinity, link.downlink * 1e6 * 0.75))
                         : fallbackEst);

      const tier = saveData ? "saveData" : proxied ? "proxied" : "direct";
      const maxBufLen = saveData ? 16 : proxied ? (smallScreen ? 35 : 50) : (smallScreen ? 120 : 300);
      const maxMaxBufLen = saveData ? 30 : proxied ? (smallScreen ? 70 : 100) : (smallScreen ? 300 : 900);
      const maxBufSizeMb = saveData ? 20 : proxied ? (smallScreen ? 40 : 65) : (smallScreen ? 90 : 220);

      const partyStartAt = partyActiveRef.current && partyRef.current?.state
        ? Math.max(0, partyRef.current.computeDesiredPosition() + localLangOffsetRef.current)
        : 0;
      const resumeAt = partyStartAt > 1 ? partyStartAt : (startTimeRef.current > 1 ? startTimeRef.current : 0);
      const cfg = {
        enableWorker: true,
        lowLatencyMode: false,             // VOD — LL-HLS part loading only adds work
        startPosition: resumeAt || -1,
        startFragPrefetch: true,           // fetch the first fragment during manifest parse
        testBandwidth: !proxied,

        // Rendition selection — default to Auto (fast start, climb as playing), or carry user's manual quality pick
        startLevel: -1,
        abrEwmaDefaultEstimate: estimate,
        abrBandWidthFactor: proxied ? 0.85 : 0.9,
        abrBandWidthUpFactor: proxied ? 0.65 : 0.75,   // scale upward smoothly once buffer/bandwidth is proven
        capLevelOnFPSDrop: typeof qualityPrefRef.current !== "number",

        // Tiered forward buffer: ample buffer so highest quality plays smoothly without stalling
        maxBufferLength: maxBufLen,
        maxMaxBufferLength: maxMaxBufLen,
        maxBufferSize: maxBufSizeMb * 1000 * 1000,
        backBufferLength: smallScreen ? 25 : 60,
        maxBufferHole: 0.8,
        maxFragLookUpTolerance: 0.25,
        maxStarvationDelay: 4,
        maxLoadingDelay: 4,

        // Generous segment timeouts so large 1080p chunks never abort mid-transfer
        manifestLoadingMaxRetry: 6,
        levelLoadingMaxRetry: 6,
        fragLoadingMaxRetry: 8,
        fragLoadingRetryDelay: 400,
        fragLoadingMaxRetryTimeout: proxied ? 35000 : 25000,
        fragLoadPolicy: {
          default: {
            maxTimeToFirstByteMs: proxied ? 8000 : 6000,
            maxLoadTimeMs: proxied ? 25000 : 20000,
            timeoutRetry: { maxNumRetry: 4, retryDelayMs: 400, maxRetryDelayMs: 2500 },
            errorRetry: { maxNumRetry: 6, retryDelayMs: 400, maxRetryDelayMs: 5000 },
          },
        },
        nudgeOffset: 0.15,
        nudgeMaxRetry: 16,
      };
      // Parallel lookahead segment cache for proxied VOD streams (e.g. HDPlay4u via workers.dev):
      // pre-fetches 2 video segments + 1 audio segment concurrently so playback stops stalling
      // behind single-connection CDN throttling on both 1080p and low resolutions.
      const prefetchMap = new Map();
      let videoFrags = [];
      let audioFrags = [];
      let initialStartTimer = null;
      let initialStartDone = false;
      let startKickTimer = null;
      let startFailTimer = null;

      // Guarantee HLS never hangs >5s on dead/throttled sources before stepping down or failing over.
      startKickTimer = setTimeout(() => {
        if (initialStartDone) return;
        const v = videoRef.current;
        if (v && (v.readyState >= 2 || v.buffered?.length > 0)) return;
        try {
          if (!userPinnedQualityRef.current && hls.levels?.length > 1) hls.nextLevel = 0;
          hls.startLoad(v?.currentTime || startTimeRef.current || 0);
        } catch { /* ignore */ }
      }, 4200);
      startFailTimer = setTimeout(() => {
        if (initialStartDone) return;
        const v = videoRef.current;
        if (v && (v.readyState >= 2 || v.buffered?.length > 0)) return;
        if (refreshRef.current) {
          setReconnecting(true);
          refreshRef.current(v?.currentTime || startTimeRef.current || 0);
        }
      }, 6500);

      const dropStalePrefetches = (currentSn) => {
        for (const [k, entry] of prefetchMap) {
          if (prefetchMap.size <= 6 && (entry.sn == null || entry.sn >= currentSn - 1)) continue;
          try { entry.ctrl.abort(); } catch { /* ignore */ }
          prefetchMap.delete(k);
        }
      };

      const warmFrag = (frag) => {
        if (!proxied || saveData || !frag?.url || frag.byteRange?.length) return;
        const raw = frag.url;
        const fullUrl = q && !raw.includes("?") ? `${raw}?${q}` : raw;
        if (prefetchMap.has(fullUrl)) return;
        dropStalePrefetches(frag.sn ?? 0);
        const ctrl = new AbortController();
        const start = performance.now();
        const promise = fetch(fullUrl, { signal: ctrl.signal })
          .then(async (r) => {
            if (!r.ok) return null;
            const firstByteAt = performance.now();
            const buffer = await r.arrayBuffer();
            if (!buffer || !buffer.byteLength) return null;
            return { url: r.url || fullUrl, buffer, firstByteAt, endAt: performance.now() };
          })
          .catch(() => null);
        prefetchMap.set(fullUrl, { ctrl, start, sn: frag.sn, promise });
      };

      const warmAhead = (list, currentSn, count = 2) => {
        if (!proxied || saveData || !Array.isArray(list) || !list.length) return;
        const idx = list.findIndex((f) => f && f.sn === currentSn);
        if (idx < 0) return;
        for (let step = 1; step <= count; step++) {
          const nxt = list[idx + step];
          if (nxt) warmFrag(nxt);
        }
      };

      if (q || (proxied && !saveData)) {
        class SmartHlsLoader extends Hls.DefaultConfig.loader {
          load(context, config, callbacks) {
            if (q && context?.url && !context.url.includes("?")) context.url += "?" + q;
            const canUsePrefetch = context?.responseType === "arraybuffer"
              && context.rangeStart == null && context.rangeEnd == null;
            const hit = canUsePrefetch ? prefetchMap.get(context.url) : null;
            if (!hit) {
              super.load(context, config, callbacks);
              return;
            }
            prefetchMap.delete(context.url);
            hit.promise.then((res) => {
              if (this.stats.aborted) return;
              if (res?.buffer) {
                this.stats.loading = {
                  start: hit.start,
                  first: res.firstByteAt,
                  end: res.endAt,
                };
                this.stats.loaded = res.buffer.byteLength;
                this.stats.total = res.buffer.byteLength;
                callbacks.onSuccess({ url: res.url, data: res.buffer }, this.stats, context, null);
                return;
              }
              super.load(context, config, callbacks);
            });
          }
        }
        cfg.loader = SmartHlsLoader;
      }
      const hls = new Hls(cfg);
      hlsRef.current = hls;
      console.info(`[VideoPlayer] buffer tier: ${tier}, maxBufferLength=${maxBufLen}, smallScreen=${smallScreen}`);
      hls.loadSource(src);
      hls.attachMedia(video);

      // Pause > 30s stops background segment downloads; resume or seek while paused restarts loading
      let pauseT = null;
      let loadStopped = false;
      const onPause = () => {
        clearTimeout(pauseT);
        pauseT = setTimeout(() => {
          loadStopped = true;
          try { hls.stopLoad(); } catch { /* ignore */ }
        }, 30000);
      };
      const onPlay = () => {
        const hadPause = Boolean(pauseT || loadStopped);
        clearTimeout(pauseT);
        pauseT = null;
        if (loadStopped || hadPause) {
          loadStopped = false;
          try { hls.startLoad(videoRef.current?.currentTime ?? -1); } catch { /* ignore */ }
        }
      };
      const onSeeking = () => {
        if (!loadStopped) return;
        loadStopped = false;
        try { hls.startLoad(videoRef.current?.currentTime ?? -1); } catch { /* ignore */ }
      };
      video.addEventListener("pause", onPause);
      video.addEventListener("play", onPlay);
      video.addEventListener("seeking", onSeeking);

      const syncTracks = () => {
        const langs = allAudio(hls);
        setAudioTracks(langs);
        setCurrentAudioTrackId(playingAudioIndex(hls, langs));
        setSubtitleTracks(hls.subtitleTracks || []);
        setLevels(hls.levels || []);
      };

      // Restore remembered subtitle preference (on/off + language), else turn ON default embedded track.
      const maybeEnableDefaultSub = (h) => {
        if (appliedSubRef.current) return;
        const tracks = h.subtitleTracks || [];
        if (!tracks.length) return;
        const prefs = loadPlayerPrefs();
        if (prefs.subOn === false) {
          h.subtitleTrack = -1;
          h.subtitleDisplay = false;
          setCurrentSubtitleId(-1);
          appliedSubRef.current = true;
          return;
        }
        let di = -1;
        if (prefs.subLang) {
          di = tracks.findIndex((t) => audioMatchesLang(t, prefs.subLang)
            || String(t.name || "").toLowerCase() === String(prefs.subLang).toLowerCase());
        }
        if (di < 0) di = Math.max(0, tracks.findIndex((t) => t.default));
        h.subtitleTrack = di;
        h.subtitleDisplay = true;
        setCurrentSubtitleId(di);
        appliedSubRef.current = true;
      };

      /* Pick the audio track BEFORE any fragment loads. Doing this from a React
         effect (as we used to) meant hls.js had already fetched the default
         language's first segment and then threw it away — a doubled download in
         the worst possible window. */
      const applyPreferredAudio = (h) => {
        if (appliedAudioRef.current) return;
        const tracks = allAudio(h);
        if (!tracks.length) return;
        let saved = "";
        try { saved = localStorage.getItem(AUDIO_PREF_KEY) || ""; } catch { /* ignore */ }
        const prefs = [resumeAudioLangRef.current, saved, preferredAudioLang].filter(Boolean);
        for (const pref of prefs) {
          const idx = tracks.findIndex((t) => audioMatchesLang(t, pref));
          if (idx >= 0) {
            if (playingAudioIndex(h, tracks) !== idx) { pickAudio(h, tracks[idx]); setCurrentAudioTrackId(idx); }
            break;
          }
        }
        appliedAudioRef.current = true;
      };

      /* Gate playback until LEVEL_LOADED confirms the stream is real content
         (≥ 180 s). This prevents MovieBox's ~25 s notice video from ever
         showing a frame — for movies AND episodes. Live streams are let
         through immediately (their totalduration is 0 or absent). */
      let durationConfirmed = false;

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        applyPreferredAudio(hls);
        const lvls = hls.levels || [];
        if (lvls.length > 0) {
          const targetIdx = pickPreferredLevelIndex(lvls, qualityPrefRef.current, { saveData });
          hls.autoLevelCapping = saveData
            ? lvls.reduce((best, l, i) => (l.height && l.height <= 720 && (best < 0 || l.height >= lvls[best].height) ? i : best), -1)
            : -1;
          if (targetIdx >= 0) {
            // User manually chose a specific quality — apply immediately so it carries through.
            hls.startLevel = targetIdx;
            hls.currentLevel = targetIdx;
            hls.nextLevel = targetIdx;
            hls.loadLevel = targetIdx;
            setCurrentLevel(targetIdx);
            setPlayingLevel(targetIdx);
          } else {
            // Default Auto mode: let ABR start fast right away and climb up smoothly as playing.
            hls.startLevel = -1;
            hls.currentLevel = -1;
            setCurrentLevel(-1);
          }
        }
        if (resumeAt > 1 && (videoRef.current?.currentTime || 0) < resumeAt - 2) {
          try { hls.startLoad(resumeAt); } catch { /* ignore */ }
        }
        syncTracks();
        /* Stay on the spinner — LEVEL_LOADED will unlock once duration is
           confirmed or the stream is detected as live. */
      });
      hls.on(Hls.Events.LEVEL_LOADED, (_, data) => {
        syncTracks();
        const dur = data?.details?.totalduration || 0;
        const live = data?.details?.live;
        /* Short notice stream — destroy without ever playing (respects MovieBox admin toggle). */
        if (shouldBlockNoticeDuration(dur, live)) {
          console.warn('[VideoPlayer] Blocked short notice stream (' + Math.round(dur) + 's), refreshing source');
          try { hls.destroy(); } catch { /* ignore */ }
          hlsRef.current = null;
          refreshRef.current?.(0);
          return;
        }
        /* Duration confirmed real, or it's a live stream — unlock playback fast in Auto mode;
           if user manually pinned a specific high quality on a proxied stream, wait briefly for segment 0. */
        if (!durationConfirmed) {
          durationConfirmed = true;
          if (!proxied || live || !userPinnedQualityRef.current) {
            initialStartDone = true;
            setIsBuffering(false);
            tryAutoplay();
          } else {
            clearTimeout(initialStartTimer);
            initialStartTimer = setTimeout(() => {
              if (initialStartDone) return;
              initialStartDone = true;
              setIsBuffering(false);
              tryAutoplay();
            }, 2000);
          }
        }
        if (Array.isArray(data?.details?.fragments) && data.details.fragments.length) {
          videoFrags = data.details.fragments;
        }
      });
      hls.on(Hls.Events.AUDIO_TRACK_LOADED, (_, data) => {
        if (Array.isArray(data?.details?.fragments) && data.details.fragments.length) {
          audioFrags = data.details.fragments;
        }
      });
      // Subtitle & audio track lists often arrive AFTER manifest parse — keep them fresh.
      hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, () => setSubtitleTracks(hls.subtitleTracks || []));
      hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => { setAudioTracks(allAudio(hls)); applyPreferredAudio(hls); });
      // data.id counts within the group now playing; the menu counts all languages.
      hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, () => {
        setCurrentAudioTrackId(playingAudioIndex(hls, allAudio(hls)));
        const g = audioSwitchGuardRef.current;
        const v = videoRef.current;
        if (g.active && v) {
          const jumpTo = pickAudioSwitchRecoveryTime(v.buffered, v.currentTime);
          if (jumpTo != null) {
            try { v.currentTime = jumpTo; } catch { /* ignore */ }
          }
          try { hls.startLoad(Math.max(0, v.currentTime - 0.05)); } catch { /* ignore */ }
          if (v.readyState >= 3) {
            setIsBuffering(false);
            if (g.wasPlaying && v.paused) v.play().catch(() => {});
            clearAudioSwitchGuard();
          }
        }
        if (partyActiveRef.current && partyRef.current?.state) {
          needsPartySnapRef.current = true;
          localLangSwitchRef.current = true;
          setTimeout(() => syncVideoToPartyRef.current?.(), 80);
        }
      });
      hls.on(Hls.Events.SUBTITLE_TRACK_SWITCH, (_, data) => setCurrentSubtitleId(data.id));
      // Keep the quality menu honest about what's actually playing (-1 = Auto).
      hls.on(Hls.Events.LEVEL_SWITCHED, (_, data) => {
        setCurrentLevel(hls.autoLevelEnabled ? -1 : (hls.nextLoadLevel >= 0 ? hls.nextLoadLevel : data.level));
        setPlayingLevel(data.level);
      });

      /* Recovery ───────────────────────────────────────────────────────────
         The player must never end up dead: we retry for as long as the page is
         open, backing off so a long outage doesn't hammer the network, and
         report "Reconnecting…" instead of an endless silent spinner. */
      let mediaRetries = 0, backoff = 500, pending = null;
      let autoStallTimes = [];
      const reload = (at) => {
        if (pending) return;                       // one recovery in flight
        if (backoff > 900) setReconnecting(true);  // stay quiet for a one-off blip
        pending = setTimeout(() => {
          pending = null;
          const from = at ?? videoRef.current?.currentTime ?? -1;
          try { hls.startLoad(from > 1 ? from : -1); } catch { /* ignore */ }
          const v = videoRef.current;
          if (v && !v.paused) v.play().catch(() => {});
        }, backoff);
        backoff = Math.min(8000, Math.round(backoff * 1.8));
      };

      hls.on(Hls.Events.ERROR, (_, data) => {
        if (!data?.fatal) {
          if (data?.details === Hls.ErrorDetails.BUFFER_STALLED_ERROR) {
            const v = videoRef.current;
            const now = Date.now();
            // Avoid flashing loading spinner on micro-gaps when the video has playable data ahead.
            let hasAhead = false;
            try {
              if (v?.buffered?.length) {
                hasAhead = Array.from({ length: v.buffered.length }, (_, k) => k)
                  .some((k) => v.buffered.start(k) <= v.currentTime + 0.35 && v.buffered.end(k) > v.currentTime + 0.3);
              }
            } catch { /* ignore */ }
            if (hasAhead && v) {
              try { v.currentTime = v.currentTime + 0.12; } catch { /* ignore */ }
            } else if (!v || v.readyState < 3) {
              setIsBuffering(true);
            }
            // If default automatic highest quality stalls twice in 15s on a slow connection,
            // seamlessly hand off via nextLevel ABR without dropping buffer or flashing spinners.
            if (!userPinnedQualityRef.current && qualityPrefRef.current === "highest" && !hls.autoLevelEnabled) {
              autoStallTimes = [...autoStallTimes.filter((t) => now - t < 15000), now];
              if (autoStallTimes.length >= 2) {
                autoStallTimes = [];
                try {
                  hls.nextLevel = -1;
                  hls.loadLevel = -1;
                  setCurrentLevel(-1);
                } catch { /* ignore */ }
              }
            }
          }
          return;
        }
        const status = data.response?.code;
        // A signed R2 URL that has expired can only be fixed by minting a new one.
        if (status === 401 || status === 403 || status === 410) {
          // Ask the page for a freshly signed URL, and still retry this one in
          // case the rejection was transient.
          refreshRef.current?.(videoRef.current?.currentTime || 0);
        }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          mediaRetries++;
          try {
            if (mediaRetries <= 2) hls.recoverMediaError();
            else { hls.swapAudioCodec(); hls.recoverMediaError(); }
          } catch { reload(); }
          if (mediaRetries > 4) { mediaRetries = 0; reload(); }
          return;
        }
        reload();          // network + anything else: keep trying
      });

      // Healthy again → clear the banner, reset the backoff, and remember the
      // throughput for the next session's start level.
      let bwSaved = 0;
      let fragInFlight = false;
      hls.on(Hls.Events.FRAG_LOADING, (_, data) => {
        fragInFlight = true;
        const frag = data?.frag;
        if (!proxied || saveData || !frag) return;
        if (frag.type === "main" && videoFrags.length) warmAhead(videoFrags, frag.sn, 2);
        else if (frag.type === "audio" && audioFrags.length) warmAhead(audioFrags, frag.sn, 1);
      });
      hls.on(Hls.Events.FRAG_LOADED, () => { fragInFlight = false; });
      hls.on(Hls.Events.FRAG_BUFFERED, (_, data) => {
        fragInFlight = false;
        mediaRetries = 0; backoff = 500;
        setReconnecting(false);
        const v = videoRef.current;
        syncBuffered(v);
        if (!initialStartDone && data?.frag?.type !== "subtitle" && v && v.readyState >= 2) {
          initialStartDone = true;
          clearTimeout(initialStartTimer);
          clearTimeout(startKickTimer);
          clearTimeout(startFailTimer);
          setIsBuffering(false);
          tryAutoplay();
        }
        if (audioSwitchGuardRef.current.active && v) {
          const g = audioSwitchGuardRef.current;
          const jumpTo = pickAudioSwitchRecoveryTime(v.buffered, v.currentTime);
          if (jumpTo != null) {
            try { v.currentTime = jumpTo; } catch { /* ignore */ }
          }
          if (v.readyState >= 3) {
            setIsBuffering(false);
            if (g.wasPlaying && v.paused) v.play().catch(() => {});
            clearAudioSwitchGuard();
          }
        }
        if (needsPartySnapRef.current && partyActiveRef.current && partyRef.current?.state) {
          syncVideoToPartyRef.current?.();
        }
        // Playback is running — now it's safe to pull the subtitle track.
        maybeEnableDefaultSub(hls);
        const now = Date.now();
        if (hls.bandwidthEstimate > 0 && now - bwSaved > 15000) {
          bwSaved = now;
          try { localStorage.setItem(bwKey, String(Math.round(hls.bandwidthEstimate))); } catch { /* ignore */ }
        }
      });

      // Back on the network → don't wait out the backoff.
      const onOnline = () => { backoff = 500; if (pending) { clearTimeout(pending); pending = null; } reload(); };
      window.addEventListener("online", onOnline);

      /* Watchdog: restart stalled segments quickly without waiting 14s so
         mid-movie buffering breaks instead of spinning indefinitely. */
      let lastT = 0, stuck = 0;
      const watchdog = setInterval(() => {
        const v = videoRef.current;
        if (!v || v.paused || v.seeking || v.ended) { stuck = 0; return; }
        if (v.currentTime > lastT + 0.05) { lastT = v.currentTime; stuck = 0; return; }
        stuck += 1;
        const kickAt = fragInFlight ? 4 : 2; // 8 s while downloading 1080p, 4 s if idle
        if (stuck === kickAt) { try { hls.startLoad(v.currentTime); } catch { /* ignore */ } }
        if (stuck >= kickAt + 2) {
          stuck = 0;
          try {
            const b = v.buffered;
            const jumpTo = pickAudioSwitchRecoveryTime(b, v.currentTime);
            if (jumpTo != null) {
              v.currentTime = jumpTo;
            } else {
              const hasAhead = Array.from({ length: b.length }, (_, k) => k)
                .some((k) => b.start(k) <= v.currentTime + 0.3 && b.end(k) > v.currentTime + 0.25);
              if (hasAhead) v.currentTime = v.currentTime + 0.2;
            }
          } catch { /* ignore */ }
        }
      }, 2000);

      /* Mobile browsers tear down the media pipeline when the tab/app goes to the
         background. On return, restart the loader at the current position right
         away instead of waiting for the watchdog. */
      const onWake = () => {
        if (document.visibilityState !== "visible") return;
        const v = videoRef.current;
        if (!v) return;
        if (v.readyState < 3) { try { hls.startLoad(v.currentTime); } catch { /* ignore */ } }
        if (!v.paused) v.play().catch(() => {});
      };
      document.addEventListener("visibilitychange", onWake);
      window.addEventListener("pageshow", onWake);

      return () => {
        clearAudioSwitchGuard();
        clearTimeout(initialStartTimer);
        clearTimeout(startKickTimer);
        clearTimeout(startFailTimer);
        for (const entry of prefetchMap.values()) {
          try { entry.ctrl.abort(); } catch { /* ignore */ }
        }
        prefetchMap.clear();
        clearTimeout(pauseT);
        video.removeEventListener("pause", onPause);
        video.removeEventListener("play", onPlay);
        video.removeEventListener("seeking", onSeeking);
        clearInterval(watchdog);
        clearTimeout(pending);
        document.removeEventListener("visibilitychange", onWake);
        window.removeEventListener("pageshow", onWake);
        window.removeEventListener("online", onOnline);
        setReconnecting(false);
        hls.destroy();
      };
    } else if (src.includes(".mpd")) {
      // DASH + ClearKey (Cricfy's premium servers — Willow, FanCode-AQ). Their
      // CDNs send Access-Control-Allow-Origin:* and need no Referer, so Shaka
      // fetches them directly; the decryption key travels in drmClearKey ("KID:KEY").
      let destroyed = false;
      setIsBuffering(true);
      import("shaka-player/dist/shaka-player.compiled.js").then((mod) => {
        const shaka = mod.default || mod;
        if (destroyed || !videoRef.current) return;
        try { shaka.polyfill.installAll(); } catch { /* ignore */ }
        const player = new shaka.Player(videoRef.current);
        shakaRef.current = player;
        const clearKeys = {};
        if (drmClearKey && drmClearKey.includes(":")) {
          const [kid, key] = drmClearKey.split(":");
          if (kid && key) clearKeys[kid.trim()] = key.trim();
        }
        player.configure({
          drm: { clearKeys },
          streaming: { bufferingGoal: window.innerWidth <= 820 ? 60 : 180, rebufferingGoal: 1.5, bufferBehind: 45,
            retryParameters: { maxAttempts: 8, baseDelay: 400, timeout: 30000 } },
        });
        player.addEventListener("error", () => setReconnecting(true));
        player.load(src)
          .then(() => { setIsBuffering(false); setReconnecting(false); tryAutoplay(); })
          .catch(() => setReconnecting(true));
      }).catch(() => setReconnecting(true));

      return () => {
        destroyed = true;
        if (shakaRef.current) { try { shakaRef.current.destroy(); } catch { /* ignore */ } shakaRef.current = null; }
        setReconnecting(false);
      };
    } else {
      // Native HLS / direct MKV / MP4 (iPhone Safari, HDHub4u, India4Movies, 1TamilMV):
      // prefetch proactively, guard initial startup to <=5s, and watch mid-stream stalls.
      video.preload = "auto";
      const nativeStart = partyActiveRef.current && partyRef.current?.state
        ? Math.max(0, partyRef.current.computeDesiredPosition() + localLangOffsetRef.current)
        : startTimeRef.current;
      video.src = nativeStart > 1
        ? `${src}${src.includes("#") ? "" : `#t=${Math.floor(nativeStart)}`}`
        : src;
      /* The OS player has no loader we can restart, so recover by re-attaching
         the source at the current position — on a media error, stall watchdog,
         network return, and when the app comes back to the foreground. */
      let nativeAt = nativeStart > 1 ? nativeStart : 0;
      let nativeRetries = 0;
      let nativeReady = false;
      let lastNativeT = 0;
      let nativeStallTicks = 0;
      let nativeStallTimes = [];
      let nativeWatchdog = null;
      let nativeStartKickTimer = null;
      let nativeStartFailTimer = null;
      let nativeFailoverDone = false;

      const reattach = () => {
        const at = video.currentTime || nativeAt || 0;
        setReconnecting(true);
        video.src = at > 1 ? `${src}${src.includes("#") ? "" : `#t=${Math.floor(at)}`}` : src;
        video.load();
        video.play().catch(() => {});
      };
      const markNativeReady = () => {
        if (nativeReady) return;
        nativeReady = true;
        clearTimeout(nativeStartKickTimer);
        clearTimeout(nativeStartFailTimer);
        setReconnecting(false);
        setIsBuffering(false);
      };
      const nativeError = () => {
        nativeRetries += 1;
        if (nativeRetries >= 2 && refreshRef.current && !nativeFailoverDone) {
          nativeFailoverDone = true;
          nativeRetries = 0;
          clearTimeout(nativeStartKickTimer);
          clearTimeout(nativeStartFailTimer);
          clearInterval(nativeWatchdog);
          refreshRef.current(video.currentTime || nativeAt || 0);
          return;
        }
        reattach();
      };
      const nativeWake = () => {
        if (document.visibilityState !== "visible") return;
        if (video.error || video.readyState < 2) reattach();
        else if (!video.paused) video.play().catch(() => {});
      };
      const nativeTimeUpdate = () => {
        nativeAt = video.currentTime;
        if (video.currentTime > 0.05) markNativeReady();
      };
      const nativePlaying = () => {
        markNativeReady();
        setReconnecting(false);
      };

      // Fail fast on dead/throttled direct MP4/MKV mirrors so playback starts within ~5s.
      nativeStartKickTimer = setTimeout(() => {
        if (nativeReady || video.readyState >= 2 || video.error || nativeFailoverDone) return;
        reattach();
      }, 2800);
      nativeStartFailTimer = setTimeout(() => {
        if (nativeReady || video.readyState >= 2 || nativeFailoverDone) return;
        if (video.buffered?.length > 0) return;
        if (refreshRef.current) {
          nativeFailoverDone = true;
          clearInterval(nativeWatchdog);
          setReconnecting(true);
          refreshRef.current(video.currentTime || nativeAt || 0);
        }
      }, 5200);

      // Continuous stall watchdog for direct MKV/MP4 playback (bridges gaps, reattaches HTTP Range,
      // and fails over to a healthy mirror if the upstream stalls repeatedly within 30s).
      nativeWatchdog = setInterval(() => {
        if (!nativeReady || nativeFailoverDone || video.paused || video.seeking || video.ended) {
          nativeStallTicks = 0;
          return;
        }
        if (video.currentTime > lastNativeT + 0.05) {
          lastNativeT = video.currentTime;
          nativeStallTicks = 0;
          return;
        }
        nativeStallTicks += 1;
        if (nativeStallTicks === 1) {
          const jumpTo = pickAudioSwitchRecoveryTime(video.buffered, video.currentTime);
          if (jumpTo != null) {
            try { video.currentTime = jumpTo; } catch { /* ignore */ }
          }
          return;
        }
        if (nativeStallTicks >= 2) {
          nativeStallTicks = 0;
          const now = Date.now();
          nativeStallTimes = [...nativeStallTimes.filter((t) => now - t < 30000), now];
          setIsBuffering(true);
          if (nativeStallTimes.length >= 2 && refreshRef.current) {
            nativeFailoverDone = true;
            clearInterval(nativeWatchdog);
            setReconnecting(true);
            refreshRef.current(video.currentTime || nativeAt || 0);
            return;
          }
          reattach();
        }
      }, 1500);

      video.addEventListener("error", nativeError);
      video.addEventListener("loadeddata", markNativeReady);
      video.addEventListener("canplay", markNativeReady);
      video.addEventListener("timeupdate", nativeTimeUpdate);
      video.addEventListener("playing", nativePlaying);
      window.addEventListener("online", reattach);
      document.addEventListener("visibilitychange", nativeWake);
      window.addEventListener("pageshow", nativeWake);
      nativeCleanupRef.current = () => {
        clearTimeout(nativeStartKickTimer);
        clearTimeout(nativeStartFailTimer);
        clearInterval(nativeWatchdog);
        video.removeEventListener("error", nativeError);
        video.removeEventListener("loadeddata", markNativeReady);
        video.removeEventListener("canplay", markNativeReady);
        video.removeEventListener("timeupdate", nativeTimeUpdate);
        video.removeEventListener("playing", nativePlaying);
        window.removeEventListener("online", reattach);
        document.removeEventListener("visibilitychange", nativeWake);
        window.removeEventListener("pageshow", nativeWake);
      };

      // subtitles surface as the video's own textTracks.
      video.onloadedmetadata = () => {
        setIsBuffering(false);
        const tt = Array.from(video.textTracks || []).map((t, i) => ({ id: i, name: t.label || t.language, lang: t.language }));
        setSubtitleTracks(tt);
        const prefs = loadPlayerPrefs();
        let pick = -1;
        if (prefs.subOn === true && tt.length > 0) {
          if (prefs.subLang) {
            pick = tt.findIndex((t) => audioMatchesLang(t, prefs.subLang)
              || String(t.name || "").toLowerCase() === String(prefs.subLang).toLowerCase());
          }
          if (pick < 0) pick = 0;
        }
        for (let i = 0; i < video.textTracks.length; i++) video.textTracks[i].mode = i === pick ? "showing" : "disabled";
        setCurrentSubtitleId(pick);
        tryAutoplay();
      };

      return () => { nativeCleanupRef.current?.(); nativeCleanupRef.current = null; setReconnecting(false); };
    }
  }, [src]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.volume = volume;
      videoRef.current.muted = isMuted;
    }
  }, [volume, isMuted]);

  // When a subtitle is uploaded, wait for the <track> to mount, turn off any HLS
  // subtitle and show the uploaded one (it's always the last text track).
  useEffect(() => {
    if (!externalSubUrl) return;
    const t = setTimeout(() => {
      if (hlsRef.current) { hlsRef.current.subtitleDisplay = false; hlsRef.current.subtitleTrack = -1; }
      const tracks = videoRef.current?.textTracks;
      if (tracks && tracks.length) {
        for (let i = 0; i < tracks.length; i++) tracks[i].mode = "disabled";
        tracks[tracks.length - 1].mode = "showing";
      }
    }, 120);
    return () => clearTimeout(t);
  }, [externalSubUrl]);

  // (The preferred audio track is applied inside the loader effect, before the
  // first fragment loads — see applyPreferredAudio.)

  // Switch audio track + remember the choice (used by the menu and the language bar).
  // In highest quality (1080p) with deep video buffers ahead, keep quality intact and ensure
  // hls.js starts fetching the new audio track immediately without getting stuck buffering.
  const changeAudio = (i) => {
    const h = hlsRef.current;
    const v = videoRef.current;
    const target = audioTracks[i];
    if (!target) return;
    if (partyActiveRef.current) {
      needsPartySnapRef.current = true;
      localLangSwitchRef.current = true;
    }
    const at = v?.currentTime ?? 0;
    const wasPlaying = Boolean(v && !v.paused);
    clearAudioSwitchGuard();

    pickAudio(h, target);
    setCurrentAudioTrackId(i);
    try { localStorage.setItem(AUDIO_PREF_KEY, target.lang || target.name || ""); } catch { /* ignore */ }

    if (h) {
      // Re-preserve saved/selected quality cleanly in case setAudioOption switched variant groups.
      let sd = false;
      try { sd = Boolean(navigator.connection?.saveData); } catch { /* ignore */ }
      if (h.levels?.length) {
        const qIdx = pickPreferredLevelIndex(h.levels, qualityPrefRef.current, { saveData: sd });
        h.autoLevelCapping = -1;
        h.nextLevel = qIdx;
        h.loadLevel = qIdx;
      }
      try { h.startLoad(Math.max(0, at - 0.1)); } catch { /* ignore */ }
    }

    if (!v) return;
    const t1 = setTimeout(() => {
      if (!audioSwitchGuardRef.current.active || hlsRef.current !== h) return;
      const jumpTo = pickAudioSwitchRecoveryTime(v.buffered, v.currentTime);
      if (jumpTo != null) {
        try { v.currentTime = jumpTo; } catch { /* ignore */ }
      } else if (v.readyState < 3 && h) {
        try { h.startLoad(Math.max(0, v.currentTime)); } catch { /* ignore */ }
      }
      if (wasPlaying && v.paused) v.play().catch(() => {});
    }, 450);

    // If MSE still stalls merging the new audio track into the old 1080p video buffer,
    // trigger a tiny 0.2s keyframe re-mux at currentTime cleanly without losing quality.
    const t2 = setTimeout(() => {
      const g = audioSwitchGuardRef.current;
      if (!g.active || !h || hlsRef.current !== h) return;
      const moved = Math.abs((v.currentTime || 0) - g.at) > 0.25 && v.readyState >= 3;
      if (moved) {
        setIsBuffering(false);
        clearAudioSwitchGuard();
        return;
      }
      try {
        const targetAt = Math.max(0, g.at - 0.2);
        h.stopLoad();
        h.startLoad(targetAt);
        v.currentTime = targetAt;
        if (g.wasPlaying) v.play().catch(() => {});
      } catch { /* ignore */ }
      clearAudioSwitchGuard();
    }, 1800);

    audioSwitchGuardRef.current = { active: true, at, wasPlaying, timers: [t1, t2] };
  };
  // End the intro: fade the language bar out, then let the player controls slide in.
  const endLangIntro = () => {
    if (langBarTimer.current) clearTimeout(langBarTimer.current);
    setShowLangBar(false);
    setLangIntro(false);
    setShowControls(true);
    showControlsRef.current = true;
  };
  const scheduleEndLangIntro = (ms) => {
    if (langBarTimer.current) clearTimeout(langBarTimer.current);
    langBarTimer.current = setTimeout(endLangIntro, ms);
  };
  // Hotstar-style intro: on load show ONLY the language bar (controls hidden); once it
  // dismisses, the player controls appear smoothly. Runs once per source.
  useEffect(() => {
    if (audioTracks.length > 1 && !langBarShownRef.current) {
      langBarShownRef.current = true;
      setLangIntro(!partyActiveRef.current);
      setShowLangBar(true);
      if (!partyActiveRef.current) {
        setShowControls(false);
        showControlsRef.current = false;
      }
      scheduleEndLangIntro(5000);
    }
  }, [audioTracks]);

  // Hotstar-style rating/advisory card: top-left on start, auto-dismiss. Once per source.
  const maturityLabel = maturityRating || "U/A 13+";
  const advisoryLabel = contentAdvisory || deriveAdvisory(genres);
  useEffect(() => {
    if (!isPlaying || ratingShownRef.current) return;
    ratingShownRef.current = true;
    // Do not flash the opening rating card if already deep into playback (resume / joining mid-movie).
    if ((videoRef.current?.currentTime || 0) > 60) return;
    setShowRating(true);
    // Clean start, like Hotstar: the card alone, controls tucked away so it never
    // sits on top of the title or the Quality/Audio icons.
    setShowControls(false);
    showControlsRef.current = false;
  }, [isPlaying]);
  useEffect(() => {
    if (!showRating) return undefined;
    const t = setTimeout(() => setShowRating(false), 5000);
    return () => clearTimeout(t);
  }, [showRating]);
  // New source → show the card again for the next title/episode.
  useEffect(() => { ratingShownRef.current = false; setShowRating(false); }, [src]);

  /* Stream languages: the bar once per title — switching language loads a new
     stream, and offering the bar again after every pick would be noise. The
     title is known by its first version. The viewer's saved language plays
     straight away when the title has it. */
  const streamLangKey = streamLangs ? (sources[0]?.url || "") : "";
  const streamLangShownRef = useRef("");
  useEffect(() => {
    if (!streamLangKey || streamLangShownRef.current === streamLangKey) return;
    streamLangShownRef.current = streamLangKey;
    let saved = "";
    try { saved = localStorage.getItem(AUDIO_PREF_KEY) || ""; } catch { /* ignore */ }
    const prefs = [resumeAudioLangRef.current, saved, preferredAudioLang].filter(Boolean);
    let want = null;
    for (const pref of prefs) {
      want = langOptions.find((v) => audioMatchesLang({ name: v.lang, lang: NAME_TO_CODE[v.lang.toLowerCase()] || "" }, pref));
      if (want) break;
    }
    // Never yank a playing stream mid-party when background sources populate; offer the language bar quietly instead.
    if (!partyActiveRef.current && want && want.url !== src) {
      pendingAutoSwitchUrlRef.current = want.url;
      switchVersion(want, false);
    }
    langBarShownRef.current = true;
    setLangIntro(!partyActiveRef.current);
    setShowLangBar(true);
    if (!partyActiveRef.current) {
      setShowControls(false);
      showControlsRef.current = false;
    }
    scheduleEndLangIntro(5000);
  }, [streamLangKey]);

  // Carry saved / default highest quality across multi-stream quality sources (e.g. Bastion / HDPlay4u versions).
  const streamQualKey = streamQualities.length > 1
    ? `${playingVersion?.lang || ""}|${streamQualities.map((v) => v.url).join("|")}`
    : "";
  useEffect(() => {
    if (!streamQualKey || streamQualityAppliedRef.current === streamQualKey) return;
    streamQualityAppliedRef.current = streamQualKey;
    if (partyActiveRef.current) return;
    const preferred = pickPreferredStreamVersion(streamQualities, qualityPrefRef.current);
    if (preferred && preferred.url !== src) {
      switchVersion(preferred, false);
    }
  }, [streamQualKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Report active audio language & multi-language availability to parent once known or changed.
  const playingVersionLang = playingVersion?.lang || "";
  useEffect(() => {
    if (!src || !onAudioInfoRef.current) return;
    if (pendingAutoSwitchUrlRef.current) {
      const stillOffered = (sources || []).some((s) => s?.url === pendingAutoSwitchUrlRef.current);
      if (src !== pendingAutoSwitchUrlRef.current && stillOffered) return;
      pendingAutoSwitchUrlRef.current = "";
    }

    const multiLang = audioTracks.length > 1 || streamLangs || extraLangs.length > 0;

    if (streamLangs && playingVersionLang) {
      const code = NAME_TO_CODE[playingVersionLang.toLowerCase()] || playingVersionLang.toLowerCase().slice(0, 12);
      const label = getLanguageName({ name: playingVersionLang, lang: code });
      if (code && label) {
        const info = { audioLang: code, audioLabel: String(label).slice(0, 24), multiLang: true };
        const key = `${src}|1|${info.audioLang}|${info.audioLabel}`;
        if (lastAudioReportKeyRef.current !== key) {
          lastAudioReportKeyRef.current = key;
          onAudioInfoRef.current(info);
        }
      }
      return;
    }

    if (multiLang) {
      const track = currentAudioTrackId >= 0 ? audioTracks[currentAudioTrackId] : null;
      const resolved = resolveAudioCodeAndLabel(track);
      const fallbackCode = playingVersionLang
        ? (NAME_TO_CODE[playingVersionLang.toLowerCase()] || playingVersionLang.toLowerCase()).slice(0, 12)
        : "";
      const fallbackVer = !resolved && fallbackCode
        ? {
            audioLang: fallbackCode,
            audioLabel: String(getLanguageName({ name: playingVersionLang, lang: fallbackCode })).slice(0, 24),
          }
        : null;
      const chosen = resolved || fallbackVer;
      if (!chosen) return;
      const info = { audioLang: chosen.audioLang, audioLabel: chosen.audioLabel, multiLang: true };
      const key = `${src}|1|${info.audioLang}|${info.audioLabel}`;
      if (lastAudioReportKeyRef.current !== key) {
        lastAudioReportKeyRef.current = key;
        onAudioInfoRef.current(info);
      }
      return;
    }

    // Single-language stream: wait until stream metadata/tracks confirm single language
    const singleReady = audioTracks.length === 1 || (!isHlsUrl(src) && duration > 0);
    if (!singleReady) return;
    const key = `${src}|0||`;
    if (lastAudioReportKeyRef.current !== key) {
      lastAudioReportKeyRef.current = key;
      onAudioInfoRef.current({ multiLang: false });
    }
  }, [src, sources, audioTracks, currentAudioTrackId, streamLangs, playingVersionLang, extraLangs.length, duration]);

  // Clean up the hidden scrub-preview hls + timer on unmount.
  useEffect(() => () => {
    if (previewSeekTimer.current) clearTimeout(previewSeekTimer.current);
    if (previewHlsRef.current) { try { previewHlsRef.current.destroy(); } catch { /* ignore */ } }
  }, []);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    dispatchPlayback({ type: v.paused ? "play" : "pause", position: v.currentTime || 0 });
  }, [dispatchPlayback]);

  /* Fullscreen, sideways. Android and desktop get the real thing, and the
     screen is locked to landscape while it lasts (where the browser allows
     it). iPhone gets ours, made with CSS — never Apple's player. */
  const fullscreenEl = () => document.fullscreenElement || document.webkitFullscreenElement;
  const enterFullscreen = async () => {
    const el = containerRef.current;
    if (!el) return false;
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (req) {
      try {
        await req.call(el, { navigationUI: "hide" });
        try { await screen.orientation?.lock?.("landscape"); } catch { /* not allowed here */ }
        return true;
      } catch { /* refused — usually no tap behind it */ }
      return false;
    }
    /* iPhone: no element full screen. Apple's own (the video's) is never
       used — it swaps our controls, languages and episodes for Apple's player,
       and closing it is how viewers lost the picture. The player fills the
       screen with CSS instead, turned sideways while the phone is upright. */
    setCssFullScreen(true);
    return true;
  };
  const exitFullscreen = () => {
    try { screen.orientation?.unlock?.(); } catch { /* nothing locked */ }
    if (fullscreenEl()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    setCssFullScreen(false);
  };
  const handleFullscreen = () => { if (fullscreenEl() || cssFullScreen) exitFullscreen(); else enterFullscreen(); };

  useEffect(() => {
    const sync = () => setIsFullScreen(!!fullscreenEl());
    const turn = () => setPortrait(window.innerHeight > window.innerWidth);
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("webkitfullscreenchange", sync);
    window.addEventListener("resize", turn);
    return () => {
      document.removeEventListener("fullscreenchange", sync);
      document.removeEventListener("webkitfullscreenchange", sync);
      window.removeEventListener("resize", turn);
      // Closing the player must not leave the phone stuck sideways or fullscreen.
      try { screen.orientation?.unlock?.(); } catch { /* nothing locked */ }
      try { if (fullscreenEl()) (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch { /* gone */ }
    };
  }, []);

  /* Phones: playing means fullscreen and sideways, as soon as it starts. A
     browser only allows fullscreen right after a tap, and the stream usually
     arrives a few seconds after the tap that asked for it — so if it is
     refused then, the viewer's first tap on the player does it. Once per
     player: someone who leaves fullscreen is not pushed back in. */
  const autoFsRef = useRef(false);
  useEffect(() => {
    const v = videoRef.current;
    const el = containerRef.current;
    if (!v || !el) return;
    const phone = Math.min(window.innerWidth, window.innerHeight) <= 820
      && (/Android|iPhone|iPod|Mobile/i.test(navigator.userAgent) || navigator.maxTouchPoints > 1);
    if (!phone) return;
    /* iPhone: no tap needed for the CSS fullscreen, so it simply goes in
       when playback starts, as Android does. */
    if (!(el.requestFullscreen || el.webkitRequestFullscreen)) {
      const onPlayingIos = () => { if (autoFsRef.current) return; autoFsRef.current = true; setCssFullScreen(true); };
      v.addEventListener("playing", onPlayingIos);
      return () => v.removeEventListener("playing", onPlayingIos);
    }
    let armed = false;
    const onTap = () => { el.removeEventListener("touchend", onTap); if (!fullscreenEl()) enterFullscreen(); };
    const onPlaying = async () => {
      if (autoFsRef.current) return;
      autoFsRef.current = true;
      if (!(await enterFullscreen())) { armed = true; el.addEventListener("touchend", onTap, { once: true }); }
    };
    v.addEventListener("playing", onPlaying);
    return () => {
      v.removeEventListener("playing", onPlaying);
      if (armed) el.removeEventListener("touchend", onTap);
    };
  }, []);

  /* iPhone: when Apple's fullscreen player closes, Safari can leave the page's
     video detached from its picture and sound — a black frame with the clock
     still running, worst with hls.js on iOS 17+ (ManagedMediaSource). So on
     webkitendfullscreen the stream is reconnected at the same second: hls.js
     re-attaches its media; a plain file or native HLS reloads from there.
     Then playback resumes if it was playing. */
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onEnd = () => {
      const at = v.currentTime || 0;
      const wasPlaying = !v.paused || isPlayingRef.current;
      setTimeout(() => {
        const h = hlsRef.current;
        if (h) {
          try { h.recoverMediaError(); } catch { /* destroyed */ }
        } else if (v.currentSrc && !v.currentSrc.startsWith("blob:")) {
          const base = v.currentSrc.split("#")[0];
          v.src = at > 1 ? `${base}#t=${Math.floor(at)}` : base;
          v.load();
        }
        let done = false;
        const resume = () => {
          if (done) return; done = true;
          try { if (Math.abs((v.currentTime || 0) - at) > 2) v.currentTime = at; } catch { /* not seekable yet */ }
          if (wasPlaying) v.play().catch(() => {});
        };
        v.addEventListener("loadedmetadata", resume, { once: true });
        setTimeout(resume, 900);
      }, 250);
    };
    v.addEventListener("webkitendfullscreen", onEnd);
    return () => v.removeEventListener("webkitendfullscreen", onEnd);
  }, []);

  const applySpeed = (rate) => {
    if (isPartyGuest) return;
    dispatchPlayback({ type: "rate", rate });
    setShowSettings(null);
  };

  const activeThumbsVtt = useMemo(
    () => thumbsVttUrl || sources.find((s) => s?.url === src && s?.thumbsVttUrl)?.thumbsVttUrl || "",
    [thumbsVttUrl, sources, src]
  );
  const [thumbCues, setThumbCues] = useState([]);

  useEffect(() => {
    if (!activeThumbsVtt) { setThumbCues([]); return; }
    let alive = true;
    const cached = thumbsVttCache.get(activeThumbsVtt);
    if (Array.isArray(cached)) {
      setThumbCues(cached);
      return;
    }
    const p = cached instanceof Promise
      ? cached
      : fetch(activeThumbsVtt)
          .then((r) => (r.ok ? r.text() : ""))
          .then((txt) => (txt ? parseThumbsVtt(txt, activeThumbsVtt) : []))
          .catch(() => []);
    if (!(cached instanceof Promise)) thumbsVttCache.set(activeThumbsVtt, p);
    p.then((cues) => {
      if (thumbsVttCache.get(activeThumbsVtt) === p) {
        if (cues.length) thumbsVttCache.set(activeThumbsVtt, cues);
        else thumbsVttCache.delete(activeThumbsVtt);
      }
      if (alive) setThumbCues(cues);
    });
    return () => { alive = false; };
  }, [activeThumbsVtt]);

  // ── Scrub thumbnail preview (Netflix/Hotstar style) ──────────────────────
  // A hidden <video> loads the same source (lazily) and is seeked to the hovered
  // position; its frame is shown above the progress bar.
  const ensurePreview = useCallback(() => {
    if (activeThumbsVtt) return;
    const pv = previewRef.current;
    if (!pv || pv.dataset.ready) return;
    // Phones: skip it. A second HLS instance means a second decoder + a parallel
    // segment download competing with playback — the main cause of slow, stuttery
    // scrubbing on mobile (and Hotstar/Netflix don't show scrub previews there).
    if (Math.min(window.innerWidth, window.innerHeight) <= 820) return;
    // Proxied streams: same reason. Every hover would pull full-size segments
    // through the proxy alongside the ones playback — or a seek — is waiting on.
    if (isProxied(src)) return;
    pv.muted = true;
    // "Prime" the decoder — a muted play→pause makes the element actually render
    // frames when we seek it (otherwise a never-played <video> can stay black).
    const prime = () => { pv.play().then(() => pv.pause()).catch(() => {}); };
    if (isHlsUrl(src) && Hls.isSupported()) {
      const q = src.includes("?") ? src.slice(src.indexOf("?") + 1) : "";   // carry token to children
      const pcfg = { maxBufferLength: 4, startLevel: 0, capLevelToPlayerSize: false };
      if (q) {
        class PreviewTokenLoader extends Hls.DefaultConfig.loader {
          load(context, config, callbacks) {
            if (context?.url && !context.url.includes("?")) context.url += "?" + q;
            super.load(context, config, callbacks);
          }
        }
        pcfg.loader = PreviewTokenLoader;
      }
      const h = new Hls(pcfg);
      previewHlsRef.current = h;
      h.loadSource(src);
      h.attachMedia(pv);
      h.on(Hls.Events.MANIFEST_PARSED, () => { h.currentLevel = 0; prime(); });  // lowest quality → light
    } else if (src) {
      pv.src = src;
      pv.addEventListener("loadedmetadata", prime, { once: true });
    }
    pv.dataset.ready = "1";
  }, [src, activeThumbsVtt]);

  // Seek from the memoized progress bar and carry on playing from there.
  const handleSeekTo = useCallback((secs) => {
    if (!duration || !videoRef.current) return;
    jumpToTime(secs, { autoResume: true });
  }, [duration, jumpToTime]);

  /* ── Where the subtitles sit ─────────────────────────────────────────────
     The browser puts cues at the very bottom of the VIDEO ELEMENT, which is
     wrong here twice over. The element is object-contain, so on a wide film
     its bottom edge is the letterbox bar, not the picture — subtitles land in
     the black. And our controls are custom, so the browser does not know to
     lift the cues clear of them the way it does for its own.

     ::cue cannot move a cue; only its `line` can. With snapToLines off, line
     is a percentage down the box, so this parks the text inside the picture
     and above the control bar.

     Re-applied on every cuechange because HLS streams add cues as segments
     arrive — positioning only what exists when a track is switched on would
     leave everything after the first few seconds back at the bottom. */
  const positionCues = useCallback((track) => {
    if (!track || !track.cues) return;
    const { line, delay } = subStyleRef.current;
    const zoomCap = aspectModeRef.current === "zoom" ? 78 : 100;
    const effectiveLine = Math.min(line, zoomCap, showControlsRef.current ? 72 : 100);
    for (const cue of track.cues) {
      cue.snapToLines = false;
      cue.line = effectiveLine; // % from the top — lift clear of bottom bar when HUD is visible
      cue.align = "center";
      cue.position = 50;
      /* Sync: each cue moved by the change since it was last moved, so a
         cue is never shifted twice and new cues get the whole delay. */
      const had = cueShift.current.get(cue) || 0;
      if (had !== delay) {
        const d = delay - had;
        if (d > 0) { cue.endTime += d; cue.startTime += d; } else { cue.startTime = Math.max(0, cue.startTime + d); cue.endTime = Math.max(cue.startTime + 0.05, cue.endTime + d); }
        cueShift.current.set(cue, delay);
      }
    }
  }, []);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const tracks = v.textTracks;
    if (!tracks) return;

    const onCueChange = (e) => positionCues(e.target);
    const attach = () => {
      for (let i = 0; i < tracks.length; i++) {
        const t = tracks[i];
        if (t.mode !== "showing") continue;
        positionCues(t);
        t.removeEventListener("cuechange", onCueChange);
        t.addEventListener("cuechange", onCueChange);
      }
    };
    attach();
    tracks.addEventListener?.("change", attach);
    /* Cues can also be parsed slightly after the track is switched on. */
    const t = setTimeout(attach, 400);
    return () => {
      clearTimeout(t);
      tracks.removeEventListener?.("change", attach);
      for (let i = 0; i < tracks.length; i++) tracks[i].removeEventListener("cuechange", onCueChange);
    };
  }, [currentSubtitleId, positionCues, externalSubUrl, subStyle.line, subStyle.delay, showControls, aspectMode]);

  const changeSubtitles = (id) => {
    if (hlsRef.current) {
      hlsRef.current.subtitleTrack = id;
      hlsRef.current.subtitleDisplay = id !== -1;
    }
    const tracks = videoRef.current.textTracks;
    for (let i = 0; i < tracks.length; i++) {
        tracks[i].mode = (id === 999 && i === tracks.length - 1) || (id !== -1 && id !== 999 && i === id) ? 'showing' : 'disabled';
    }
    if (id === -1) {
      setProviderSubUrl("");
      savePlayerPrefs({ subOn: false });
    } else if (id === 999) {
      savePlayerPrefs({ subOn: true });
    } else {
      setProviderSubUrl("");
      setOnlineSubId("");
      const hSub = hlsRef.current?.subtitleTracks?.[id];
      const vSub = tracks?.[id];
      const subLang = hSub?.lang || hSub?.name || vSub?.language || vSub?.label || "";
      savePlayerPrefs({ subOn: true, ...(subLang ? { subLang } : {}) });
    }
    setCurrentSubtitleId(id);
    setShowSettings(null);
  };
  keyActionsRef.current = { togglePlay, handleFullscreen, changeSubtitles, applySpeed, playNext, playPrev };

  // Watch Party: report player buffer readiness unless user is mid-swap on their own local audio stream.
  useEffect(() => {
    if (!partyActive) return;
    if (localLangSwitchRef.current && isBuffering) return;
    partyRef.current?.sendReady?.(!isBuffering);
  }, [partyActive, isBuffering]);

  // Helper to snap <video> cleanly to live Watch Party clock (used on state updates + language/src switches).
  const syncVideoToPartyNow = useCallback((overrideState = null) => {
    const p = partyRef.current;
    const st = overrideState || p?.state;
    const v = videoRef.current;
    if (!p?.active || !st || !v) return;

    const langShift = localLangOffsetRef.current || 0;
    const seqChanged = st.seq !== lastPartySeqRef.current;
    lastPartySeqRef.current = st.seq;

    if (!seqChanged && nudgeDirRef.current !== 0 && !needsPartySnapRef.current) return;

    clearTimeout(partyPlayTimerRef.current);
    applyingPartyRef.current = true;
    try {
      const targetRate = Number(st.rate) || 1;
      if (Math.abs((v.playbackRate || 1) - targetRate) > 0.01 && nudgeDirRef.current === 0) {
        v.playbackRate = targetRate;
        setPlaybackRate(targetRate);
      }

      const estServerNow = Date.now() + (p.offsetMs || 0);
      const waitMs = st.startAtServerMs != null ? st.startAtServerMs - estServerNow : 0;

      if (st.pendingPlay) {
        if (!v.paused) try { v.pause(); } catch { /* ignore */ }
        const targetPos = Math.max(0, (Number(st.position) || 0) + langShift);
        if (Math.abs((v.currentTime || 0) - targetPos) > 0.6) {
          applyLocalSeek(targetPos);
        }
      } else if (st.playing && waitMs > 50 && waitMs < 4000) {
        if (!v.paused) try { v.pause(); } catch { /* ignore */ }
        const targetPos = Math.max(0, (Number(st.position) || 0) + langShift);
        if (Math.abs((v.currentTime || 0) - targetPos) > 0.4) {
          applyLocalSeek(targetPos);
        }
        partyPlayTimerRef.current = setTimeout(() => {
          const vid = videoRef.current;
          if (!vid) return;
          applyingPartyRef.current = true;
          vid.play().catch(() => {
            try { vid.muted = true; setIsMuted(true); setAutoMutedNotice(true); vid.play().catch(() => {}); } catch { /* ignore */ }
          }).finally(() => {
            setTimeout(() => { applyingPartyRef.current = false; }, 0);
          });
        }, waitMs);
      } else if (st.playing) {
        const desired = Math.max(0, p.computeDesiredPosition(st) + langShift);
        if (Math.abs((v.currentTime || 0) - desired) > (needsPartySnapRef.current ? 0.5 : 1.8)) {
          applyLocalSeek(desired, { autoResume: true });
        } else if (v.paused) {
          v.play().catch(() => {
            try { v.muted = true; setIsMuted(true); setAutoMutedNotice(true); v.play().catch(() => {}); } catch { /* ignore */ }
          });
        }
        if (v.readyState >= 2) {
          needsPartySnapRef.current = false;
          localLangSwitchRef.current = false;
          setSyncingParty(false);
        }
      } else {
        if (!v.paused) try { v.pause(); } catch { /* ignore */ }
        const targetPos = Math.max(0, (Number(st.position) || 0) + langShift);
        if (Math.abs((v.currentTime || 0) - targetPos) > 0.5) {
          applyLocalSeek(targetPos);
        }
        if (v.readyState >= 2) {
          needsPartySnapRef.current = false;
          localLangSwitchRef.current = false;
          setSyncingParty(false);
        }
      }
    } finally {
      setTimeout(() => { applyingPartyRef.current = false; }, 0);
    }
  }, [applyLocalSeek]);
  syncVideoToPartyRef.current = syncVideoToPartyNow;

  // Whenever src changes while in a party (e.g., user picked another language version), demand a clean resync once loaded.
  useEffect(() => {
    if (partyActiveRef.current) {
      needsPartySnapRef.current = true;
    }
  }, [src]);

  // Reset manual pace offset & check guards when leaving a room.
  useEffect(() => {
    if (!partyActive) {
      setLocalLangOffsetSec(0);
      readyCheckRunRef.current = false;
      setConfirmTransferTo(null);
      setLeavePromptOpen(false);
    }
  }, [partyActive]);

  useEffect(() => {
    if (party?.readyCheck) readyCheckRunRef.current = true;
  }, [party?.readyCheck]);

  // Dismiss late-joiner catch-up pill automatically after 6 seconds
  const joinedAtPosVal = party?.joinedAtInfo?.position;
  const dismissJoinedAt = party?.dismissJoinedAt;
  useEffect(() => {
    if (!(joinedAtPosVal > 30)) return undefined;
    const t = setTimeout(() => dismissJoinedAt?.(), 6000);
    return () => clearTimeout(t);
  }, [joinedAtPosVal, dismissJoinedAt]);

  // Reset videoReadyForCheck cleanly on source change until canplay/loadedmetadata
  useEffect(() => {
    setVideoReadyForCheck(false);
  }, [src, currentIndex]);

  // Watch Party: apply authoritative room state transitions (play/pause/seek/rate/episode/startAtServerMs).
  useEffect(() => {
    const st = party?.state;
    const v = videoRef.current;
    if (!partyActive || !st || !v) return;

    // Episode switch sync from host
    if (st.title && st.title.season != null && st.title.episode != null && onPartyEpisodeSyncRef.current) {
      const targetKey = `${st.title.id || ""}|${st.title.season}|${st.title.episode}`;
      const localKey = `${tmdbId || imdbId || partyTitleInfo?.id || partyTitleInfo?.slug || title || ""}|${currentSeason}|${currentEpNum}`;
      if (targetKey !== localKey && targetKey !== lastPartyEpSyncRef.current) {
        lastPartyEpSyncRef.current = targetKey;
        onPartyEpisodeSyncRef.current(st.title);
      }
    }

    syncVideoToPartyNow(st);
  }, [partyActive, party?.state, party?.offsetMs, localLangOffsetSec, syncVideoToPartyNow, tmdbId, imdbId, partyTitleInfo, title, currentSeason, currentEpNum]);

  // Watch Party: 500ms follower drift monitor + visibilitychange immediate resync.
  useEffect(() => {
    if (!partyActive) {
      nudgeDirRef.current = 0;
      return undefined;
    }

    const resyncNow = (immediateJump = false) => {
      const p = partyRef.current;
      const st = p?.state;
      const v = videoRef.current;
      if (!p?.active || !st || !v) return;
      const langShift = localLangOffsetRef.current || 0;
      const baseRate = Number(st.rate) || 1;

      if (!st.playing || st.pendingPlay) {
        if (nudgeDirRef.current !== 0) {
          nudgeDirRef.current = 0;
          v.playbackRate = baseRate;
        }
        if (!v.paused) {
          applyingPartyRef.current = true;
          try { v.pause(); } catch { /* ignore */ }
          setTimeout(() => { applyingPartyRef.current = false; }, 0);
        }
        const pausedTarget = Math.max(0, (Number(st.position) || 0) + langShift);
        if (!p.isHost && v.readyState >= 1 && Math.abs((v.currentTime || 0) - pausedTarget) > 0.6) {
          applyingPartyRef.current = true;
          applyLocalSeek(pausedTarget);
          setTimeout(() => { applyingPartyRef.current = false; }, 0);
        }
        return;
      }

      const estServerNow = Date.now() + (p.offsetMs || 0);
      if (st.startAtServerMs != null && estServerNow < st.startAtServerMs) return;

      // Host advances the canonical stream; followers track the server clock.
      if (p.isHost) return;
      if (v.readyState < 2) return;

      const desired = Math.max(0, p.computeDesiredPosition(st) + langShift);
      const drift = desired - (v.currentTime || 0);
      const absDrift = Math.abs(drift);

      try {
        if (localStorage.getItem("anchorhd_party_debug") === "1" && Date.now() - lastDebugLogRef.current >= 5000) {
          lastDebugLogRef.current = Date.now();
          console.log("[WatchParty drift]", {
            driftMs: Math.round(drift * 1000),
            langOffsetSec: langShift,
            rttMs: p.rttMs,
            offsetMs: p.offsetMs,
            transport: p.transport,
            seq: st.seq,
          });
        }
      } catch { /* ignore storage unavailable */ }

      // Ensure a follower never stays paused (e.g. after switching audio track / seeking) while party plays.
      if (v.paused) {
        applyingPartyRef.current = true;
        if (absDrift > 0.5) applyLocalSeek(desired, { autoResume: true });
        else v.play().catch(() => {
          try { v.muted = true; setIsMuted(true); setAutoMutedNotice(true); v.play().catch(() => {}); } catch { /* ignore */ }
        });
        setTimeout(() => { applyingPartyRef.current = false; }, 0);
        return;
      }

      if (immediateJump && absDrift > 0.4) {
        nudgeDirRef.current = 0;
        v.playbackRate = baseRate;
        applyingPartyRef.current = true;
        applyLocalSeek(desired, { autoResume: true });
        setTimeout(() => { applyingPartyRef.current = false; }, 0);
        return;
      }

      if (absDrift > 2.0) {
        nudgeDirRef.current = 0;
        v.playbackRate = baseRate;
        setSyncingParty(true);
        clearTimeout(syncingTimerRef.current);
        syncingTimerRef.current = setTimeout(() => setSyncingParty(false), 1200);
        applyingPartyRef.current = true;
        applyLocalSeek(desired, { autoResume: true });
        setTimeout(() => { applyingPartyRef.current = false; }, 0);
      } else if (absDrift >= 0.3) {
        const factor = drift > 0 ? 1.05 : 0.95;
        nudgeDirRef.current = factor;
        const target = +(baseRate * factor).toFixed(3);
        if (Math.abs((v.playbackRate || 1) - target) > 0.01) {
          v.playbackRate = target;
        }
      } else if (nudgeDirRef.current !== 0 && absDrift < 0.1) {
        nudgeDirRef.current = 0;
        v.playbackRate = baseRate;
      }
    };

    const id = setInterval(() => resyncNow(false), 500);
    const onVis = () => {
      if (document.visibilityState === "visible") resyncNow(true);
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [partyActive, applyLocalSeek]);

  const handleSubtitleUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const raw = await file.text();
      const vtt = toVtt(raw);   // .srt → WebVTT (or pass a real .vtt through)
      const url = URL.createObjectURL(new Blob([vtt], { type: "text/vtt" }));
      setExternalSubUrl((prev) => { if (prev) URL.revokeObjectURL(prev); return url; });
      setExternalSubLabel("Uploaded"); setOnlineSubId("");
      setCurrentSubtitleId(999);
      setShowSettings(null);
    } catch {
      /* ignore unreadable file */
    }
    e.target.value = "";   // allow re-uploading the same filename
  };
  // A subtitle found online: VTT text from /api/subs, shown like an uploaded one.
  const pickOnlineSubtitle = (vtt, label, id) => {
    const url = URL.createObjectURL(new Blob([vtt], { type: "text/vtt" }));
    setExternalSubUrl((prev) => { if (prev) URL.revokeObjectURL(prev); return url; });
    setExternalSubLabel(label); setOnlineSubId(id); setProviderSubUrl("");
    setCurrentSubtitleId(999);
  };
  // A subtitle provided by Castle / MovieBox alongside the stream: fetch proxied VTT into a Blob <track>.
  const pickProviderSubtitle = useCallback(async (sub, { closeMenu = true } = {}) => {
    if (!sub?.url) return;
    const seq = ++providerSubSeqRef.current;
    try {
      const r = await fetch(sub.url);
      if (!r.ok || seq !== providerSubSeqRef.current) return;
      const vtt = toVtt(await r.text());
      if (seq !== providerSubSeqRef.current) return;
      const blobUrl = URL.createObjectURL(new Blob([vtt], { type: "text/vtt" }));
      setExternalSubUrl((prev) => { if (prev) URL.revokeObjectURL(prev); return blobUrl; });
      const label = getLanguageName({ lang: sub.lang, name: sub.name });
      setExternalSubLabel(label);
      setOnlineSubId("");
      setProviderSubUrl(sub.url);
      setCurrentSubtitleId(999);
      const prefLang = sub.lang || sub.name || "";
      savePlayerPrefs({ subOn: true, ...(prefLang ? { subLang: prefLang } : {}) });
      if (closeMenu) setShowSettings(null);
    } catch {
      /* keep playback uninterrupted if subtitle file fails to load */
    }
  }, []);
  // Auto-enable preferred/default Castle or MovieBox MP4 subtitle when stream has no embedded HLS subtitle tracks.
  useEffect(() => {
    if (isBuffering || subtitleTracks.length > 0 || !extraProviderSubs.length || appliedSubRef.current) return;
    const prefs = loadPlayerPrefs();
    if (prefs.subOn === false) {
      appliedSubRef.current = true;
      return;
    }
    let pick = null;
    if (prefs.subLang) {
      pick = extraProviderSubs.find((t) => audioMatchesLang(t, prefs.subLang)
        || String(t.name || "").toLowerCase() === String(prefs.subLang).toLowerCase());
    }
    if (!pick) {
      pick = extraProviderSubs.find((t) => t.isDefault)
        || extraProviderSubs.find((t) => t.lang === "en")
        || extraProviderSubs[0];
    }
    appliedSubRef.current = true;
    if (pick) pickProviderSubtitle(pick, { closeMenu: false });
  }, [isBuffering, subtitleTracks.length, extraProviderSubs, pickProviderSubtitle]);
  // Another episode's subtitle does not fit this one.
  useEffect(() => {
    providerSubSeqRef.current += 1;
    if (!onlineSubId && !providerSubUrl) return;
    setExternalSubUrl((prev) => { if (prev) URL.revokeObjectURL(prev); return null; });
    setOnlineSubId(""); setProviderSubUrl(""); setCurrentSubtitleId(-1);
  }, [src]);   // eslint-disable-line react-hooks/exhaustive-deps

  /* Quality & Audio menus open from the top-right buttons, so their panel drops
     down from there (not the bottom) — otherwise the menu lands far from the
     click. Speed/legacy menus stay bottom-right. */
  const topAnchoredMenu = showSettings === 'quality' || showSettings === 'audiosubs' || showSettings === 'party';

  /* Short label beside the top-right Quality button — the level playing now. */
  const playingHeight = levels[playingLevel]?.height;
  const qualityLabel = (() => {
    if (levels.length > 1) {
      if (currentLevel === -1) return playingHeight ? `Auto · ${playingHeight}p` : "Auto";
      return levels[currentLevel]?.height ? `${levels[currentLevel].height}p` : "Auto";
    }
    if (streamQualities.length > 1) { const cur = streamQualities.find((v) => v.url === src); return cur?.height ? `${cur.height}p` : (quality || "HD"); }
    return quality || "HD";
  })();

  const redirectToPartyLogin = useCallback(() => {
    const ret = `${window.location.pathname}${window.location.search || ""}`;
    if (typeof onRequireLogin === "function") {
      onRequireLogin(ret);
    } else {
      window.location.assign(buildLoginReturnUrl(ret));
    }
  }, [onRequireLogin]);

  const openWatchTogether = async (btnEl) => {
    openerBtnRef.current = btnEl;
    setPartyPanelError("");
    const auth = await getPartyAuthSession();
    if (!auth.loggedIn || !auth.token) {
      redirectToPartyLogin();
      return;
    }
    setPartyAuthUser(auth);
    setShowSettings((prev) => (prev === "party" ? null : "party"));
  };

  const handleStartParty = async () => {
    setPartyPanelError("");
    setPartyBusy(true);
    const metaTitle = partyTitleInfo || {
      id: String(tmdbId || imdbId || title || "title"),
      name: title,
      title,
      poster,
      type: isSeries ? "tv" : "movie",
      season: isSeries ? currentSeason : null,
      episode: isSeries ? currentEpNum : null,
    };
    const res = await party.createRoom({
      title: metaTitle,
      position: videoRef.current?.currentTime || 0,
    });
    setPartyBusy(false);
    if (!res?.ok) {
      if (res?.error === "unauthorized") redirectToPartyLogin();
      else setPartyPanelError(res?.message || "Could not create watch party");
    }
  };

  const handleJoinPartyByCode = () => {
    const c = partyCodeInput.trim().toUpperCase();
    if (c.length < 5) {
      setPartyPanelError("Enter a valid 7-character party code");
      return;
    }
    setPartyPanelError("");
    party.connect(c, { ready: !isBuffering });
  };

  const handleCopyInvite = async () => {
    if (!party?.code) return;
    const url = `${window.location.origin}/party/${party.code}`;
    try {
      const coarse = window.matchMedia?.("(pointer: coarse)")?.matches;
      if (coarse && navigator.share) {
        await navigator.share({
          title: title ? `Watch ${title} together` : "Join my Watch Party",
          text: `Join my 1AnchorMovies Watch Party (Code: ${party.code})`,
          url,
        });
        return;
      }
    } catch { /* user dismissed native share or unsupported; copy instead */ }
    try {
      await navigator.clipboard?.writeText?.(url);
      setPartyCopied(true);
      clearTimeout(partyCopiedTimerRef.current);
      partyCopiedTimerRef.current = setTimeout(() => setPartyCopied(false), 2000);
    } catch { /* ignore clipboard unavailable */ }
  };

  const videoFitClass =
    aspectMode === "fill" || aspectMode === "zoom"
      ? "object-cover"
      : aspectMode === "stretch"
        ? "object-fill"
        : "object-contain";

  return (
    <div
      ref={containerRef}
      className={`${cssFullScreen ? "fixed z-[10000]" : inline ? "relative w-full h-full" : "fixed inset-0 w-full h-[100dvh]"} bg-black group overflow-hidden font-sans text-white select-none transition-all ${(locked ? lockHint : (showControls || langIntro)) ? "" : "cursor-none"}`}
      style={{
        touchAction: "manipulation",   /* no double-tap zoom stealing our gestures */
        ...(cssFullScreen ? (rotated
          // Upright phone: the player as wide as the screen is tall, turned a quarter.
          ? { top: 0, left: 0, width: "100dvh", height: "100vw", transform: "rotate(90deg) translateY(-100%)", transformOrigin: "top left" }
          : { inset: 0, width: "100vw", height: "100dvh" }) : {}),
      }}
      onMouseMove={() => {
        if (Date.now() - lastTouchRef.current < 900) return;
        if (locked) { showLockHint(2000); return; }
        if (showSettings || showVolumeSlider) { bumpControls(true); clearTimeout(hideTimer.current); return; }
        bumpControls(true);
      }}
      onMouseLeave={() => {
        if (locked && !unlocking) hideLockHint();
      }}
    >
      {/* cursor-none while the HUD is hidden — otherwise the pointer sits on top
          of a fullscreen movie forever */}
      <style>{subtitleCss("video.anchorhd-video", subStyle)}</style>
      <video ref={videoRef} webkit-playsinline="true" preload="auto"
        className={`anchorhd-video w-full h-full ${videoFitClass} bg-black transition-transform duration-300 ${showControls && !locked ? "cursor-pointer" : (locked && lockHint ? "cursor-default" : "cursor-none")}`}
        style={aspectMode === "zoom" ? { transform: "scale(1.18)" } : undefined}
        playsInline autoPlay
        onTouchStart={(e) => { lastTouchRef.current = Date.now(); onVideoTouchStart(e); }}
        onTouchMove={onVideoTouchMove}
        onTouchEnd={(e) => { lastTouchRef.current = Date.now(); onVideoTouchEnd(e); }}
        onTouchCancel={() => { swipeRef.current = null; pinchRef.current = null; setSwipeHud(null); endHold(); }}
        onClick={() => {
          // Touch devices emit a click after touchend — the gesture handler
          // already dealt with it.
          if (locked || Date.now() - lastTouchRef.current < 900) return;
          togglePlay();
          bumpControls(true);
        }}
        onProgress={() => syncBuffered(videoRef.current)}
        onCanPlay={() => {
          setIsBuffering(false);
          setVideoReadyForCheck(true);
          syncBuffered(videoRef.current);
          if (partyActiveRef.current && needsPartySnapRef.current) {
            syncVideoToPartyRef.current?.();
          }
        }}
        onSeeked={() => { setIsBuffering(false); syncBuffered(videoRef.current); }}
        onTimeUpdate={() => {
          const v = videoRef.current; if (!v) return;
          if (shouldBlockNoticeDuration(v.duration)) {
            console.warn('[VideoPlayer] Blocked short notice video (' + Math.round(v.duration) + 's) via onTimeUpdate');
            try { v.pause(); } catch { /* ignore */ }
            refreshRef.current?.(0);
            return;
          }
          setCurrentTime(v.currentTime);
          if (!v.paused && v.readyState >= 3) {
            setIsBuffering(false);
            if (audioSwitchGuardRef.current.active && Math.abs(v.currentTime - audioSwitchGuardRef.current.at) > 0.25) {
              clearAudioSwitchGuard();
            }
          }
          syncBuffered(v);
          if (onProgress) onProgress(v.currentTime, v.duration, { immediate: false });
        }}
        onDurationChange={() => {
          const v = videoRef.current; if (!v) return;
          if (shouldBlockNoticeDuration(v.duration)) {
            console.warn('[VideoPlayer] Blocked short notice video (' + Math.round(v.duration) + 's) via onDurationChange');
            try { v.pause(); } catch { /* ignore */ }
            refreshRef.current?.(0);
            return;
          }
          setDuration(v.duration);
        }}
        onLoadedMetadata={() => {
          const v = videoRef.current; if (!v) return;
          // Notice video guard (respects MovieBox admin toggle).
          if (shouldBlockNoticeDuration(v.duration)) {
            console.warn('[VideoPlayer] Blocked short notice video (' + Math.round(v.duration) + 's) via loadedmetadata');
            try { v.pause(); } catch { /* ignore */ }
            refreshRef.current?.(0);
            return;
          }
          setDuration(v.duration);
          if (v.readyState >= 2) setVideoReadyForCheck(true);
          v.playbackRate = playbackRate;   // keep chosen speed across episodes
          if (partyActiveRef.current && partyRef.current?.state) {
            syncVideoToPartyRef.current?.();
          } else if (startTime > 1 && !didSeekRef.current && startTime < v.duration - 5
              && Math.abs(v.currentTime - startTime) > 2) {
            try { v.currentTime = startTime; } catch { /* ignore */ }
          }
          didSeekRef.current = true;
        }}
        onWaiting={() => setIsBuffering(true)}
        onPlaying={() => {
          const v = videoRef.current;
          if (v && shouldBlockNoticeDuration(v.duration)) {
            try { v.pause(); } catch { /* ignore */ }
            refreshRef.current?.(0);
            return;
          }
          setIsBuffering(false);
          setIsPlaying(true);
        }}
        onPlay={() => {
          const v = videoRef.current;
          if (v && shouldBlockNoticeDuration(v.duration)) {
            try { v.pause(); } catch { /* ignore */ }
            refreshRef.current?.(0);
            return;
          }
          setMovieEnded(false);
          setIsPlaying(true);
        }}
        onPause={() => {
          setIsPlaying(false);
          const v = videoRef.current;
          if (v && v.duration > 0 && progressCbRef.current) {
            progressCbRef.current(v.currentTime, v.duration, { immediate: true });
          }
        }}
        onEnded={handleVideoEnd}
      >
        {externalSubUrl && <track key={externalSubUrl} kind="subtitles" src={externalSubUrl} srcLang="en" label={externalSubLabel} default />}
      </video>

      {/* Floating emoji reactions layer — inside container (rotates with iPhone CSS fullscreen), hidden while PausedOverlay shows */}
      <ReactionLayer
        sprites={partyReactions.sprites}
        currentUserId={party?.userId || ""}
        visible={partyActive && showReactions && !pausedDetails}
        simpleMode={reactionEffects === "simple"}
        moment={partyReactions.moment}
        onSpriteEnd={partyReactions.removeSprite}
      />

      {/* Ready check dialog & synced 3-2-1 countdown */}
      {partyActive && (
        <ReadyCheck
          readyCheck={party?.readyCheck}
          members={party?.members || []}
          currentUserId={party?.userId || ""}
          isHost={isPartyHost}
          offsetMs={party?.offsetMs || 0}
          startAtServerMs={party?.state?.startAtServerMs}
          playing={Boolean(party?.state?.playing)}
          videoReady={videoReadyForCheck}
          onAnswer={party?.answerReadyCheck}
          onStartNow={party?.startReadyCheckNow}
          onCancel={party?.cancelReadyCheck}
          onUnlockAudio={() => {
            const v = videoRef.current;
            if (!v) return;
            try {
              v.muted = false;
              setIsMuted(false);
              setAutoMutedNotice(false);
              v.play().then(() => {
                if (!partyRef.current?.state?.playing) v.pause();
              }).catch(() => {});
            } catch { /* ignore unlock attempt */ }
          }}
        />
      )}

      {/* --- RATING / ADVISORY CARD (Hotstar-style, on start) --- */}
      {/* Only while the HUD is hidden, so it never overlaps the title or the
          top-right Quality / Audio icons — moving the mouse brings the controls
          up and fades the card out, exactly like Hotstar. */}
      <div className={`absolute top-0 inset-x-0 p-5 sm:p-8 md:p-10 flex items-start justify-between z-[80] pointer-events-none transition-opacity duration-700 ${showRating && isPlaying && !showControls && !pausedDetails && !locked ? "opacity-100" : "opacity-0"}`}>
        <div className="flex items-stretch gap-3">
          <span className="w-[3px] rounded-full bg-blue-500 shrink-0" />
          <div className="min-w-0">
            <p className="text-lg sm:text-2xl font-semibold text-white leading-tight">Rated {maturityLabel}</p>
            <p className="mt-1 text-[11px] sm:text-sm text-white/55 truncate">{advisoryLabel}</p>
          </div>
        </div>
        <Sparkles className="w-7 h-7 sm:w-9 sm:h-9 text-white/90 shrink-0" strokeWidth={1.25} />
      </div>

      {/* A3: Web brightness dimming overlay + Swipe HUD */}
      {brightnessDim > 0 && (
        <div aria-hidden="true" className="absolute inset-0 bg-black pointer-events-none z-[15]" style={{ opacity: brightnessDim }} />
      )}
      {swipeHud && (
        <div className="absolute inset-0 flex items-center justify-center z-[85] pointer-events-none">
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-black/80 backdrop-blur-md border border-white/20 text-white text-sm font-bold shadow-2xl">
            {swipeHud.kind === "vol" && <Volume2 className="w-4 h-4 text-blue-400" />}
            {swipeHud.kind === "bright" && <Sun className="w-4 h-4 text-amber-300" />}
            {swipeHud.kind === "aspect" && <Ratio className="w-4 h-4 text-blue-400" />}
            <span>{swipeHud.text}</span>
          </div>
        </div>
      )}

      {/* A3b: Lock mode — auto-hides unlock button after 2s; tap or mouse hover brings it back */}
      {locked && (
        <div
          className="absolute inset-0 z-[110] flex flex-col items-center justify-end pb-10 sm:pb-14 touch-land:pb-5"
          onClick={(e) => {
            e.stopPropagation();
            if (Date.now() - lastLockTouchRef.current < 700 || unlocking) return;
            showLockHint(2000);
          }}
          onMouseMove={() => {
            if (Date.now() - lastTouchRef.current < 900) return;
            showLockHint(2000);
          }}
          onTouchStart={(e) => {
            e.stopPropagation();
            lastTouchRef.current = Date.now();
            lastLockTouchRef.current = Date.now();
          }}
          onTouchMove={(e) => e.stopPropagation()}
          onTouchEnd={(e) => {
            e.stopPropagation();
            lastTouchRef.current = Date.now();
            lastLockTouchRef.current = Date.now();
            if (unlocking) return;
            if (lockHint) hideLockHint();
            else showLockHint(2000);
          }}
        >
          <button
            type="button"
            aria-label="Hold to unlock controls"
            onClick={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onTouchEnd={(e) => e.stopPropagation()}
            onMouseEnter={() => {
              if (Date.now() - lastTouchRef.current < 900) return;
              clearTimeout(lockHintTimerRef.current);
              setLockHint(true);
            }}
            onMouseLeave={() => {
              if (Date.now() - lastTouchRef.current < 900 || unlocking) return;
              showLockHint(2000);
            }}
            onPointerDown={(e) => {
              e.stopPropagation();
              clearTimeout(lockHintTimerRef.current);
              clearTimeout(unlockTimerRef.current);
              setLockHint(true);
              setUnlocking(true);
              unlockTimerRef.current = setTimeout(() => {
                setLocked(false);
                setUnlocking(false);
                setLockHint(false);
                bumpControls(true);
              }, 600);
            }}
            onPointerUp={() => { clearTimeout(unlockTimerRef.current); setUnlocking(false); showLockHint(2000); }}
            onPointerCancel={() => { clearTimeout(unlockTimerRef.current); setUnlocking(false); showLockHint(2000); }}
            onPointerLeave={() => { clearTimeout(unlockTimerRef.current); setUnlocking(false); }}
            className={`min-h-11 min-w-11 inline-flex items-center gap-2 px-4 py-2.5 rounded-full border text-xs sm:text-sm font-bold shadow-2xl transition-all duration-200 select-none ${
              lockHint || unlocking
                ? "opacity-100 translate-y-0"
                : "opacity-0 translate-y-2 pointer-events-none"
            } ${
              unlocking
                ? "bg-blue-600/90 border-blue-400 text-white scale-105"
                : "bg-black/75 border-white/25 text-white/90 hover:bg-black/90"
            }`}
          >
            <Unlock className="w-4 h-4" />
            <span>{unlocking ? "Unlocking…" : "Hold to unlock"}</span>
          </button>
        </div>
      )}

      {/* --- INTEGRATED DATABASE PAUSED OVERLAY --- */}
      <PausedOverlay
        isVisible={!isPlaying && !isBuffering && !locked}
        title={title}
        genres={genres}
        quality={quality}
        logoUrl={logoUrl}
        imdbRating={imdbRating}
        year={year}
        poster={poster}
        backdrop={backdrop}
        description={description}
        currentTime={currentTime}
        duration={duration}
        onShowChange={setPausedDetails}
      />

      {showBuffering && (
        <div className={`absolute inset-0 flex items-center justify-center z-40 pointer-events-none ${(videoRef.current?.readyState || 0) >= 2 ? "" : "bg-black/40 backdrop-blur-sm"}`}>
          <Loader2 className="w-12 h-12 sm:w-14 sm:h-14 text-blue-500 animate-spin" />
        </div>
      )}

      {reconnecting && (
        <div className="absolute top-16 sm:top-24 inset-x-0 z-[70] flex justify-center pointer-events-none px-4">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/75 backdrop-blur-md border border-white/15 text-white text-[11px] sm:text-xs font-bold">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-400" /> Reconnecting…
          </div>
        </div>
      )}

      {autoMutedNotice && isMuted && (
        <div className="absolute top-16 sm:top-24 touch-land:top-14 inset-x-0 z-[75] flex justify-center pointer-events-none px-4">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              const v = videoRef.current;
              if (v) {
                v.muted = false;
                if (v.volume === 0) { v.volume = 1; setVolume(1); savePlayerPrefs({ volume: 1 }); }
              }
              setIsMuted(false);
              setAutoMutedNotice(false);
              savePlayerPrefs({ isMuted: false });
            }}
            className="pointer-events-auto min-h-11 inline-flex items-center gap-2 px-4 py-2 rounded-full bg-black/80 hover:bg-black/95 backdrop-blur-md border border-white/25 text-white text-xs sm:text-sm font-bold shadow-2xl transition-all active:scale-95"
          >
            <VolumeX className="w-4 h-4 text-blue-400" />
            Tap to unmute
          </button>
        </div>
      )}

      {/* Double-tap ±10s ripple */}
      {seekFlash && (
        <div className={`absolute inset-y-0 ${seekFlash.side === "back" ? "left-0" : "right-0"} w-2/5 z-40 flex items-center justify-center pointer-events-none
          bg-white/10 ${seekFlash.side === "back" ? "rounded-r-[50%]" : "rounded-l-[50%]"} animate-in fade-in duration-150`}>
          <div className="flex flex-col items-center gap-1 text-white drop-shadow-lg">
            {seekFlash.side === "back" ? <RotateCcw className="w-8 h-8" /> : <RotateCw className="w-8 h-8" />}
            <span className="text-xs font-black tracking-wide">{seekFlash.secs}s</span>
          </div>
        </div>
      )}

      {/* Hold-to-speed indicator */}
      {speedBoost && (
        <div className="absolute top-16 sm:top-24 inset-x-0 z-40 flex justify-center pointer-events-none">
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/70 backdrop-blur-md border border-white/15 text-white text-xs font-black">
            <Zap className="w-3.5 h-3.5 text-blue-400" fill="currentColor" /> 2x SPEED
          </div>
        </div>
      )}

      {/* --- EPISODES PANEL — full screen, Hotstar-style: the seasons down the
           left (a row of chips on a phone), the season's episodes beside them,
           each with its still, title, "S1 E2 • date • length" and synopsis.
           The one playing is marked and shows how far in it is. --- */}
      {showSettings === 'episodes' && (
        <div role="dialog" aria-modal="true" aria-label="Episodes"
          className="absolute inset-0 z-[150] bg-black/95 backdrop-blur-xl flex flex-col animate-in fade-in duration-200"
          onClick={(e) => e.stopPropagation()}>
          <div
            className="flex items-center justify-between px-4 sm:px-8 md:px-11 pt-4 sm:pt-8 pb-3 sm:pb-5 shrink-0"
            style={{
              paddingTop: 'max(1rem, env(safe-area-inset-top))',
              paddingLeft: 'max(1rem, env(safe-area-inset-left))',
              paddingRight: 'max(1rem, env(safe-area-inset-right))',
            }}
          >
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl md:text-[28px] font-semibold text-white leading-tight">Episodes</h2>
              <span className="block text-white/50 text-xs sm:text-sm truncate mt-0.5 sm:hidden">{title}</span>
            </div>
            <button onClick={() => setShowSettings(null)} aria-label="Close episodes"
              className="min-h-11 min-w-11 flex items-center justify-center p-2 -mr-2 text-white/90 hover:text-white transition-colors active:scale-90"><CloseIcon className="w-7 h-7 sm:w-9 sm:h-9" strokeWidth={1.5}/></button>
          </div>
          <div className="mx-4 sm:mx-8 md:mx-11 h-px bg-white/15 shrink-0" />

          {/* A phone: the seasons as a row of chips. */}
          {seasonNumbers.length > 1 && (
            <div className="sm:hidden flex gap-2 overflow-x-auto px-4 py-3 shrink-0 scrollbar-hide">
              {seasonNumbers.map((sn) => (
                <button key={sn} onClick={() => setSelectedSeason(sn)}
                  className={`px-4 py-1.5 rounded-full text-sm font-semibold whitespace-nowrap transition-colors ${activeSeason === sn ? 'bg-white text-black' : 'bg-white/10 text-white/80'}`}>
                  Season {sn}
                </button>
              ))}
            </div>
          )}

          <div className="flex-1 min-h-0 flex">
            {/* Wider: the seasons down the left, with their episode counts. */}
            <div className="hidden sm:flex flex-col w-56 md:w-80 lg:w-[420px] shrink-0 pt-6 pl-8 md:pl-20 lg:pl-32 gap-1 overflow-y-auto">
              {seasonNumbers.map((sn) => {
                const n = episodes.filter((ep, i) => epSeason(ep, i) === sn).length;
                return (
                  <button key={sn} onClick={() => setSelectedSeason(sn)}
                    className={`flex items-center justify-between gap-6 py-2.5 pr-6 text-left text-base md:text-xl transition-colors ${activeSeason === sn ? 'text-white font-semibold' : 'text-white/45 hover:text-white/75'}`}>
                    <span>Season {sn}</span>
                    <span className={`text-sm md:text-lg font-normal ${activeSeason === sn ? 'text-white/85' : ''}`}>{n} Ep{n === 1 ? '' : 's'}</span>
                  </button>
                );
              })}
            </div>

            <div ref={epListRef} className="flex-1 min-w-0 overflow-y-auto custom-scrollbar px-3 sm:px-0 sm:pr-8 md:pr-14 py-3 sm:py-6 touch-land:py-2 space-y-1 sm:space-y-2 touch-land:space-y-1">
              {episodes
                .map((ep, i) => ({ ep, i }))
                .filter(({ ep, i }) => epSeason(ep, i) === activeSeason)
                .map(({ ep, i }) => {
                  const playing = currentIndex === i;
                  const rawSaved = episodeProgress?.[i] ?? episodeProgress?.[String(i)];
                  const savedFrac = Number.isFinite(Number(rawSaved)) ? Math.max(0, Math.min(1, Number(rawSaved))) : null;
                  const pct = playing && duration > 0
                    ? Math.min(100, (currentTime / duration) * 100)
                    : (savedFrac != null ? savedFrac * 100 : 0);
                  const isWatched = pct >= 90;
                  return (
                    <button key={i} ref={playing ? currentEpRowRef : null}
                      onClick={() => {
                        setShowSettings(null);
                        if (isPartyGuest) return;
                        if (!playing) {
                          onEpisodeClick(ep, i);
                          if (isPartyHost && !applyingPartyRef.current) {
                            party.sendAction("episode", {
                              title: {
                                id: String(tmdbId || imdbId || partyTitleInfo?.id || partyTitleInfo?.slug || title || "title"),
                                slug: partyTitleInfo?.slug,
                                title,
                                type: "tv",
                                season: epSeason(ep, i),
                                episode: epNumber(ep, i),
                              },
                              position: 0,
                            });
                          }
                        }
                      }}
                      className={`w-full group flex gap-3 sm:gap-6 md:gap-10 touch-land:gap-3 p-2 sm:p-3 md:p-3.5 touch-land:p-1.5 rounded-lg sm:rounded-xl text-left transition-colors ${playing ? 'bg-white/[0.08]' : isPartyGuest ? 'opacity-60 cursor-not-allowed' : 'hover:bg-white/[0.05]'}`}>
                      <div className="relative w-36 sm:w-56 md:w-72 lg:w-[300px] touch-land:w-36 shrink-0 aspect-video rounded-md sm:rounded-lg overflow-hidden bg-white/5">
                        {epStill(ep)
                          ? <img src={epStill(ep)} className="w-full h-full object-cover" alt="" loading="lazy" onError={(e) => (e.currentTarget.style.display = 'none')} />
                          : <div className="w-full h-full flex items-center justify-center text-white/25 text-lg font-semibold">E{epNumber(ep, i)}</div>}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
                        <Play className="absolute left-2 bottom-2 sm:left-3 sm:bottom-3 touch-land:left-2 touch-land:bottom-2 w-4 h-4 sm:w-6 sm:h-6 touch-land:w-4 touch-land:h-4 text-white drop-shadow" fill="white" />
                        {isWatched && (
                          <span aria-label="Watched" title="Watched"
                            className="absolute top-1.5 right-1.5 sm:top-2 sm:right-2 touch-land:top-1.5 touch-land:right-1.5 w-5 h-5 sm:w-6 sm:h-6 rounded-full bg-emerald-500/90 text-white flex items-center justify-center shadow">
                            <Check size={12} strokeWidth={3} />
                          </span>
                        )}
                        {(playing || pct > 0) && (
                          <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/25">
                            <div className="h-full bg-blue-500" style={{ width: `${pct}%` }} />
                          </div>
                        )}
                      </div>
                      <div className="flex-1 min-w-0 py-0.5 sm:py-1.5 touch-land:py-0.5">
                        <h4 className="text-sm sm:text-lg md:text-2xl touch-land:text-sm font-semibold text-white line-clamp-2 sm:line-clamp-1">{ep.title || `Episode ${epNumber(ep, i)}`}</h4>
                        <p className="text-[11px] sm:text-sm md:text-lg touch-land:text-xs font-medium text-white/85 mt-0.5 sm:mt-1.5 touch-land:mt-0.5">
                          {epLine(ep, i)}{playing && <span className="ml-2 text-blue-400 font-semibold">· Playing</span>}
                        </p>
                        {ep.description && (
                          <p className="hidden sm:block touch-land:hidden text-sm md:text-lg text-white/55 leading-snug mt-1.5 md:mt-3 line-clamp-2 md:line-clamp-3">{ep.description}</p>
                        )}
                      </div>
                    </button>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {/* --- SETTINGS — compact panel docked bottom-right (no full-screen overlay) --- */}
      {showSettings && showSettings !== 'episodes' && showSettings !== 'substyle' && (
        <>
          <div className="absolute inset-0 z-[95]" onClick={() => setShowSettings(null)} />
          <div role="dialog" aria-modal="true"
            aria-label={{ quality: "Quality", audiosubs: "Audio & Subtitles", subs: "Subtitles", audio: "Audio", speed: "Playback Speed", picture: "Picture", party: "Watch together" }[showSettings] || "Settings"}
            className={`absolute z-[100] max-w-[88vw] bg-neutral-900/95 backdrop-blur-xl border border-white/10 rounded-2xl overflow-hidden shadow-2xl text-white animate-in fade-in duration-200 ${
              topAnchoredMenu
                ? `top-[68px] sm:top-[84px] right-3 sm:right-8 slide-in-from-top-2 ${showSettings === 'audiosubs' ? 'w-[330px]' : showSettings === 'party' ? 'w-[300px]' : 'w-60'}`
                : 'bottom-24 right-6 w-64 slide-in-from-bottom-2'}`} onClick={(e) => e.stopPropagation()}>
            {!topAnchoredMenu && (
              <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
                <h3 className="text-sm font-semibold text-white">{{ subs: "Subtitles", audio: "Audio", speed: "Playback Speed", picture: "Picture" }[showSettings] || showSettings}</h3>
                <button onClick={() => setShowSettings(null)} className="p-1 text-white/60 hover:text-white transition-colors"><CloseIcon size={18}/></button>
              </div>
            )}
            <div className="max-h-[62vh] overflow-y-auto custom-scrollbar py-1">
              {showSettings === 'audiosubs' && (
                <>
                  <div className="grid grid-cols-2">
                    <div className="border-r border-white/10">
                      <p className="px-4 pt-3 pb-1.5 text-[10px] font-black uppercase tracking-[0.15em] text-white/40">Audio</p>
                      {streamLangs
                        ? langOptions.map((v) => (
                            <button key={v.lang} onClick={() => { switchVersion(v); setShowSettings(null); }} className={`w-full flex items-center gap-2 px-4 py-2 transition-colors ${v.lang === playingVersion.lang ? 'text-blue-400' : 'text-white/85 hover:text-white hover:bg-white/5'}`}>
                              {v.lang === playingVersion.lang ? <Check size={15} className="text-blue-400 shrink-0"/> : <span className="w-[15px] shrink-0" />}<span className="text-sm font-medium truncate">{versionLangName(v)}</span>
                            </button>
                          ))
                        : (audioTracks.length ? audioTracks.map((t, i) => (
                            <button key={i} onClick={() => { changeAudio(i); setShowSettings(null); }} className={`w-full flex items-center gap-2 px-4 py-2 transition-colors ${currentAudioTrackId === i ? 'text-blue-400' : 'text-white/85 hover:text-white hover:bg-white/5'}`}>
                              {currentAudioTrackId === i ? <Check size={15} className="text-blue-400 shrink-0"/> : <span className="w-[15px] shrink-0" />}<span className="text-sm font-medium truncate">{formatAudioLabel(t, audioTracks)}</span>
                            </button>
                          )) : <p className="px-4 py-2 text-xs text-white/40">One track</p>)}
                      {!streamLangs && extraLangs.map((v) => (
                        <button key={`x-${v.lang}`} onClick={() => { switchVersion(v); setShowSettings(null); }} className="w-full flex items-center gap-2 px-4 py-2 transition-colors text-white/85 hover:text-white hover:bg-white/5">
                          <span className="w-[15px] shrink-0" /><span className="text-sm font-medium truncate">{extraLangName(v)}</span>
                        </button>
                      ))}
                    </div>
                    <div>
                      <p className="px-4 pt-3 pb-1.5 text-[10px] font-black uppercase tracking-[0.15em] text-white/40">Subtitles</p>
                      <button onClick={() => changeSubtitles(-1)} className={`w-full flex items-center gap-2 px-4 py-2 transition-colors ${currentSubtitleId === -1 ? 'text-blue-400' : 'text-white/85 hover:text-white hover:bg-white/5'}`}>
                        {currentSubtitleId === -1 ? <Check size={15} className="text-blue-400 shrink-0"/> : <span className="w-[15px] shrink-0" />}<span className="text-sm font-medium">Off</span>
                      </button>
                      {subtitleTracks.map((t, i) => (
                        <button key={i} onClick={() => changeSubtitles(i)} className={`w-full flex items-center gap-2 px-4 py-2 transition-colors ${currentSubtitleId === i ? 'text-blue-400' : 'text-white/85 hover:text-white hover:bg-white/5'}`}>
                          {currentSubtitleId === i ? <Check size={15} className="text-blue-400 shrink-0"/> : <span className="w-[15px] shrink-0" />}<span className="text-sm font-medium truncate">{getLanguageName(t)}</span>
                        </button>
                      ))}
                      {extraProviderSubs.map((sub, i) => {
                        const active = currentSubtitleId === 999 && providerSubUrl === sub.url;
                        return (
                          <button key={`ps-${sub.lang || i}-${i}`} onClick={() => pickProviderSubtitle(sub)} className={`w-full flex items-center gap-2 px-4 py-2 transition-colors ${active ? 'text-blue-400' : 'text-white/85 hover:text-white hover:bg-white/5'}`}>
                            {active ? <Check size={15} className="text-blue-400 shrink-0"/> : <span className="w-[15px] shrink-0" />}<span className="text-sm font-medium truncate">{getLanguageName(sub)}</span>
                          </button>
                        );
                      })}
                      {externalSubUrl && !providerSubUrl && (
                        <button onClick={() => changeSubtitles(999)} className={`w-full flex items-center gap-2 px-4 py-2 transition-colors ${currentSubtitleId === 999 ? 'text-blue-400' : 'text-white/85 hover:text-white hover:bg-white/5'}`}>
                          {currentSubtitleId === 999 ? <Check size={15} className="text-blue-400 shrink-0"/> : <span className="w-[15px] shrink-0" />}<span className="text-sm font-medium truncate">{externalSubLabel}</span>
                        </button>
                      )}
                    </div>
                  </div>
                  <label className="flex items-center gap-2 mx-3 my-2 px-3 py-2 rounded-lg border border-dashed border-white/15 hover:border-blue-500/50 cursor-pointer text-white/70 hover:text-white transition-all">
                    <UploadCloud size={16}/><span className="text-xs font-medium">Upload subtitle (.srt / .vtt)</span>
                    <input type="file" accept=".vtt,.srt,text/vtt,application/x-subrip" className="hidden" onChange={handleSubtitleUpload} />
                  </label>
                  <button type="button" onClick={() => setShowSettings('substyle')}
                    className="flex w-[calc(100%-1.5rem)] items-center gap-2 mx-3 mb-2 px-3 py-2 rounded-lg border border-white/15 hover:border-blue-500/50 text-white/70 hover:text-white transition-all">
                    <Captions size={16} /><span className="text-xs font-medium">Subtitle style &amp; sync</span>
                  </button>
                  <OnlineSubtitles tmdbId={tmdbId} imdbId={imdbId} isSeries={isSeries} season={currentSeason} episode={currentEpNum}
                    activeId={currentSubtitleId === 999 ? onlineSubId : ""} onPick={pickOnlineSubtitle} />
                </>
              )}
              {showSettings === 'subs' && (
                <>
                  <button onClick={() => changeSubtitles(-1)} className={`w-full flex items-center justify-between px-4 py-2.5 transition-colors ${currentSubtitleId === -1 ? 'text-blue-400 bg-blue-500/10' : 'text-white/85 hover:text-white hover:bg-white/5'}`}>
                    <span className="text-sm font-medium">Off</span>{currentSubtitleId === -1 && <Check size={16} className="text-blue-400"/>}
                  </button>
                  {subtitleTracks.map((t, i) => (
                    <button key={i} onClick={() => changeSubtitles(i)} className={`w-full flex items-center justify-between px-4 py-2.5 transition-colors ${currentSubtitleId === i ? 'text-blue-400 bg-blue-500/10' : 'text-white/85 hover:text-white hover:bg-white/5'}`}>
                      <span className="text-sm font-medium">{getLanguageName(t)}</span>{currentSubtitleId === i && <Check size={16} className="text-blue-400"/>}
                    </button>
                  ))}
                  {extraProviderSubs.map((sub, i) => {
                    const active = currentSubtitleId === 999 && providerSubUrl === sub.url;
                    return (
                      <button key={`ps-${sub.lang || i}-${i}`} onClick={() => pickProviderSubtitle(sub)} className={`w-full flex items-center justify-between px-4 py-2.5 transition-colors ${active ? 'text-blue-400 bg-blue-500/10' : 'text-white/85 hover:text-white hover:bg-white/5'}`}>
                        <span className="text-sm font-medium">{getLanguageName(sub)}</span>{active && <Check size={16} className="text-blue-400"/>}
                      </button>
                    );
                  })}
                  {externalSubUrl && !providerSubUrl && (
                    <button onClick={() => changeSubtitles(999)} className={`w-full flex items-center justify-between px-4 py-2.5 transition-colors ${currentSubtitleId === 999 ? 'text-blue-400 bg-blue-500/10' : 'text-white/85 hover:text-white hover:bg-white/5'}`}>
                      <span className="text-sm font-medium truncate">{externalSubLabel === "Uploaded" ? "Uploaded subtitle" : externalSubLabel}</span>{currentSubtitleId === 999 && <Check size={16} className="text-blue-400"/>}
                    </button>
                  )}
                  {subtitleTracks.length === 0 && extraProviderSubs.length === 0 && !externalSubUrl && (
                    <p className="px-4 py-2 text-xs text-white/40">No subtitles in this video — search online or upload one below.</p>
                  )}
                  <label className="flex items-center gap-2 mx-3 my-2 px-3 py-2 rounded-lg border border-dashed border-white/15 hover:border-blue-500/50 cursor-pointer text-white/70 hover:text-white transition-all">
                    <UploadCloud size={16}/><span className="text-xs font-medium">Upload subtitle (.srt / .vtt)</span>
                    <input type="file" accept=".vtt,.srt,text/vtt,application/x-subrip" className="hidden" onChange={handleSubtitleUpload} />
                  </label>
                  <button type="button" onClick={() => setShowSettings('substyle')}
                    className="flex w-[calc(100%-1.5rem)] items-center gap-2 mx-3 mb-2 px-3 py-2 rounded-lg border border-white/15 hover:border-blue-500/50 text-white/70 hover:text-white transition-all">
                    <Captions size={16} /><span className="text-xs font-medium">Subtitle style &amp; sync</span>
                  </button>
                  <OnlineSubtitles tmdbId={tmdbId} imdbId={imdbId} isSeries={isSeries} season={currentSeason} episode={currentEpNum}
                    activeId={currentSubtitleId === 999 ? onlineSubId : ""} onPick={pickOnlineSubtitle} />
                </>
              )}
              {showSettings === 'quality' && streamQualities.length > 1 && levels.length <= 1 && streamQualities.map((v) => (
                <button key={v.url} onClick={() => {
                  const saved = saveQualityPref(v.height || "auto");
                  setQualityPref(saved);
                  userPinnedQualityRef.current = typeof saved === "number";
                  switchVersion(v, false);
                  setShowSettings(null);
                }} className={`w-full flex items-center justify-between px-4 py-2.5 transition-colors ${v.url === src ? 'text-blue-400 bg-blue-500/10' : 'text-white/85 hover:text-white hover:bg-white/5'}`}>
                  <span className="text-sm font-medium">{v.height ? `${v.height}p` : "Auto"}</span>{v.url === src && <Check size={16} className="text-blue-400"/>}
                </button>
              ))}
              {showSettings === 'quality' && !(streamQualities.length > 1 && levels.length <= 1) && levels.length > 0 && (
                <button onClick={() => {
                  const h = hlsRef.current;
                  const saved = saveQualityPref("auto");
                  setQualityPref(saved);
                  userPinnedQualityRef.current = false;
                  if (h) {
                    h.autoLevelCapping = -1;
                    h.nextLevel = -1;
                    h.loadLevel = -1;
                  }
                  setCurrentLevel(-1);
                  setShowSettings(null);
                }}
                  className={`w-full flex items-center justify-between px-4 py-2.5 transition-colors ${currentLevel === -1 ? 'text-blue-400 bg-blue-500/10' : 'text-white/85 hover:text-white hover:bg-white/5'}`}>
                  <span className="text-sm font-medium">Auto{playingHeight ? ` · ${playingHeight}p` : ""}</span>
                  {currentLevel === -1 && <Check size={16} className="text-blue-400"/>}
                </button>
              )}
              {showSettings === 'quality' && !(streamQualities.length > 1 && levels.length <= 1) && (levels.length ? levels
                .map((l, i) => ({ l, i }))
                .sort((a, b) => (b.l.height - a.l.height) || (b.l.bitrate - a.l.bitrate))
                .filter((item, idx, arr) => !item.l?.height || arr.findIndex((x) => x.l?.height === item.l.height) === idx)
                .map(({ l, i }) => (
                  <button key={i} onClick={() => {
                    const h = hlsRef.current;
                    const saved = saveQualityPref(l.height || "auto");
                    setQualityPref(saved);
                    userPinnedQualityRef.current = typeof saved === "number";
                    if (h) {
                      // Use nextLevel + loadLevel so quality changes cleanly at the next chunk without clearing the current buffer.
                      h.autoLevelCapping = -1;
                      h.nextLevel = i;
                      h.loadLevel = i;
                    }
                    setCurrentLevel(i);
                    setShowSettings(null);
                  }} className={`w-full flex items-center justify-between px-4 py-2.5 transition-colors ${currentLevel === i ? 'text-blue-400 bg-blue-500/10' : 'text-white/85 hover:text-white hover:bg-white/5'}`}>
                    <span className="text-sm font-medium">{l.height}p</span>{currentLevel === i && <Check size={16} className="text-blue-400"/>}
                  </button>
                )) : <p className="px-4 py-3 text-sm text-white/40">Not available</p>)}
              {showSettings === 'audio' && !streamLangs && (audioTracks.length ? audioTracks.map((t, i) => (
                <button key={i} onClick={() => { changeAudio(i); setShowSettings(null); }} className={`w-full flex items-center justify-between px-4 py-2.5 transition-colors ${currentAudioTrackId === i ? 'text-blue-400 bg-blue-500/10' : 'text-white/85 hover:text-white hover:bg-white/5'}`}>
                  <span className="text-sm font-medium">{formatAudioLabel(t, audioTracks)}</span>{currentAudioTrackId === i && <Check size={16} className="text-blue-400"/>}
                </button>
              )) : <p className="px-4 py-3 text-sm text-white/40">Not available</p>)}
              {showSettings === 'audio' && !streamLangs && extraLangs.map((v) => (
                <button key={`x-${v.lang}`} onClick={() => { switchVersion(v); setShowSettings(null); }} className="w-full flex items-center justify-between px-4 py-2.5 transition-colors text-white/85 hover:text-white hover:bg-white/5">
                  <span className="text-sm font-medium">{extraLangName(v)}</span>
                </button>
              ))}
              {/* One language per stream: the languages are the other streams. */}
              {showSettings === 'audio' && streamLangs && langOptions.map((v) => (
                <button key={v.lang} onClick={() => { switchVersion(v); setShowSettings(null); }} className={`w-full flex items-center justify-between px-4 py-2.5 transition-colors ${v.lang === playingVersion.lang ? 'text-blue-400 bg-blue-500/10' : 'text-white/85 hover:text-white hover:bg-white/5'}`}>
                  <span className="text-sm font-medium">{versionLangName(v)}</span>{v.lang === playingVersion.lang && <Check size={16} className="text-blue-400"/>}
                </button>
              ))}
              {showSettings === 'party' && (
                <div className="px-4 py-3 space-y-3">
                  <div className="flex items-center justify-between border-b border-white/10 pb-2">
                    <div className="flex items-center gap-2">
                      <Users size={16} className="text-blue-400" />
                      <h3 className="text-sm font-semibold text-white">Watch together</h3>
                    </div>
                    <button onClick={() => setShowSettings(null)} aria-label="Close Watch together" className="p-1 text-white/60 hover:text-white transition-colors">
                      <CloseIcon size={16} />
                    </button>
                  </div>
                  {(partyPanelError || party?.roomError) && (
                    <div className="text-xs text-red-300 bg-red-500/15 border border-red-400/25 rounded-lg px-2.5 py-2 space-y-2">
                      <p>{partyPanelError || party.roomError?.message}</p>
                      {party?.roomError?.code === "auth_expired" && (
                        <button
                          type="button"
                          onClick={redirectToPartyLogin}
                          className="w-full min-h-8 rounded bg-white text-black text-xs font-bold"
                        >
                          Sign in again
                        </button>
                      )}
                      {party?.roomError?.code === "joined_elsewhere" && party?.code && (
                        <button
                          type="button"
                          onClick={() => party.connect(party.code, { ready: !isBuffering })}
                          className="w-full min-h-8 rounded bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold"
                        >
                          Reconnect on this screen
                        </button>
                      )}
                    </div>
                  )}
                  {!partyActive ? (
                    <div className="space-y-3">
                      {partyAuthUser && (
                        <div className="flex items-center gap-2.5 rounded-lg bg-white/5 border border-white/10 px-2.5 py-2">
                          <Avatar id={partyAuthUser.avatar || "smile-blue"} size={28} className="shrink-0" />
                          <div className="min-w-0">
                            <p className="text-[10px] text-white/45">Signed in as</p>
                            <p className="text-xs font-bold text-white truncate">{partyAuthUser.name}</p>
                          </div>
                        </div>
                      )}
                      <button
                        type="button"
                        disabled={partyBusy}
                        onClick={handleStartParty}
                        className="w-full min-h-11 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-sm font-bold transition-colors"
                      >
                        {partyBusy ? "Starting…" : "Start a party (up to 5)"}
                      </button>
                      <div className="pt-2 border-t border-white/10">
                        <p className="text-[11px] text-white/55 mb-1.5">Or join with a code</p>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={partyCodeInput}
                            onChange={(e) => setPartyCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 7))}
                            placeholder="ROOM CODE"
                            className="flex-1 min-w-0 px-2.5 py-2 rounded-lg bg-white/10 border border-white/15 text-xs font-mono tracking-wider text-white uppercase focus:outline-none focus:border-blue-400"
                          />
                          <button
                            type="button"
                            onClick={handleJoinPartyByCode}
                            className="min-h-11 px-3 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-semibold text-white shrink-0"
                          >
                            Join
                          </button>
                        </div>
                      </div>
                      <PartyHistory
                        variant="panel"
                        onRestarted={(data, entry) => {
                          const pt = entry?.title || {};
                          const sameSlug = pt.slug && partyTitleInfo?.slug && pt.slug === partyTitleInfo.slug;
                          const sameId = pt.id && tmdbId && String(pt.id) === String(tmdbId);
                          const sameEp = (pt.season || null) === (isSeries ? currentSeason : null)
                            && (pt.episode || null) === (isSeries ? currentEpNum : null);
                          if ((sameSlug || sameId) && sameEp) {
                            party.connect(data.code, { ready: !isBuffering });
                            return true;
                          }
                          return false;
                        }}
                      />
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between bg-white/5 rounded-lg px-3 py-2 border border-white/10">
                        <div>
                          <p className="text-[10px] uppercase tracking-wider text-white/45 font-semibold">Room Code</p>
                          <p className="text-sm font-mono font-bold tracking-widest text-white">{party.code}</p>
                        </div>
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-white/10 text-white/75 font-semibold">
                          {party.members.length}/5 · {party.transport === "poll" ? "Poll" : "Live"}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={handleCopyInvite}
                        className="w-full min-h-11 flex items-center justify-center gap-2 rounded-lg bg-white text-black hover:bg-white/90 text-xs font-bold transition-colors"
                      >
                        <Copy size={14} />
                        <span>{partyCopied ? "Copied invite link!" : "Copy invite link"}</span>
                      </button>

                      <div className="space-y-1.5">
                        <p className="text-[10px] font-black uppercase tracking-wider text-white/45">
                          Viewers ({party.members.length}/5)
                        </p>
                        {party.members.map((m) => (
                          <div key={m.id} className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-white/5">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-6 h-6 rounded-full bg-blue-500/30 border border-blue-400/40 flex items-center justify-center text-[11px] font-bold text-white shrink-0">
                                {(m.name || "?").slice(0, 1).toUpperCase()}
                              </span>
                              <span className="text-xs font-medium text-white truncate">
                                {m.name}{m.id === party.memberId ? " (you)" : ""}
                              </span>
                              {m.isHost && <Crown size={12} className="text-amber-400 shrink-0" aria-label="Host" />}
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {isPartyHost && m.id !== party.memberId && m.connected && (
                                <button
                                  type="button"
                                  onClick={() => setConfirmTransferTo({ id: m.id, name: m.name })}
                                  className="px-2 py-0.5 rounded bg-white/10 hover:bg-blue-600/80 text-[10px] font-semibold text-white transition-colors"
                                >
                                  Make host
                                </button>
                              )}
                              <span className={`text-[10px] font-semibold ${
                                !m.connected ? "text-white/40" : m.ready ? "text-emerald-400" : "text-amber-300"
                              }`}>
                                {!m.connected ? "Reconnecting" : m.ready ? "Ready" : "Buffering"}
                              </span>
                            </div>
                          </div>
                        ))}
                        {isPartyHost && confirmTransferTo && (
                          <div className="rounded-lg bg-amber-500/15 border border-amber-400/30 p-2.5 space-y-2">
                            <p className="text-[11px] text-amber-100 leading-snug">
                              Make <strong>{confirmTransferTo.name}</strong> the host? You will no longer control playback.
                            </p>
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  party.transferHost(confirmTransferTo.id);
                                  setConfirmTransferTo(null);
                                }}
                                className="flex-1 min-h-8 rounded bg-amber-500 text-black text-[11px] font-bold"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmTransferTo(null)}
                                className="min-h-8 px-2.5 rounded bg-white/10 text-[11px] font-semibold text-white"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      {isPartyGuest && (
                        <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-white/5 border border-white/10">
                          <div className="min-w-0">
                            <p className="text-[11px] font-semibold text-white/90">Language pace offset</p>
                            <p className="text-[10px] text-white/45">Nudge if your dub/cut differs</p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => setLocalLangOffsetSec((s) => Math.max(-30, s - 1))}
                              className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-[11px] font-bold text-white"
                            >
                              -1s
                            </button>
                            <button
                              type="button"
                              onClick={() => setLocalLangOffsetSec(0)}
                              title="Reset offset"
                              className="px-2 py-1 rounded bg-white/5 hover:bg-white/15 text-[11px] font-mono font-bold text-blue-300"
                            >
                              {localLangOffsetSec > 0 ? `+${localLangOffsetSec}s` : `${localLangOffsetSec}s`}
                            </button>
                            <button
                              type="button"
                              onClick={() => setLocalLangOffsetSec((s) => Math.min(30, s + 1))}
                              className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-[11px] font-bold text-white"
                            >
                              +1s
                            </button>
                          </div>
                        </div>
                      )}

                      <button
                        type="button"
                        role="switch"
                        aria-checked={showReactions}
                        onClick={() => {
                          const next = !showReactions;
                          setShowReactions(next);
                          savePlayerPrefs({ showReactions: next });
                        }}
                        className="w-full min-h-11 flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-left transition-colors"
                      >
                        <span className="text-xs font-medium text-white/90">Show reactions</span>
                        <span className={`w-8 h-4.5 rounded-full transition-colors p-0.5 shrink-0 flex items-center ${showReactions ? 'bg-blue-500 justify-end' : 'bg-white/20 justify-start'}`}>
                          <span className="w-3.5 h-3.5 rounded-full bg-white shadow" />
                        </span>
                      </button>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={reactionEffects === "full"}
                        aria-label={`Reaction effects: ${reactionEffects === "full" ? "Full" : "Simple"}`}
                        onClick={() => {
                          const next = reactionEffects === "full" ? "simple" : "full";
                          setReactionEffects(next);
                          savePlayerPrefs({ reactionEffects: next });
                        }}
                        className="w-full min-h-11 flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-left transition-colors"
                      >
                        <span className="text-xs font-medium text-white/90">Reaction effects</span>
                        <span className="flex items-center gap-1.5">
                          <span className="text-[11px] font-semibold text-white/65">
                            {reactionEffects === "full" ? "Full" : "Simple"}
                          </span>
                          <span className={`w-8 h-4.5 rounded-full transition-colors p-0.5 shrink-0 flex items-center ${reactionEffects === "full" ? 'bg-blue-500 justify-end' : 'bg-white/20 justify-start'}`}>
                            <span className="w-3.5 h-3.5 rounded-full bg-white shadow" />
                          </span>
                        </span>
                      </button>

                      {isPartyHost && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              readyCheckRunRef.current = true;
                              party.startReadyCheck();
                              setShowSettings(null);
                            }}
                            className="w-full min-h-11 rounded-lg bg-blue-600/80 hover:bg-blue-500 text-xs font-bold text-white transition-colors"
                          >
                            Ready check
                          </button>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={readyCheckBeforePlay}
                            onClick={() => {
                              const next = !readyCheckBeforePlay;
                              setReadyCheckBeforePlay(next);
                              savePlayerPrefs({ readyCheckBeforePlay: next });
                            }}
                            className="w-full min-h-11 flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-left transition-colors"
                          >
                            <span className="text-xs font-medium text-white/90">Ready check before start</span>
                            <span className={`w-8 h-4.5 rounded-full transition-colors p-0.5 shrink-0 flex items-center ${readyCheckBeforePlay ? 'bg-blue-500 justify-end' : 'bg-white/20 justify-start'}`}>
                              <span className="w-3.5 h-3.5 rounded-full bg-white shadow" />
                            </span>
                          </button>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={party.controlMode === "everyone"}
                            onClick={() => party.sendAction("setControl", {
                              controlMode: party.controlMode === "everyone" ? "host" : "everyone",
                            })}
                            className="w-full min-h-11 flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-left transition-colors"
                          >
                            <span className="text-xs font-medium text-white/90">Let everyone control</span>
                            <span className={`w-8 h-4.5 rounded-full transition-colors p-0.5 shrink-0 flex items-center ${party.controlMode === "everyone" ? 'bg-blue-500 justify-end' : 'bg-white/20 justify-start'}`}>
                              <span className="w-3.5 h-3.5 rounded-full bg-white shadow" />
                            </span>
                          </button>
                        </>
                      )}

                      {isPartyHost && leavePromptOpen && (
                        <div className="rounded-lg bg-white/5 border border-white/15 p-2.5 space-y-2">
                          <p className="text-[11px] font-semibold text-white/90">Transfer host before leaving?</p>
                          <div className="space-y-1 max-h-28 overflow-y-auto">
                            {party.members.filter((m) => m.connected && m.id !== party.memberId).map((m) => (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() => {
                                  party.transferHost(m.id);
                                  setLeavePromptOpen(false);
                                  party.disconnect();
                                  setShowSettings(null);
                                }}
                                className="w-full min-h-8 px-2.5 rounded bg-white/10 hover:bg-blue-600/70 text-left text-[11px] font-semibold text-white"
                              >
                                Make {m.name} host &amp; leave
                              </button>
                            ))}
                          </div>
                          <button
                            type="button"
                            onClick={() => { setLeavePromptOpen(false); party.disconnect(); setShowSettings(null); }}
                            className="w-full min-h-8 rounded bg-white/10 hover:bg-white/20 text-[11px] text-white/80"
                          >
                            Leave anyway
                          </button>
                        </div>
                      )}

                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            const othersConnected = party.members.some((m) => m.connected && m.id !== party.memberId);
                            if (isPartyHost && othersConnected && !leavePromptOpen) {
                              setLeavePromptOpen(true);
                              return;
                            }
                            party.disconnect();
                            setShowSettings(null);
                          }}
                          className="flex-1 min-h-11 inline-flex items-center justify-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white/90"
                        >
                          <LogOut size={13} />
                          <span>Leave</span>
                        </button>
                        {isPartyHost && (
                          <button
                            type="button"
                            onClick={() => { party.sendAction("endRoom"); party.disconnect(); setShowSettings(null); }}
                            className="flex-1 min-h-11 inline-flex items-center justify-center rounded-lg bg-red-600/80 hover:bg-red-500 text-xs font-bold text-white"
                          >
                            End party
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
              {showSettings === 'picture' && ASPECT_MODES.map((m) => (
                <button key={m.id} onClick={() => { applyAspectMode(m.id); setShowSettings(null); }}
                  className={`w-full min-h-11 flex items-center justify-between px-4 py-2.5 transition-colors ${aspectMode === m.id ? 'text-blue-400 bg-blue-500/10' : 'text-white/85 hover:text-white hover:bg-white/5'}`}>
                  <span className="flex flex-col text-left">
                    <span className="text-sm font-medium">{m.label}</span>
                    <span className="text-[11px] text-white/45">{m.desc}</span>
                  </span>
                  {aspectMode === m.id && <Check size={16} className="text-blue-400 shrink-0" />}
                </button>
              ))}
              {showSettings === 'speed' && (
                <>
                  {[0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => (
                    <button key={r} onClick={() => applySpeed(r)} className={`w-full flex items-center justify-between px-4 py-2.5 transition-colors ${playbackRate === r ? 'text-blue-400 bg-blue-500/10' : 'text-white/85 hover:text-white hover:bg-white/5'}`}>
                      <span className="text-sm font-medium">{r === 1 ? "Normal" : `${r}x`}</span>{playbackRate === r && <Check size={16} className="text-blue-400"/>}
                    </button>
                  ))}
                  <div className="my-1 border-t border-white/10" />
                  <div className="px-4 py-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-white/45">
                    <span>Sleep Timer</span>
                    {sleepTimer && (
                      <span className="text-blue-400 normal-case tracking-normal font-medium">
                        {sleepTimer === "episode" ? "End of ep" : `${Math.max(1, Math.ceil((sleepTimer.endsAt - sleepNow) / 60000))}m left`}
                      </span>
                    )}
                  </div>
                  {[
                    { id: null, label: "Turn off" },
                    { id: "episode", label: "End of episode" },
                    { id: 30, label: "30 min" },
                    { id: 60, label: "60 min" },
                  ].map((opt) => {
                    const active = opt.id === null
                      ? !sleepTimer
                      : opt.id === "episode"
                        ? sleepTimer === "episode"
                        : sleepTimer?.mins === opt.id;
                    const onPick = () => {
                      if (opt.id === null) setSleepTimer(null);
                      else if (opt.id === "episode") setSleepTimer("episode");
                      else {
                        const now = Date.now();
                        setSleepNow(now);
                        setSleepTimer({ mins: opt.id, endsAt: now + opt.id * 60 * 1000 });
                      }
                      setShowSettings(null);
                    };
                    return (
                      <button key={String(opt.id)} onClick={onPick}
                        className={`w-full flex items-center justify-between px-4 py-2.5 transition-colors ${active ? 'text-blue-400 bg-blue-500/10' : 'text-white/85 hover:text-white hover:bg-white/5'}`}>
                        <span className="text-sm font-medium">{opt.label}</span>{active && <Check size={16} className="text-blue-400"/>}
                      </button>
                    );
                  })}
                  <div className="my-1 border-t border-white/10" />
                  <div className="px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-white/45">
                    Playback
                  </div>
                  {[
                    { key: "autoSkipIntro", label: "Skip intro automatically", val: autoSkipIntro, set: setAutoSkipIntro },
                    { key: "autoSkipRecap", label: "Skip recap automatically", val: autoSkipRecap, set: setAutoSkipRecap },
                    { key: "autoSkipCredits", label: "Skip credits automatically", val: autoSkipCredits, set: setAutoSkipCredits },
                    { key: "autoPlayNext", label: "Play next episode automatically", val: autoPlayNext, set: setAutoPlayNext },
                  ].map((row) => (
                    <button
                      key={row.key}
                      type="button"
                      role="switch"
                      aria-checked={row.val}
                      onClick={() => {
                        const next = !row.val;
                        row.set(next);
                        savePlayerPrefs({ [row.key]: next });
                      }}
                      className="w-full min-h-11 flex items-center justify-between gap-2 px-4 py-2 text-left text-white/85 hover:text-white hover:bg-white/5 transition-colors"
                    >
                      <span className="text-xs font-medium">{row.label}</span>
                      <span className={`w-8 h-4.5 rounded-full transition-colors p-0.5 shrink-0 flex items-center ${row.val ? 'bg-blue-500 justify-end' : 'bg-white/20 justify-start'}`}>
                        <span className="w-3.5 h-3.5 rounded-full bg-white shadow" />
                      </span>
                    </button>
                  ))}
                </>
              )}
            </div>
          </div>
        </>
      )}

      {/* --- MORE LIKE THIS — full grid overlay (Hotstar-style), reused as Movie End Screen --- */}
      {showMoreLike && (
        <div role="dialog" aria-modal="true" aria-label={movieEnded ? "End of title" : "More Like This"}
          className="absolute inset-0 z-[160] bg-black/92 backdrop-blur-sm flex flex-col animate-in fade-in duration-200">
          <div className="relative flex items-center justify-center px-6 py-4 sm:py-6 touch-land:py-2.5 shrink-0">
            <h2 className="text-lg sm:text-2xl font-semibold text-white">
              {movieEnded ? (recommendations.length > 0 ? "More Like This" : (title || "Playback Finished")) : "More Like This"}
            </h2>
            <button onClick={() => { setShowMoreLike(false); setMovieEnded(false); }} aria-label="Close"
              className="absolute right-4 sm:right-8 top-1/2 -translate-y-1/2 min-h-11 min-w-11 flex items-center justify-center p-2 text-white/70 hover:text-white transition-colors"><CloseIcon size={26}/></button>
          </div>
          <div className="flex-1 overflow-y-auto custom-scrollbar px-5 sm:px-10 pb-10">
            {movieEnded && (
              <div className={`max-w-[1500px] mx-auto flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white/[0.06] border border-white/10 px-4 sm:px-6 py-3 sm:py-4 touch-land:py-2.5 ${recommendations.length > 0 ? 'mb-5 sm:mb-7 touch-land:mb-3' : 'mt-6 max-w-lg flex-col text-center py-8 gap-4'}`}>
                <div className="min-w-0">
                  <p className="text-xs uppercase tracking-wider text-white/50 font-semibold">Finished Watching</p>
                  {title && <p className="text-sm sm:text-base font-semibold text-white truncate">{title}</p>}
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <button
                    onClick={() => {
                      setMovieEnded(false);
                      setShowMoreLike(false);
                      jumpToTime(0, { autoResume: true });
                    }}
                    className="min-h-11 inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-white text-black text-sm font-bold hover:bg-white/90 active:scale-95 transition-all"
                  >
                    <RotateCcw size={17} /> Replay
                  </button>
                  {onBackClick && (
                    <button
                      onClick={() => { setMovieEnded(false); setShowMoreLike(false); onBackClick(); }}
                      className="min-h-11 inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-white/10 border border-white/15 text-white text-sm font-semibold hover:bg-white/20 active:scale-95 transition-all"
                    >
                      Back
                    </button>
                  )}
                </div>
              </div>
            )}
            {recommendations.length > 0 && (
              <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-5 max-w-[1500px] mx-auto">
                {recommendations.map((m, i) => (
                  <button key={m.id || m.slug || i} onClick={() => { setMovieEnded(false); setShowMoreLike(false); onSelectRecommendation?.(m); }}
                    title={m.title || m.slug}
                    className="group/rec relative rounded-xl overflow-hidden ring-1 ring-white/10 hover:ring-white/40 transition-all hover:-translate-y-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400">
                    <span className="block aspect-[2/3] bg-white/5">
                      <img src={m.poster || m.poster_url || m.cover_poster || "/default-poster.jpg"} alt=""
                        loading="lazy" className="w-full h-full object-cover transition-transform duration-500 group-hover/rec:scale-105"
                        onError={(e) => { e.currentTarget.src = "/default-poster.jpg"; }} />
                      <span className="absolute inset-0 bg-gradient-to-t from-black/90 via-transparent to-transparent opacity-0 group-hover/rec:opacity-100 transition-opacity" />
                      <span className="absolute inset-x-0 bottom-0 p-2.5 flex items-center gap-1.5 opacity-0 group-hover/rec:opacity-100 transition-opacity">
                        <span className="flex-1 flex items-center justify-center gap-1 bg-white text-black text-[11px] font-bold py-1.5 rounded-md">
                          <Play size={12} fill="currentColor" /> Watch Now
                        </span>
                        <span className="p-1.5 bg-white/15 border border-white/25 rounded-md text-white"><Plus size={13} /></span>
                      </span>
                    </span>
                    <span className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/80 to-transparent group-hover/rec:opacity-0 transition-opacity">
                      <span className="block text-[11px] sm:text-xs font-semibold text-white truncate">{m.title || m.slug}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* --- HUD: TOP --- */}
      <div
        className={`[--hud-px:0.75rem] sm:[--hud-px:1.25rem] md:[--hud-px:2rem] touch-land:[--hud-px:0.75rem] absolute top-0 inset-x-0 py-3 sm:py-5 md:py-8 touch-land:py-1.5 flex items-center justify-between gap-2 bg-gradient-to-b from-black/80 via-black/40 to-transparent transition-all duration-500 z-50 ${showControls && !langIntro && !pausedDetails && !locked ? 'translate-y-0 opacity-100' : '-translate-y-full opacity-0 pointer-events-none'}`}
        style={{ paddingLeft: 'max(var(--hud-px), env(safe-area-inset-left))', paddingRight: 'max(var(--hud-px), env(safe-area-inset-right))' }}
      >
        <div className="flex items-center gap-2 sm:gap-4 md:gap-5 flex-1 min-w-0">
          <button onClick={onBackClick} aria-label="Back" className="min-h-11 min-w-11 shrink-0 flex items-center justify-center p-2 sm:p-2.5 rounded-full hover:bg-white/10 transition-all active:scale-90"><ChevronLeft size={26} /></button>
          <p className="sm:hidden touch-land:block text-sm font-bold text-white truncate drop-shadow min-w-0">
            {isSeries
              ? `${title} · S${currentSeason} E${currentEpNum}${currentEp?.title ? ` · ${currentEp.title}` : ""}`
              : title}
          </p>
          <div className="hidden sm:flex touch-land:hidden flex-col text-left min-w-0">
            {logoUrl
              ? <img src={logoUrl} alt={title} className="h-8 md:h-11 max-w-[220px] md:max-w-md object-contain drop-shadow-2xl" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
              : <h1 className="text-lg md:text-2xl font-bold truncate max-w-xs md:max-w-xl drop-shadow-2xl">{title}</h1>}
            {isSeries && (
              <span className="mt-1 text-[10px] md:text-xs font-black uppercase tracking-[0.15em] text-blue-400 truncate max-w-[220px] md:max-w-md drop-shadow">
                S{currentSeason} · E{currentEpNum}{currentEp?.title ? ` · ${currentEp.title}` : ""}
              </span>
            )}
          </div>
        </div>

        {/* Top-right: Watch together + Quality + Audio & Subtitles + Next Episode */}
        <div className="flex items-center gap-1 sm:gap-5 touch-land:gap-2 shrink-0">
          <button
            onClick={(e) => openWatchTogether(e.currentTarget)}
            aria-label="Watch together"
            className={`min-h-11 min-w-11 flex items-center justify-center gap-2 px-1.5 rounded-full transition-colors active:scale-95 ${showSettings === 'party' || partyActive ? 'text-blue-400' : 'text-white hover:text-white/80'}`}
          >
            <Users className="w-5 h-5 sm:w-[22px] sm:h-[22px]" strokeWidth={1.75} />
            <span className="hidden lg:inline text-sm font-medium whitespace-nowrap">
              {partyActive ? `Party (${party.members.length}/5)` : "Watch together"}
            </span>
            {partyActive && (
              <span className="hidden sm:inline-flex items-center -space-x-1.5">
                {party.members.slice(0, 5).map((m) => (
                  <span
                    key={m.id}
                    title={`${m.name}${m.isHost ? " (Host)" : ""}`}
                    className={`w-5 h-5 rounded-full border text-[10px] font-bold flex items-center justify-center ${
                      m.ready ? "bg-blue-600/90 border-white/60 text-white" : "bg-amber-600/90 border-amber-300 text-white"
                    }`}
                  >
                    {(m.name || "?").slice(0, 1).toUpperCase()}
                  </span>
                ))}
              </span>
            )}
          </button>
          <button onClick={(e) => { openerBtnRef.current = e.currentTarget; setShowSettings('quality'); }} aria-label="Quality"
            className={`min-h-11 min-w-11 flex items-center justify-center gap-2 transition-colors active:scale-95 ${showSettings === 'quality' ? 'text-blue-400' : 'text-white hover:text-white/80'}`}>
            <MonitorPlay className="w-5 h-5 sm:w-[22px] sm:h-[22px]" strokeWidth={1.75} />
            {/* A phone shows the icons only: the labels ran off its edge. */}
            <span className="hidden sm:inline text-sm sm:text-base font-medium">Quality</span>
            <span className="hidden sm:inline text-[11px] sm:text-xs font-semibold text-white/50">{qualityLabel}</span>
          </button>
          <button onClick={(e) => { openerBtnRef.current = e.currentTarget; setShowSettings('audiosubs'); }} aria-label="Audio & Subtitles"
            className={`min-h-11 min-w-11 flex items-center justify-center gap-2 transition-colors active:scale-95 ${showSettings === 'audiosubs' ? 'text-blue-400' : 'text-white hover:text-white/80'}`}>
            <MessageSquare className="w-5 h-5 sm:w-[22px] sm:h-[22px]" strokeWidth={1.75} />
            <span className="hidden sm:inline text-sm sm:text-base font-medium whitespace-nowrap">Audio &amp; Subtitles</span>
          </button>
          {/* Next Episode, with the episode's card on hover, as Hotstar has it (host/solo only). */}
          {hasNextEpisode && !isPartyGuest && (
            <div className="relative hidden sm:block" onMouseEnter={() => holdNextCard(true)} onMouseLeave={() => holdNextCard(false)}>
              <button onClick={playNext} aria-label="Next episode"
                className="flex items-center gap-2 text-white hover:text-white/80 transition-colors active:scale-95">
                <SkipForward className="w-5 h-5 sm:w-[22px] sm:h-[22px]" strokeWidth={1.75} />
                <span className="text-sm sm:text-base font-medium whitespace-nowrap">Next Episode</span>
              </button>
              {showNextCard && nextEpData && (
                <button onClick={playNext}
                  className="absolute right-0 top-full mt-4 w-[min(480px,calc(100vw-2rem))] flex gap-4 p-4 rounded-xl bg-[#16181f]/95 backdrop-blur-xl border border-white/10 shadow-2xl text-left animate-in fade-in slide-in-from-top-2 duration-200">
                  <div className="relative w-44 md:w-52 shrink-0 aspect-video rounded-md overflow-hidden bg-white/5">
                    {epStill(nextEpData) && <img src={epStill(nextEpData)} alt="" className="w-full h-full object-cover" onError={(e) => (e.currentTarget.style.display = 'none')} />}
                    <Play className="absolute left-2 bottom-2 w-5 h-5 text-white drop-shadow" fill="white" />
                  </div>
                  <div className="min-w-0 py-0.5">
                    <h4 className="text-base md:text-lg font-semibold text-white line-clamp-1">{nextEpData.title || `Episode ${epNumber(nextEpData, currentIndex + 1)}`}</h4>
                    <p className="text-xs md:text-sm font-medium text-white/85 mt-1">{epLine(nextEpData, currentIndex + 1)}</p>
                    {nextEpData.description && <p className="text-xs md:text-sm text-white/55 leading-snug mt-1.5 line-clamp-3">{nextEpData.description}</p>}
                  </div>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Center Play Indicator */}
      <div className={`absolute inset-0 flex items-center justify-center pointer-events-none transition-all duration-500 z-30 ${!isPlaying && !isBuffering && !pausedDetails && !locked ? 'opacity-100 scale-100' : 'opacity-0 scale-125'}`}>
         <div className="p-8 rounded-full border border-white/10 bg-black/30 backdrop-blur-md shadow-2xl">
            {isPlaying ? <Pause size={40} fill="white" className="text-white" /> : <Play size={40} fill="white" className="text-white ml-1" />}
         </div>
      </div>

      {showSettings === 'substyle' && (
        <SubtitleStyle value={subStyle} onChange={setSubStyle} onClose={() => setShowSettings(null)}
          preview={backdrop || poster || (currentEp && epStill(currentEp)) || ""} />
      )}

      {/* Late joiner catch-up note pill (6s auto-dismiss, dismissible) */}
      {partyActive && party?.joinedAtInfo?.position > 30 && !locked && (
        <div
          role="status"
          aria-live="polite"
          className="absolute bottom-24 sm:bottom-28 inset-x-0 z-[74] flex justify-center pointer-events-none px-4"
        >
          <div className="pointer-events-auto inline-flex items-center gap-2.5 px-3.5 py-2 rounded-full bg-black/85 backdrop-blur-md border border-white/20 text-white text-xs sm:text-sm font-semibold shadow-2xl">
            <span>
              You joined at {formatTime(party.joinedAtInfo.position)}
              {party.joinedAtInfo.title?.season != null && party.joinedAtInfo.title?.episode != null
                ? ` · S${party.joinedAtInfo.title.season} E${party.joinedAtInfo.title.episode}`
                : ""}
            </span>
            <button
              type="button"
              onClick={party.dismissJoinedAt}
              aria-label="Dismiss catch-up note"
              className="p-0.5 text-white/60 hover:text-white"
            >
              <CloseIcon size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Watch Party live banners: Waiting for buffering, Syncing, Notices, Room Errors */}
      {partyActive && party.waitingFor.length > 0 && !locked && (
        <div className="absolute top-16 sm:top-24 inset-x-0 z-[72] flex justify-center pointer-events-none px-4">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-black/80 backdrop-blur-md border border-amber-400/30 text-white text-xs font-semibold shadow-2xl">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-300" />
            <span>Waiting for {party.waitingFor.map((w) => w.name).join(", ")}…</span>
          </div>
        </div>
      )}
      {partyActive && syncingParty && !locked && (
        <div className="absolute top-24 sm:top-32 inset-x-0 z-[72] flex justify-center pointer-events-none px-4">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/80 border border-blue-400/30 text-blue-300 text-xs font-bold shadow-xl">
            <Loader2 className="w-3 h-3 animate-spin" />
            <span>Syncing…</span>
          </div>
        </div>
      )}
      {(party?.notice || party?.roomError) && (
        <div className="absolute top-16 sm:top-24 left-4 sm:left-8 z-[76] pointer-events-none max-w-[80vw]">
          <div className={`px-3.5 py-2 rounded-xl backdrop-blur-md border text-xs font-semibold shadow-2xl ${
            party.roomError ? "bg-red-950/90 border-red-400/40 text-red-100 pointer-events-auto" : "bg-black/80 border-white/15 text-white"
          }`}>
            <span>{party.roomError ? party.roomError.message : party.notice}</span>
          </div>
        </div>
      )}

      {/* Skip Intro / Skip Recap — bottom-right, solo/host only (hidden for guests) */}
      {skipSpan && !showEndCard && !locked && !isPartyGuest && (
        <button onClick={(e) => { e.stopPropagation(); skipTo(skipSpan.end); }}
          className={`absolute right-4 sm:right-8 z-[65] px-4 sm:px-6 py-2 sm:py-2.5 rounded-md bg-white/95 hover:bg-white text-black text-sm sm:text-base font-bold shadow-2xl transition-all duration-300 active:scale-95 animate-in fade-in slide-in-from-right-4
            ${showControls ? "bottom-28 sm:bottom-36" : "bottom-8 sm:bottom-12"}`}>
          {skipSpan.label}
        </button>
      )}

      {/* A2: Auto-skip confirmation toast with Undo */}
      {skipToast && (
        <div className="absolute top-16 sm:top-24 inset-x-0 z-[75] flex justify-center pointer-events-none px-4">
          <div className="pointer-events-auto inline-flex items-center gap-3 px-4 py-2 rounded-full bg-black/85 backdrop-blur-md border border-white/20 text-white text-xs sm:text-sm font-semibold shadow-2xl">
            <span>{skipToast.label}</span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                clearTimeout(skipToastTimerRef.current);
                const backTo = skipToast.start;
                setSkipToast(null);
                jumpToTime(backTo, { autoResume: false });
              }}
              className="text-blue-400 hover:text-blue-300 font-bold underline underline-offset-2"
            >
              Undo
            </button>
          </div>
        </div>
      )}

      {/* The next episode, bottom-right as the credits roll: the same card as
          Next Episode's on hover, with the count to it playing by itself. */}
      {showEndCard && (
        <div className={`absolute right-3 sm:right-8 z-[65] w-[min(440px,calc(100%-1.5rem))] rounded-xl bg-[#16181f]/95 backdrop-blur-xl border border-white/10 shadow-2xl overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-300
          ${showControls ? "bottom-28 sm:bottom-36" : "bottom-6 sm:bottom-10"}`}
          onClick={(e) => e.stopPropagation()}>
          <button onClick={() => { setEndCardDismissed(true); playNext(); }} className="w-full flex gap-3 sm:gap-4 p-3 sm:p-4 text-left">
            <div className="relative w-32 sm:w-44 shrink-0 aspect-video rounded-md overflow-hidden bg-white/5">
              {epStill(nextEpData) && <img src={epStill(nextEpData)} alt="" className="w-full h-full object-cover" onError={(e) => (e.currentTarget.style.display = 'none')} />}
              <Play className="absolute left-2 bottom-2 w-5 h-5 text-white drop-shadow" fill="white" />
            </div>
            <div className="min-w-0 py-0.5 pr-6">
              <p className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-white/60">
                {autoPlayNext ? `Next episode in ${Math.max(0, endCount)}s` : "Next episode"}
              </p>
              <h4 className="text-sm sm:text-base font-semibold text-white line-clamp-1 mt-0.5">{nextEpData.title || `Episode ${epNumber(nextEpData, currentIndex + 1)}`}</h4>
              <p className="text-xs font-medium text-white/80 mt-0.5">{epLine(nextEpData, currentIndex + 1)}</p>
              {nextEpData.description && <p className="hidden sm:block text-xs text-white/55 leading-snug mt-1 line-clamp-2">{nextEpData.description}</p>}
            </div>
          </button>
          <button onClick={() => setEndCardDismissed(true)} aria-label="Keep watching the credits"
            className="absolute top-2 right-2 p-1.5 rounded-full text-white/60 hover:text-white hover:bg-white/10"><CloseIcon size={16} /></button>
          {autoPlayNext && (
            <div className="h-1 bg-white/10">
              <div className="h-full bg-white transition-[width] duration-1000 ease-linear" style={{ width: `${(1 - Math.max(0, endCount) / NEXT_COUNT) * 100}%` }} />
            </div>
          )}
        </div>
      )}

      {/* Audio-language chooser — slides up on load (Hotstar-style), default highlighted */}
      {showLangBar && streamLangs && (
        <div className="absolute inset-x-0 bottom-28 sm:bottom-32 z-[60] flex justify-center px-4">
          <div className="flex items-center gap-1 sm:gap-2 max-w-full overflow-x-auto no-scrollbar bg-black/70 backdrop-blur-xl border border-white/10 rounded-full px-2 py-2 shadow-2xl animate-in fade-in slide-in-from-bottom-4 duration-300">
            <span className="hidden sm:inline text-[10px] font-black uppercase tracking-[0.15em] text-white/40 px-2 shrink-0">Audio</span>
            {langOptions.map((v) => (
              <button key={v.lang} onClick={() => { switchVersion(v); scheduleEndLangIntro(1200); }}
                className={`px-3 sm:px-4 py-1.5 rounded-full text-xs sm:text-sm font-bold whitespace-nowrap transition-all shrink-0 ${v.lang === playingVersion.lang ? "bg-white text-black" : "text-white/80 hover:bg-white/10"}`}>
                {versionLangName(v)}
              </button>
            ))}
            <button onClick={endLangIntro}
              className="ml-1 p-1.5 rounded-full text-white/50 hover:text-white hover:bg-white/10 shrink-0"><CloseIcon size={16}/></button>
          </div>
        </div>
      )}
      {showLangBar && audioTracks.length > 1 && (
        <div className="absolute inset-x-0 bottom-28 sm:bottom-32 z-[60] flex justify-center px-4">
          <div className="flex items-center gap-1 sm:gap-2 max-w-full overflow-x-auto no-scrollbar bg-black/70 backdrop-blur-xl border border-white/10 rounded-full px-2 py-2 shadow-2xl animate-in fade-in slide-in-from-bottom-4 duration-300">
            <span className="hidden sm:inline text-[10px] font-black uppercase tracking-[0.15em] text-white/40 px-2 shrink-0">Audio</span>
            {audioTracks.map((t, i) => (
              <button key={i} onClick={() => { changeAudio(i); scheduleEndLangIntro(1200); }}
                className={`px-3 sm:px-4 py-1.5 rounded-full text-xs sm:text-sm font-bold whitespace-nowrap transition-all shrink-0 ${currentAudioTrackId === i ? "bg-white text-black" : "text-white/80 hover:bg-white/10"}`}>
                {formatAudioLabel(t, audioTracks)}
              </button>
            ))}
            {extraLangs.map((v) => (
              <button key={`x-${v.lang}`} onClick={() => { switchVersion(v); scheduleEndLangIntro(1200); }}
                className="px-3 sm:px-4 py-1.5 rounded-full text-xs sm:text-sm font-bold whitespace-nowrap transition-all shrink-0 text-white/80 hover:bg-white/10">
                {extraLangName(v)}
              </button>
            ))}
            <button onClick={endLangIntro}
              className="ml-1 p-1.5 rounded-full text-white/50 hover:text-white hover:bg-white/10 shrink-0"><CloseIcon size={16}/></button>
          </div>
        </div>
      )}

      {/* --- HUD: BOTTOM (CLEAN HUD) --- */}
      <div
        className={`[--hud-px:0.75rem] sm:[--hud-px:1.25rem] md:[--hud-px:2rem] touch-land:[--hud-px:0.75rem] absolute bottom-0 inset-x-0 py-3 pt-16 sm:py-5 sm:pt-24 md:py-8 md:pt-28 touch-land:py-2 touch-land:pt-8 bg-gradient-to-t from-black/85 via-black/50 to-transparent transition-all duration-500 z-50 ${showControls && !langIntro && !pausedDetails && !locked ? 'translate-y-0 opacity-100' : 'translate-y-full opacity-0 pointer-events-none'}`}
        style={{ paddingLeft: 'max(var(--hud-px), env(safe-area-inset-left))', paddingRight: 'max(var(--hud-px), env(safe-area-inset-right))' }}
      >
        <PlayerProgressBar
          src={src}
          currentTime={currentTime}
          duration={duration}
          bufferedEnd={bufferedEnd}
          segmentMarkers={segmentMarkers}
          thumbCues={thumbCues}
          backdrop={backdrop}
          poster={poster}
          previewRef={previewRef}
          previewHasFrame={previewHasFrame}
          onPreviewReady={handlePreviewReady}
          ensurePreview={ensurePreview}
          previewSeekTimer={previewSeekTimer}
          alongPlayer={alongPlayer}
          onBumpControls={bumpControls}
          onSeekTo={handleSeekTo}
        />

        {/* Three columns — playback, then Episodes (or More Like This) in the
            middle as Hotstar has it, then settings — so the middle one can
            never sit on top of the others on a narrow phone. */}
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <div className="flex items-center gap-3 sm:gap-6 md:gap-10 min-w-0">
            {episodes.length > 0 && (
              <button onClick={playPrev} disabled={!hasPrevEpisode} aria-label="Previous episode"
                className="hidden sm:inline-flex touch-land:hidden min-h-11 min-w-11 items-center justify-center rounded-full hover:bg-white/10 text-white active:scale-90 transition-all disabled:opacity-30 disabled:pointer-events-none shrink-0">
                <SkipForward className="w-5 h-5 rotate-180" />
              </button>
            )}
            {/* ±10s: desktop only. On a phone the double-tap gesture does this,
                and a series needs the width for Episodes / Next Episode. */}
            <button onClick={() => nudgeSeek(-10, "back")} aria-label="Back 10 seconds"
              className="hidden sm:inline-flex items-center gap-1 text-white hover:text-blue-400 active:scale-90 transition-all">
              <ChevronsLeft className="w-7 h-7" /><span className="text-lg font-medium tabular-nums">10</span></button>
            <button onClick={togglePlay} aria-label={isPlaying ? "Pause" : "Play"}
              className="hover:scale-110 transition-transform active:scale-90 shrink-0">
              {isPlaying ? <Pause className="w-8 h-8 text-white" /> : <Play className="w-8 h-8 text-white ml-0.5" fill="white" />}
            </button>
            <button onClick={() => nudgeSeek(10, "fwd")} aria-label="Forward 10 seconds"
              className="hidden sm:inline-flex items-center gap-1 text-white hover:text-blue-400 active:scale-90 transition-all">
              <span className="text-lg font-medium tabular-nums">10</span><ChevronsRight className="w-7 h-7" /></button>

            {/* A phone's Next Episode (solo/host only). */}
            {hasNextEpisode && !isPartyGuest && (
                <button onClick={playNext} aria-label="Next episode"
                  className="sm:hidden p-2 bg-blue-600/20 border border-blue-500/40 rounded-lg hover:bg-blue-600 transition-all text-white flex items-center shrink-0 active:scale-90">
                    <SkipForward className="w-[18px] h-[18px]" fill="currentColor" />
                </button>
            )}

            <div className="relative flex items-center group/volume shrink-0" onPointerEnter={(e) => { if (e.pointerType === "mouse") setShowVolumeSlider(true); }}
              onPointerLeave={(e) => { if (e.pointerType === "mouse") setShowVolumeSlider(false); }}>
                <button aria-label={isMuted ? "Unmute" : "Mute"}
                  onClick={() => {
                    /* A phone has no hover: the first tap opens the slider, a tap
                       while it is open mutes / unmutes. It tucks away on its own. */
                    const touch = window.matchMedia?.("(hover: none)").matches;
                    if (touch && !showVolumeSlider) { setShowVolumeSlider(true); armVolumeHide(); return; }
                    const nextMuted = !isMuted;
                    setIsMuted(nextMuted);
                    savePlayerPrefs({ isMuted: nextMuted });
                    if (touch) armVolumeHide();
                  }}
                  className="hover:text-blue-500 transition-colors active:scale-90">{isMuted ? <VolumeX className="w-[22px] h-[22px] sm:w-7 sm:h-7"/> : <Volume2 className="w-[22px] h-[22px] sm:w-7 sm:h-7"/>}</button>
                {/* Slides out beside the speaker — on hover with a mouse, on a tap
                    on a phone — drawn as JioHotstar's: a thin track filled blue up
                    to the level, a white knob. Up unmutes; to nothing mutes. */}
                {/* h-6 and inner padding: overflow-hidden (for the slide) would
                    otherwise crop the round knob to the 4px track's height. */}
                <div className={`flex items-center h-6 overflow-hidden transition-all duration-300 ${
                  showVolumeSlider ? "ml-2 w-28 md:w-36 opacity-100 px-2" : "w-0 opacity-0 px-0"}`}>
                    <input type="range" min="0" max="1" step="0.01" aria-label="Volume"
                      value={isMuted ? 0 : volume}
                      onChange={(e) => { const v = parseFloat(e.target.value); setVolume(v); setIsMuted(v === 0); savePlayerPrefs({ volume: v, isMuted: v === 0 }); armVolumeHide(); }}
                      className="hs-volume w-full cursor-pointer"
                      style={{ "--fill": `${Math.round((isMuted ? 0 : volume) * 100)}%` }} />
                </div>
            </div>
          </div>

          <div className="flex justify-center">
            {episodes.length > 0 ? (
              <button onClick={(e) => { openerBtnRef.current = e.currentTarget; setShowSettings('episodes'); }} aria-label="Episodes"
                className="min-h-11 min-w-11 flex items-center justify-center gap-1.5 px-2 text-white/85 hover:text-white transition-colors active:scale-95 whitespace-nowrap">
                <span className="text-sm md:text-base font-semibold">Episodes</span>
                <ChevronUp className="w-4 h-4" />
              </button>
            ) : onSelectRecommendation && recommendations.length > 0 ? (
              <button onClick={(e) => { openerBtnRef.current = e.currentTarget; setShowMoreLike(true); }} aria-label="More like this"
                className="hidden sm:flex min-h-11 min-w-11 items-center justify-center gap-1.5 px-2 text-white/85 hover:text-white transition-colors active:scale-95 whitespace-nowrap">
                <span className="text-sm md:text-base font-semibold">More Like This</span>
                <ChevronUp className="w-4 h-4" />
              </button>
            ) : null}
          </div>

          <div className="flex items-center justify-end gap-0.5 sm:gap-2 min-w-0">
            {partyActive && !locked && (
              <div className="relative flex items-center">
                <ReactionPicker
                  open={partyReactions.pickerOpen}
                  coolingDown={partyReactions.coolingDown}
                  onPick={(id, intensity) => {
                    partyReactions.pickReaction(id, intensity, {
                      userId: party?.userId || "",
                      name: partyAuthUser?.name || "You",
                    });
                    bumpControls(true);
                  }}
                />
                <button
                  type="button"
                  onClick={() => {
                    partyReactions.togglePicker();
                    bumpControls(true);
                  }}
                  aria-label="Open emoji reactions"
                  aria-expanded={partyReactions.pickerOpen}
                  className={`min-h-11 min-w-10 sm:min-w-11 flex items-center justify-center p-2 rounded-full hover:bg-white/10 transition-all active:scale-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                    partyReactions.pickerOpen ? "text-blue-400 bg-white/10" : "text-white/85 hover:text-white"
                  } ${partyReactions.coolingDown ? "opacity-60" : ""}`}
                >
                  <Smile className="w-[18px] h-[18px] sm:w-5 sm:h-5" />
                </button>
              </div>
            )}
            {castMode && (
              <button onClick={openCastPicker} aria-label={castMode === "airplay" ? "AirPlay" : "Cast to device"}
                className="min-h-11 min-w-10 sm:min-w-11 flex items-center justify-center p-2 rounded-full hover:bg-white/10 transition-all text-white/85 hover:text-white active:scale-90">
                <Cast className="w-[18px] h-[18px] sm:w-5 sm:h-5" />
              </button>
            )}
            {canPiP && (
              <button onClick={togglePiP} aria-label={isPiP ? "Exit Picture in Picture" : "Picture in Picture"}
                className={`min-h-11 min-w-10 sm:min-w-11 flex items-center justify-center p-2 rounded-full hover:bg-white/10 transition-all active:scale-90 ${isPiP ? 'text-blue-400' : 'text-white/85 hover:text-white'}`}>
                <PictureInPicture2 className="w-[18px] h-[18px] sm:w-5 sm:h-5" />
              </button>
            )}
            <button onClick={(e) => { openerBtnRef.current = e.currentTarget; setShowSettings('picture'); }} aria-label="Picture mode"
              className={`min-h-11 min-w-11 inline-flex items-center justify-center gap-1 px-2 py-2 rounded-full hover:bg-white/10 transition-all text-[11px] sm:text-xs font-semibold active:scale-90 ${showSettings === 'picture' || aspectMode !== 'fit' ? 'text-blue-400' : 'text-white/85 hover:text-white'}`}>
              <Ratio className="w-[18px] h-[18px] sm:w-5 sm:h-5" />
              <span className="hidden md:inline">{ASPECT_MODES.find((m) => m.id === aspectMode)?.label || "Fit"}</span>
            </button>
            <button onClick={() => { setLocked(true); setShowSettings(null); bumpControls(false); showLockHint(2000); }} aria-label="Lock controls"
              className="min-h-11 min-w-11 flex items-center justify-center p-2 rounded-full hover:bg-white/10 transition-all text-white/85 hover:text-white active:scale-90">
              <Lock className="w-[18px] h-[18px] sm:w-5 sm:h-5" />
            </button>
            {!isPartyGuest && (
              <button onClick={(e) => { openerBtnRef.current = e.currentTarget; setShowSettings('speed'); }} aria-label="Playback speed"
                className={`min-h-11 min-w-11 inline-flex items-center justify-center px-2 py-2 sm:px-2.5 sm:py-2 rounded-full hover:bg-white/10 transition-all text-[11px] sm:text-xs font-black leading-none active:scale-90 ${showSettings === 'speed' ? 'text-blue-400' : 'text-white'}`}>
                {playbackRate === 1 ? '1x' : `${playbackRate}x`}
                {sleepTimer && <span className="ml-1 w-1.5 h-1.5 rounded-full bg-blue-400 inline-block" aria-label="Sleep timer active" />}
              </button>
            )}
            <button onClick={handleFullscreen} aria-label={isFullScreen || cssFullScreen ? "Exit fullscreen" : "Fullscreen"}
              className="min-h-11 min-w-11 flex items-center justify-center p-2 sm:p-2.5 rounded-full hover:bg-white/10 transition-all text-white active:scale-90">{isFullScreen || cssFullScreen
                ? <Minimize className="w-[18px] h-[18px] sm:w-5 sm:h-5" />
                : <Maximize className="w-[18px] h-[18px] sm:w-5 sm:h-5" />}</button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default VideoPlayer;