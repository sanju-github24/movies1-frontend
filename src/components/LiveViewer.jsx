import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, X, Users, Copy, Check, LogIn, Share2, Info } from "lucide-react";
import AnchorPlayer from "./AnchorPlayer";
import ServerChipsRow from "./live/ServerChipsRow";
import HotstarScorecardPanel from "./live/HotstarScorecardPanel";
import { fetchCricbuzzMatches, matchCricbuzzToFixture } from "../utils/cricbuzz";
import { fetchFootballMatches, matchFootballToFixture } from "../utils/football";
import { fetchNbaMatches, matchNbaToFixture } from "../utils/nba";
import { parseSourceLink, resolveSource, forgetFeeds } from "../utils/liveSources";
import { startLiveStreamTracking, stopLiveStreamTracking } from "../utils/analytics";
import { pickNextServerIndex, sendLiveProblemReport, fetchMoreLiveMatches, findLiveMatchForParty } from "../utils/livePlayerHelpers";
import { MANUAL_CHIP_LOCK_SEC, formatLiveDelay } from "../utils/useLiveState";
import useWatchParty, { fetchPartySummary } from "../hooks/useWatchParty";
import usePartyReactions from "../hooks/usePartyReactions";
import { getPartyAuthSession, buildLoginReturnUrl } from "../utils/partyAuth";
import { buildLivePartySlug, parsePartyCodeInput, resolvePartyDestination } from "./party/partyJoinHelper";
import { useMobileBackHandler } from "../utils/mobileBackStack";

const AUTOSWITCH_KEY = "anchor_live_autoswitch";
function readAutoSwitchPref() {
  try {
    const v = localStorage.getItem(AUTOSWITCH_KEY);
    return v === null ? true : v !== "false";
  } catch { return true; }
}

/* Plays without leaving the site, in AnchorHD's own player.
 *
 * This used to frame player.html. It now resolves the stream itself and plays
 * it natively — see utils/liveSources for the rules and AnchorPlayer for the
 * engines. Its props are unchanged, so every page that opens it works as it
 * did: the links they pass still name a tab and an item, and that is all this
 * needs.
 *
 * `sources` is how one fixture reaches us from more than one publisher. When
 * one stalls the other usually does not, so the viewer offers the swap rather
 * than sending anyone back to hunt for the other card. */
const WILLOW_ALT_RE = /\bwillow\s*[-–]?\s*alt\b/i;

function prioritizeWillowAlt(items) {
  if (!Array.isArray(items) || items.length < 2) return items || [];
  const preferred = [];
  const rest = [];
  for (const s of items) {
    if (WILLOW_ALT_RE.test(String(s?.label || ""))) preferred.push(s);
    else rest.push(s);
  }
  return preferred.length ? [...preferred, ...rest] : items;
}

const LiveViewer = ({
  open, title, src, sources, poster, streamType = "", section = "",
  matchContext = "", scheduledStartMs = null, initialPartyCode = "", scorecardMatchId = "", scorecardSport = "", onClose,
  showWatermark = true, watermarkPosition = "top-right", watermarkSrc = "/brand/watermark.svg",
  watermarkOpacity = 0.45, watermarkTopOffset = "18%",
}) => {
  const [activeMatch, setActiveMatch] = useState(null);
  const [matchedScorecard, setMatchedScorecard] = useState(null);
  const [scorecardOpen, setScorecardOpen] = useState(false);
  useEffect(() => {
    if (!open) {
      setActiveMatch(null);
      setScorecardOpen(false);
    }
  }, [open, title, src, sources]);

  const effTitle = activeMatch?.title || title;
  const effPoster = activeMatch?.poster || poster;
  const effSrc = activeMatch?.src ?? src;
  const effSources = activeMatch?.sources ?? sources;
  const effStreamType = activeMatch?.liveType === "sports" ? "live_sports" : (activeMatch?.liveType === "tv" ? "live_tv" : streamType);
  const effSection = activeMatch?.section ?? section;
  const effContext = activeMatch?.context ?? matchContext;
  const effScheduledMs = activeMatch ? (activeMatch.scheduledStartMs ?? null) : scheduledStartMs;

  const list = prioritizeWillowAlt(effSources && effSources.length ? effSources : (effSrc ? [{ label: "Live", src: effSrc }] : []));
  const [idx, setIdx] = useState(0);
  const [gen, setGen] = useState(0);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const current = list[idx] || list[0];
  const link = current?.src || "";
  const isScheduled = Boolean(effScheduledMs && effScheduledMs > nowTick && !link);
  const canRemind = typeof window !== "undefined" && "Notification" in window;
  const currentRef = useRef({ current, title: effTitle });
  currentRef.current = { current, title: effTitle };
  const [err, setErr] = useState("");
  const [errStatus, setErrStatus] = useState(0);
  const [reported, setReported] = useState(false);
  const [note, setNote] = useState("");
  const [switchPill, setSwitchPill] = useState("");
  const [healthMap, setHealthMap] = useState({});
  const [chipFocused, setChipFocused] = useState(false);
  const [autoSwitch, setAutoSwitch] = useState(() => readAutoSwitchPref());
  const [remindOn, setRemindOn] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [moreLoading, setMoreLoading] = useState(false);
  const [moreList, setMoreList] = useState([]);
  const [partyModalOpen, setPartyModalOpen] = useState(false);
  const [partyAuth, setPartyAuth] = useState({ checked: false, loggedIn: false, name: "" });
  const [partyCodeInput, setPartyCodeInput] = useState("");
  const [partyBusy, setPartyBusy] = useState(false);
  const [partyErr, setPartyErr] = useState("");
  const [copiedCode, setCopiedCode] = useState(false);
  const [infoTipOpen, setInfoTipOpen] = useState(false);
  const manualPickAtRef = useRef(0);
  const switchTimerRef = useRef(null);
  const errorChipsRef = useRef(null);
  const healthMapRef = useRef(healthMap);
  healthMapRef.current = healthMap;

  const party = useWatchParty();
  const isLowTv = typeof document !== "undefined" && document.documentElement.classList.contains("tv-low");
  const isTvMode = typeof document !== "undefined" && document.documentElement.classList.contains("is-tv");

  useEffect(() => {
    if (!open || isTvMode) {
      setMatchedScorecard(null);
      return undefined;
    }
    if (scorecardMatchId) {
      setMatchedScorecard({ matchId: String(scorecardMatchId), sport: scorecardSport || "cricket", match: null });
      return undefined;
    }
    const checkSports = effStreamType === "live_sports"
      || effSection === "Live Now"
      || effSection === "Scheduled"
      || /\b(?:vs\.?|v)\b/i.test(effTitle || "");
    if (!checkSports || !effTitle) {
      setMatchedScorecard(null);
      return undefined;
    }
    let alive = true;
    Promise.all([
      fetchCricbuzzMatches().catch(() => null),
      fetchFootballMatches().catch(() => null),
      fetchNbaMatches().catch(() => null),
    ]).then(([cbPayload, fbPayload, nbaPayload]) => {
      if (!alive) return;
      if (scorecardSport === "basketball" || scorecardSport === "nba") {
        const nbaHit = nbaPayload ? matchNbaToFixture(effTitle, nbaPayload) : null;
        setMatchedScorecard(nbaHit?.gameId ? { matchId: String(nbaHit.gameId), sport: "basketball", match: nbaHit } : null);
        return;
      }
      const fbHit = scorecardSport === "football" || !cbPayload
        ? matchFootballToFixture(effTitle, fbPayload)
        : null;
      if (fbHit?.gameId) {
        setMatchedScorecard({ matchId: String(fbHit.gameId), sport: "football", match: fbHit });
        return;
      }
      const cbHit = cbPayload ? matchCricbuzzToFixture(effTitle, cbPayload) : null;
      if (cbHit?.matchId) {
        setMatchedScorecard({ matchId: String(cbHit.matchId), sport: "cricket", match: cbHit });
        return;
      }
      const fallbackFb = fbPayload ? matchFootballToFixture(effTitle, fbPayload) : null;
      if (fallbackFb?.gameId) {
        setMatchedScorecard({ matchId: String(fallbackFb.gameId), sport: "football", match: fallbackFb });
        return;
      }
      const fallbackNba = nbaPayload ? matchNbaToFixture(effTitle, nbaPayload) : null;
      setMatchedScorecard(fallbackNba?.gameId ? { matchId: String(fallbackNba.gameId), sport: "basketball", match: fallbackNba } : null);
    }).catch(() => {});
    return () => { alive = false; };
  }, [open, isTvMode, scorecardMatchId, scorecardSport, effStreamType, effSection, effTitle]);
  const partyReactions = usePartyReactions(party.sendReaction, { simpleEffects: isLowTv });
  useEffect(() => {
    party.setReactionListener((items) => partyReactions.pushReactions(items));
  }, [party.setReactionListener, partyReactions.pushReactions]);
  const autoJoinedCodeRef = useRef("");
  useEffect(() => {
    const clean = String(initialPartyCode || "").trim().toUpperCase();
    if (!open || !clean) {
      autoJoinedCodeRef.current = "";
      return;
    }
    if (autoJoinedCodeRef.current === clean || (party.active && party.code === clean)) return;
    autoJoinedCodeRef.current = clean;
    party.connect?.(clean, { ready: true });
  }, [open, initialPartyCode, party.active, party.code, party.connect]);
  useEffect(() => {
    if (!open && party.active) party.disconnect?.();
  }, [open, party.active, party.disconnect]);

  const openWatchTogether = useCallback(async () => {
    setPartyErr("");
    setPartyModalOpen(true);
    setPartyAuth((p) => ({ ...p, checked: false }));
    const auth = await getPartyAuthSession();
    setPartyAuth({ checked: true, loggedIn: Boolean(auth?.loggedIn), name: auth?.name || "" });
  }, []);

  const openMoreLive = useCallback(async () => {
    setMoreOpen((prev) => {
      const next = !prev;
      if (next && moreList.length === 0) {
        setMoreLoading(true);
        fetchMoreLiveMatches(effTitle).then((items) => {
          setMoreList(items || []);
          setMoreLoading(false);
        }).catch(() => setMoreLoading(false));
      }
      return next;
    });
  }, [effTitle, moreList.length]);

  const pickMoreMatch = useCallback((item) => {
    if (!item?.sources?.length) return;
    const curLabel = String(list[idx]?.label || "").toLowerCase().replace(/\s*·.*$/, "").trim();
    const matchIdx = curLabel
      ? item.sources.findIndex((s) => String(s?.label || "").toLowerCase().replace(/\s*·.*$/, "").trim() === curLabel)
      : -1;
    setMoreOpen(false);
    setActiveMatch(item);
    setHealthMap({});
    setErr("");
    setErrStatus(0);
    setIdx(matchIdx >= 0 ? matchIdx : 0);
  }, [list, idx]);
  // Countdown tick & 20s visible-tab retry when a scheduled match is waiting to begin
  useEffect(() => {
    if (!open || !effScheduledMs || link) return undefined;
    const tick = setInterval(() => setNowTick(Date.now()), 1000);
    const retry = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        forgetFeeds();
        setGen((g) => g + 1);
      }
    }, 20_000);
    return () => {
      clearInterval(tick);
      clearInterval(retry);
    };
  }, [open, effScheduledMs, link]);

  useEffect(() => {
    if (!remindOn || !effScheduledMs || !canRemind) return undefined;
    if (nowTick >= effScheduledMs && Notification.permission === "granted") {
      try { new Notification(`${effTitle || "Match"} is starting now`); } catch { /* ignore */ }
      setRemindOn(false);
    }
    return undefined;
  }, [remindOn, effScheduledMs, nowTick, effTitle, canRemind]);

  const toggleAutoSwitch = useCallback(() => {
    setAutoSwitch((prev) => {
      const next = !prev;
      try { localStorage.setItem(AUTOSWITCH_KEY, next ? "true" : "false"); } catch { /* ignore */ }
      return next;
    });
  }, []);

  const showSwitchPill = useCallback((msg) => {
    setSwitchPill(msg);
    clearTimeout(switchTimerRef.current);
    if (msg) switchTimerRef.current = setTimeout(() => setSwitchPill((cur) => (cur === msg ? "" : cur)), 3000);
  }, []);
  useEffect(() => () => clearTimeout(switchTimerRef.current), []);

  /* A language picked in the player. Each commentary is a separate stream
     with its own id, so choosing one means resolving and loading that one.
     Held against the link it was chosen on, so moving to another source or
     another match does not carry Tamil across to something without it. */
  const [pick, setPick] = useState(null);     // { link, id }
  const pickedId = pick && pick.link === link ? pick.id : null;

  /* Commentaries that would not play, by id, for this link. A feed can list a
     language whose URL the CDN refuses outright — SonyLiv's Tamil and Telugu
     did, from every address — so one that dies is taken off the menu, and if
     it was the one being watched the next is started in its place. */
  const [failed, setFailed] = useState({ link: "", ids: [] });
  const failedIds = failed.link === link ? failed.ids : [];
  const markFailed = (id) => setFailed((f) => ({
    link, ids: [...(f.link === link ? f.ids : []), id],
  }));

  // A new fixture starts at its first source with fresh health status.
  useEffect(() => {
    setIdx(0);
    setHealthMap({});
    setReported(false);
    setErrStatus(0);
    manualPickAtRef.current = 0;
  }, [src, sources, open]);

  const updateHealth = useCallback((targetLink, status) => {
    if (!targetLink) return;
    setHealthMap((prev) => {
      const prevRec = prev[targetLink];
      const now = Date.now();
      if (status === "green" && prevRec?.status === "green" && now - (prevRec.lastOkAt || 0) < 10_000) {
        return prev;
      }
      return {
        ...prev,
        [targetLink]: {
          status,
          lastOkAt: status === "green" ? now : (prevRec?.lastOkAt || 0),
        },
      };
    });
  }, []);

  const selectServer = useCallback((nextIdx, { manual = true } = {}) => {
    if (manual) manualPickAtRef.current = Date.now();
    setErr("");
    setErrStatus(0);
    setReported(false);
    setIdx(nextIdx);
  }, []);

  const tryAutoSwitch = useCallback((failedLink, reasonMsg, { markRed = true, statusCode = 0 } = {}) => {
    const target = failedLink || link;
    const nextHealth = {
      ...healthMapRef.current,
      [target]: {
        status: markRed ? "red" : "amber",
        lastOkAt: healthMapRef.current[target]?.lastOkAt || 0,
      },
    };
    setHealthMap(nextHealth);

    const lockedManual = Date.now() - manualPickAtRef.current < MANUAL_CHIP_LOCK_SEC * 1000;
    if (!autoSwitch || lockedManual) {
      if (markRed) {
        setErr(reasonMsg || "Could not start this stream.");
        setErrStatus(statusCode || 0);
      }
      return false;
    }

    const nextIdx = pickNextServerIndex(list, idx, nextHealth);
    if (nextIdx >= 0) {
      showSwitchPill(`Switching to ${list[nextIdx].label}…`);
      setIdx(nextIdx);
      return true;
    }
    setErr(reasonMsg || "All live servers failed to respond.");
    setErrStatus(statusCode || 0);
    return false;
  }, [autoSwitch, idx, link, list, showSwitchPill]);

  /* Players, by key. Normally one. Switching language, or recovering a
     stream that died, adds a second that loads silently behind the one on
     screen and takes its place once it is actually playing — so a switch
     never drops to a black spinner, and a failed one leaves the old
     commentary running. */
  const [slots, setSlots] = useState([]);   // [{ key, source }]
  const [live, setLive] = useState(null);   // key of the one on screen
  const liveRef = useRef(null);
  useEffect(() => { liveRef.current = live; }, [live]);
  const slotsLink = useRef("");

  /* A stream that stops answering is looked up again from the feed — a new
     token, a new proxy — up to twice in a row. Any successful start resets
     that, so a long match can recover as often as it needs to. */
  const revived = useRef(0);

  /* Worked out afresh for each source. Tokens in these feeds expire in hours,
     so a stream is looked up at the moment it is asked for. */
  useEffect(() => {
    if (!open || !link) return;
    let dead = false;
    setErr(""); setNote("");

    // Another source or another match starts clean; a language or a revival
    // of the same one keeps the current picture up while it loads.
    if (slotsLink.current !== link) {
      slotsLink.current = link;
      revived.current = 0;
      setSlots([]); setLive(null); liveRef.current = null;
    } else if (liveRef.current) {
      setNote(pickedId ? "Switching language…" : "Reconnecting…");
    }

    const key = `${link}|${pickedId || ""}|${gen}`;
    (async () => {
      try {
        const ref = parseSourceLink(link);
        // A live added in the admin can be a stream's own address, played as it is.
        // A caller can state the kind (Cricfy does) for URLs that don't end in
        // .m3u8/.mpd — e.g. a "load-playlist" endpoint that still returns HLS.
        const snap = currentRef.current;
        const kindHint = snap.current?.kind;
        const playable = kindHint || /\.(m3u8|mpd)(\?|$)/i.test(link);
        const direct = !ref && playable
          ? { kind: kindHint || (/\.mpd(\?|$)/i.test(link) ? "dash" : "hls"), url: link, title: snap.title,
              ...(snap.current?.drm ? { drm: snap.current.drm } : {}),
              ...(snap.current?.jioCookie ? { jioCookie: snap.current.jioCookie } : {}),
              ...(snap.current?.proxy ? { proxy: snap.current.proxy } : {}) } : null;
        if (!ref && !direct) throw new Error("This link does not say what to play.");
        const source = direct || await resolveSource(pickedId ? { ...ref, id: pickedId } : ref);
        if (dead) return;
        setSlots((prev) => [...prev.filter((x) => x.key === liveRef.current), { key, source }]);
        if (!liveRef.current) { liveRef.current = key; setLive(key); }
      } catch (e) {
        if (dead) return;
        const msg = e.message || "Could not start this stream.";
        if (tryAutoSwitch(link, msg, { markRed: true })) return;
        if (liveRef.current) setNote(msg);
        else setErr(msg);
      }
    })();
    return () => { dead = true; };
  }, [open, link, pickedId, gen, idx, list.length]);

  const promote = (key) => {
    revived.current = 0;
    if (liveRef.current === key) return;
    liveRef.current = key;
    setLive(key); setNote("");
    setSlots((prev) => prev.filter((x) => x.key === key));
  };

  // The commentary a source plays, when it is one of several.
  const langOf = (source) => source?.languages?.find((l) => l.code === source.lang);

  const stalled = (key, msg) => {
    const source = slots.find((x) => x.key === key)?.source;
    const lang = langOf(source);
    // A standby that dies is simply dropped; the picture on screen is fine.
    if (key !== liveRef.current) {
      setSlots((prev) => prev.filter((x) => x.key !== key));
      if (lang) { markFailed(lang.id); setNote(`${lang.label} is not available right now`); }
      else setNote("");
      return;
    }
    if (revived.current >= 2) {
      /* Out of retries. If this match has another commentary nobody has seen
         fail, play that rather than stopping on an error. */
      const next = lang && source.languages.find((l) => l.id !== lang.id && !failedIds.includes(l.id));
      if (next) {
        markFailed(lang.id);
        revived.current = 0;
        setPick({ link, id: next.id });
        setNote(`${lang.label} is not available — playing ${next.label}`);
        return;
      }
      if (tryAutoSwitch(link, msg, { markRed: true })) {
        revived.current = 0;
        return;
      }
      return;
    }
    revived.current += 1;
    forgetFeeds();
    setGen((g) => g + 1);
  };


  /* onClose is written inline by every caller, so it is a new function on
     each of their renders. Held in a ref so the listener below reads the
     current one without being rebuilt for it. */
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  // The lock, tied to nothing but whether this is open.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.AnchorNative?.setKeepScreenOn?.(true);
    return () => {
      document.body.style.overflow = prev;
      window.AnchorNative?.setKeepScreenOn?.(false);
    };
  }, [open]);

  useMobileBackHandler(open, () => {
    if (partyModalOpen) { setPartyModalOpen(false); return; }
    if (moreOpen) { setMoreOpen(false); return; }
    if (scorecardOpen) { setScorecardOpen(false); return; }
    onCloseRef.current();
  });

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.defaultPrevented) return;
      const k = String(e.key || "");
      const isBack = k === "Escape" || k === "Backspace" || k === "GoBack" || e.keyCode === 10009;
      if (!isBack) return;
      if (k === "Backspace") {
        const tag = document.activeElement?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA") return;
      }
      if (partyModalOpen) { setPartyModalOpen(false); return; }
      if (moreOpen) { setMoreOpen(false); return; }
      if (scorecardOpen) { setScorecardOpen(false); return; }
      onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, partyModalOpen, moreOpen, scorecardOpen]);

  // Stamp URL with a unique per-click live identifier (?live=<slug>&lt=<tv|sports>&lid=<id>)
  // and report live playback to analytics while this stream viewer is active.
  const hasLink = Boolean(link);
  useEffect(() => {
    if (!open || !hasLink) return;
    const inferredKind = effStreamType || (() => {
      try {
        const p = window.location.pathname || "";
        const q = new URLSearchParams(window.location.search || "");
        if (/^\/(?:live-stream|live-cricket-tv)\b/i.test(p) || q.get("tab") === "live") return "live_tv";
      } catch { /* ignore */ }
      return "live_sports";
    })();
    const effectiveTitle = effTitle || currentRef.current?.current?.label || "Live Stream";
    startLiveStreamTracking({
      title: effectiveTitle,
      kind: inferredKind,
      section: effSection,
      poster: effPoster || "",
    });
    return () => {
      stopLiveStreamTracking({ restoreUrl: true });
    };
  }, [open, hasLink, effTitle, effStreamType, effSection, effPoster]);

  if (!open || (!link && !effScheduledMs)) return null;

  /* On the body, not where it is written. z-index only ranks siblings inside a
     stacking context, and this opens from pages that make their own — a fixed
     child of one is trapped in it, which is how a z-index of two billion lost
     to the phone's bottom bar at z-100. */
  return createPortal((
    <div
      className="fixed inset-0 z-[2147483000] bg-black flex flex-col"
      style={{ paddingLeft: "env(safe-area-inset-left)", paddingRight: "env(safe-area-inset-right)" }}
      role="dialog"
      aria-modal="true"
      aria-label={effTitle}
    >
      {/* The player is the whole screen, as Hotstar's is: its own top bar
          carries the way back, the title and the menus — nothing sits over
          the picture but them, and they fade with the rest of the controls.
          When the viewer taps Scorecard on mobile web/APK, the video docks
          cleanly above the scrollable Hotstar-style scorecard sheet. */}
      <div className={`flex-1 min-h-0 w-full flex ${scorecardOpen && !isTvMode && matchedScorecard?.matchId ? "flex-col lg:flex-row" : "flex-col"}`}>
      <div className={
        scorecardOpen && !isTvMode && matchedScorecard?.matchId
          ? "w-full aspect-video max-h-[42dvh] shrink-0 bg-black lg:flex-1 lg:min-w-0 lg:h-full lg:max-h-none lg:aspect-auto"
          : "flex-1 min-h-0 w-full h-full"
      }>
        {isScheduled ? (
          <div className="relative w-full h-full flex flex-col items-center justify-center p-6 text-center overflow-hidden">
            {effPoster && (
              <img src={effPoster} alt="" className="absolute inset-0 w-full h-full object-cover opacity-25 pointer-events-none" referrerPolicy="no-referrer" />
            )}
            <div className="relative z-10 max-w-md space-y-4">
              <p className="text-[11px] font-black uppercase tracking-[0.25em] text-amber-400">Scheduled live match</p>
              <h2 className="text-xl sm:text-3xl font-black text-white">{effTitle}</h2>
              <p className="text-2xl sm:text-4xl font-mono font-bold text-white tabular-nums">
                Starts in {formatLiveDelay((effScheduledMs - nowTick) / 1000)}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                {canRemind && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (Notification.permission === "default") {
                        await Notification.requestPermission().catch(() => {});
                      }
                      if (Notification.permission === "granted") setRemindOn((v) => !v);
                    }}
                    className={`min-h-11 px-4 py-2 rounded-lg text-sm font-bold border transition-colors ${
                      remindOn ? "bg-amber-400 text-black border-amber-300" : "bg-white/15 text-white border-white/20 hover:bg-white/25"
                    }`}
                  >
                    {remindOn ? "Reminder set" : "Remind me"}
                  </button>
                )}
                <button type="button" onClick={() => onCloseRef.current()} className="min-h-11 px-4 py-2 rounded-lg bg-white/15 hover:bg-white/25 text-sm font-bold text-white">
                  Go back
                </button>
              </div>
            </div>
          </div>
        ) : err ? (
          <div className="w-full h-full flex flex-col items-center justify-center gap-4 p-6">
            <p className="max-w-md text-center text-sm text-gray-200 leading-relaxed">{err}</p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => { setErr(""); setErrStatus(0); setReported(false); setHealthMap({}); setGen((g) => g + 1); }}
                className="min-h-11 px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-sm font-bold text-black"
              >
                Retry
              </button>
              {list.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    const nextIdx = pickNextServerIndex(list, idx, { ...healthMap, [link]: { status: "red" } });
                    if (nextIdx >= 0) selectServer(nextIdx, { manual: true });
                    else errorChipsRef.current?.querySelector("button")?.focus?.();
                  }}
                  className="min-h-11 px-4 py-2 rounded-lg bg-white/15 hover:bg-white/25 text-sm font-bold text-white"
                >
                  Try another server
                </button>
              )}
              <button
                type="button"
                disabled={reported}
                onClick={() => {
                  sendLiveProblemReport({
                    serverName: current?.label || "Live",
                    statusCode: errStatus,
                    matchTitle: title,
                    reason: err,
                  });
                  setReported(true);
                }}
                className="min-h-11 px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-60 text-sm font-bold text-white"
              >
                {reported ? "Reported — thank you" : "Report problem"}
              </button>
              <button type="button" onClick={() => onCloseRef.current()} className="min-h-11 px-4 py-2 rounded-lg bg-white/15 hover:bg-white/25 text-sm font-bold text-white">Go back</button>
            </div>
            {list.length > 1 && (
              <div ref={errorChipsRef} className="w-full max-w-xl flex justify-center">
                <ServerChipsRow sources={list} activeIndex={idx} healthMap={healthMap} onSelect={(i) => selectServer(i, { manual: true })} />
              </div>
            )}
          </div>
        ) : slots.length ? (
          <div className="relative w-full h-full">
            {slots.map((x) => (
              <div
                key={x.key}
                className={`absolute inset-0 ${x.key === live ? "" : "opacity-0 pointer-events-none"}`}
                aria-hidden={x.key === live ? undefined : true}
              >
                <AnchorPlayer
                  source={x.source}
                  title={effTitle || x.source.title}
                  poster={effPoster || x.source.poster}
                  languages={x.source.languages?.filter((l) => l.code === x.source.lang || !failedIds.includes(l.id))}
                  lang={x.source.lang}
                  standby={x.key !== live}
                  isSports={effStreamType === "live_sports" || effSection === "Live Sports" || effSection === "Live Now" || effSection === "Scheduled"}
                  matchContext={effContext || x.source?.event || x.source?.category || ""}
                  showWatermark={showWatermark}
                  watermarkPosition={watermarkPosition}
                  watermarkSrc={watermarkSrc}
                  watermarkOpacity={watermarkOpacity}
                  watermarkTopOffset={watermarkTopOffset}
                  hasScorecard={Boolean(!isTvMode && matchedScorecard?.matchId)}
                  scorecardOpen={scorecardOpen}
                  onToggleScorecard={() => setScorecardOpen((v) => !v)}
                  autoSwitch={autoSwitch}
                  onToggleAutoSwitch={toggleAutoSwitch}
                  chipFocused={chipFocused}
                  overlayOpen={moreOpen || partyModalOpen}
                  onOpenMoreLive={openMoreLive}
                  partyActive={party.active}
                  isPartyHost={party.isHost}
                  isPartyGuest={party.active && !party.isHost}
                  partyRoomState={party.state}
                  onPartyAction={(type, payload) => party.sendAction?.(type, payload)}
                  onOpenWatchTogether={openWatchTogether}
                  currentUserId={party.userId || ""}
                  reactionSprites={partyReactions.sprites}
                  onRemoveReactionSprite={partyReactions.removeSprite}
                  reactionPickerOpen={partyReactions.pickerOpen}
                  onToggleReactionPicker={partyReactions.togglePicker}
                  reactionCoolingDown={partyReactions.coolingDown}
                  onPickReaction={(id, intensity) => partyReactions.pickReaction(id, intensity, { userId: party.userId })}
                  onPlaying={() => {
                    updateHealth(link, "green");
                    promote(x.key);
                  }}
                  onHealthChange={(st) => updateHealth(link, st)}
                  onAutoSwitchTrigger={(why) => {
                    if (x.key !== liveRef.current) return;
                    tryAutoSwitch(link, `Stream ${why === "no_first_frame" ? "timed out" : "stalled"}`, { markRed: true });
                  }}
                  onStall={(msg) => stalled(x.key, msg)}
                  onLanguage={(id) => setPick({ link, id })}
                  onBack={() => onCloseRef.current()}
                  note={note}
                  switchPill={switchPill}
                  autoFull
                  topExtra={(
                    <div className="flex items-center gap-2 flex-wrap">
                      {list.length > 1 ? (
                        <ServerChipsRow
                          sources={list}
                          activeIndex={idx}
                          healthMap={healthMap}
                          onSelect={(i) => selectServer(i, { manual: true })}
                          onFocusChange={setChipFocused}
                        />
                      ) : null}
                      {!isTvMode && (
                        <div className="relative pointer-events-auto tv:hidden">
                          <button
                            type="button"
                            onClick={() => setInfoTipOpen((v) => !v)}
                            onBlur={() => setTimeout(() => setInfoTipOpen(false), 180)}
                            title="Streams are third-party embeds — if one does not load, try Chrome with the ad-blocker off."
                            aria-label="Stream playback info"
                            aria-expanded={infoTipOpen}
                            className="w-9 h-9 rounded-full bg-black/55 hover:bg-black/80 border border-white/15 flex items-center justify-center text-white/75 hover:text-white cursor-pointer"
                          >
                            <Info className="w-4 h-4" aria-hidden="true" />
                          </button>
                          {infoTipOpen && (
                            <div
                              role="tooltip"
                              className="absolute left-0 top-full mt-1.5 z-40 w-64 rounded-xl bg-neutral-950/95 border border-white/15 p-2.5 text-[11px] text-gray-200 leading-relaxed shadow-xl"
                            >
                              Streams are third-party embeds — if one does not load, try Chrome with the ad-blocker off.
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                />
              </div>
            ))}
          </div>
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center gap-3">
            <Loader2 className="w-9 h-9 animate-spin text-white/85" aria-hidden="true" />
            <p className="text-[11px] font-black uppercase tracking-[0.2em] text-white/60">Finding the stream</p>
          </div>
        )}
      </div>

      {scorecardOpen && !isTvMode && matchedScorecard?.matchId && (
        <div className="flex-1 min-h-0 w-full lg:flex-none lg:w-[400px] xl:w-[430px] lg:h-full border-t lg:border-t-0 lg:border-l border-white/10 overflow-hidden">
          <HotstarScorecardPanel
            matchId={matchedScorecard.matchId}
            sport={matchedScorecard.sport || scorecardSport || "cricket"}
            matchMeta={matchedScorecard.match}
            onClose={() => setScorecardOpen(false)}
            onNavigateToCenter={() => {
              setScorecardOpen(false);
              onCloseRef.current?.();
            }}
          />
        </div>
      )}
      </div>

      {moreOpen && (
        <div
          role="region"
          aria-label="More live matches"
          className="absolute inset-x-0 bottom-20 z-[2147483020] px-3 sm:px-8 pointer-events-auto"
        >
          <div className="rounded-2xl bg-neutral-950/95 border border-white/15 p-3 shadow-2xl">
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-black uppercase tracking-widest text-white/75">More live matches</p>
              <button
                type="button"
                data-tv-focus="true"
                onClick={() => setMoreOpen(false)}
                aria-label="Close more live matches"
                className="min-h-11 min-w-11 flex items-center justify-center rounded-full hover:bg-white/10 text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {moreLoading ? (
              <div className="flex items-center gap-2 py-4 text-xs text-white/70">
                <Loader2 className="w-4 h-4 animate-spin" /> Loading live matches…
              </div>
            ) : moreList.length === 0 ? (
              <p className="py-3 text-xs text-white/60">No other live matches available right now.</p>
            ) : (
              <div className="flex items-stretch gap-2.5 overflow-x-auto no-scrollbar pb-1 snap-x snap-mandatory">
                {moreList.map((m) => (
                  <button
                    key={m.key}
                    type="button"
                    data-tv-focus="true"
                    onClick={() => pickMoreMatch(m)}
                    className="shrink-0 snap-start w-56 min-h-11 flex items-center gap-2.5 rounded-xl bg-white/10 hover:bg-white/20 p-2 text-left border border-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  >
                    {m.poster && (
                      <img src={m.poster} alt="" className="w-12 h-12 rounded-lg object-cover shrink-0 bg-black" referrerPolicy="no-referrer" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-white line-clamp-2">{m.title}</p>
                      {m.context && <p className="text-[10px] text-white/60 truncate mt-0.5">{m.context}</p>}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {partyModalOpen && (
        <div
          className="fixed inset-0 z-[2147483050] flex items-end sm:items-center justify-center p-0 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Watch Together"
        >
          <div className="absolute inset-0 bg-black/80" onClick={() => !partyBusy && setPartyModalOpen(false)} />
          <div className="relative w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-[#131622] border border-white/15 p-5 shadow-2xl text-white space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2.5">
                <Users className="w-5 h-5 text-amber-300" />
                <div>
                  <h2 className="text-sm font-black uppercase tracking-wider">Watch Together</h2>
                  <p className="text-[11px] text-white/60 truncate max-w-[230px]">{effTitle}</p>
                </div>
              </div>
              <button
                type="button"
                data-tv-focus="true"
                onClick={() => !partyBusy && setPartyModalOpen(false)}
                aria-label="Close Watch Together"
                className="min-h-11 min-w-11 flex items-center justify-center rounded-full hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!partyAuth.checked ? (
              <div className="flex items-center justify-center py-6 gap-2 text-xs text-white/65">
                <Loader2 className="w-4 h-4 animate-spin" /> Checking account…
              </div>
            ) : !partyAuth.loggedIn ? (
              <div className="space-y-3">
                <p className="text-xs text-white/80 leading-relaxed">Sign in with your AnchorMovies account to host or join a live Watch Party.</p>
                <button
                  type="button"
                  data-tv-focus="true"
                  onClick={() => {
                    const ret = typeof window !== "undefined" ? `${window.location.pathname}${window.location.search}` : "/";
                    window.location.assign(buildLoginReturnUrl(ret));
                  }}
                  className="w-full min-h-11 flex items-center justify-center gap-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-black text-sm font-bold"
                >
                  <LogIn className="w-4 h-4" /> Sign in to continue
                </button>
              </div>
            ) : party.active ? (
              <div className="space-y-3">
                <div className="rounded-xl bg-white/5 border border-white/10 p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[10px] font-black uppercase tracking-widest text-white/55">Party code</p>
                    <p className="text-lg font-mono font-bold tracking-widest">{party.code}</p>
                    <p className="text-[11px] text-white/65">{party.members?.length || 1} watching · {party.isHost ? "You are host" : "Synced to host"}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      data-tv-focus="true"
                      onClick={async () => {
                        const inviteUrl = `${window.location.origin}/party/${party.code}`;
                        let copied = false;
                        try {
                          if (navigator.clipboard?.writeText) {
                            await navigator.clipboard.writeText(inviteUrl);
                            copied = true;
                          }
                        } catch { /* fallback below for WebView */ }
                        if (!copied) {
                          try {
                            const ta = document.createElement("textarea");
                            ta.value = inviteUrl;
                            ta.setAttribute("readonly", "");
                            ta.style.position = "fixed";
                            ta.style.opacity = "0";
                            document.body.appendChild(ta);
                            ta.select();
                            copied = document.execCommand("copy");
                            document.body.removeChild(ta);
                          } catch { /* ignore */ }
                        }
                        if (copied) {
                          setCopiedCode(true);
                          setTimeout(() => setCopiedCode(false), 1800);
                        }
                      }}
                      className="min-h-11 px-3 py-2 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-bold flex items-center gap-1.5"
                    >
                      {copiedCode ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                      <span>{copiedCode ? "Copied" : "Copy invite"}</span>
                    </button>
                    {typeof navigator !== "undefined" && typeof navigator.share === "function" && (
                      <button
                        type="button"
                        data-tv-focus="true"
                        aria-label="Share party invite"
                        title="Share invite link"
                        onClick={() => {
                          navigator.share({
                            title: `Watch ${effTitle || "Live"} together`,
                            url: `${window.location.origin}/party/${party.code}`,
                          }).catch(() => {});
                        }}
                        className="min-h-11 min-w-11 flex items-center justify-center rounded-lg bg-white/15 hover:bg-white/25 text-white"
                      >
                        <Share2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-[11px] font-mono text-white/50 truncate select-all px-1">
                  {typeof window !== "undefined" ? `${window.location.origin}/party/${party.code}` : `/party/${party.code}`}
                </p>
                <button
                  type="button"
                  data-tv-focus="true"
                  onClick={() => { party.disconnect?.(); setPartyModalOpen(false); }}
                  className="w-full min-h-11 rounded-xl bg-red-500/20 hover:bg-red-500/30 border border-red-400/30 text-red-200 text-xs font-bold"
                >
                  Leave Watch Party
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <button
                  type="button"
                  data-tv-focus="true"
                  disabled={partyBusy}
                  onClick={async () => {
                    setPartyBusy(true);
                    setPartyErr("");
                    const liveKind = effStreamType === "live_tv" ? "tv" : "sports";
                    const liveSlugId = buildLivePartySlug(effTitle, liveKind);
                    const r = await party.createRoom?.({
                      title: {
                        type: "live",
                        id: liveSlugId,
                        slug: liveSlugId,
                        name: effTitle,
                        poster: effPoster || "",
                      },
                      position: 0,
                    });
                    setPartyBusy(false);
                    if (r?.ok) setPartyModalOpen(false);
                    else setPartyErr(r?.error || "Could not start live party");
                  }}
                  className="w-full min-h-11 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-black text-sm font-bold"
                >
                  {partyBusy ? "Starting party…" : "Start Watch Party on this match"}
                </button>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={partyCodeInput}
                    onChange={(e) => setPartyCodeInput(e.target.value.toUpperCase())}
                    placeholder="Enter party code or link"
                    aria-label="Party code"
                    className="flex-1 min-h-11 rounded-xl bg-white/10 border border-white/15 px-3 text-sm text-white placeholder:text-white/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                  />
                  <button
                    type="button"
                    data-tv-focus="true"
                    disabled={partyBusy || !partyCodeInput.trim()}
                    onClick={async () => {
                      setPartyBusy(true);
                      setPartyErr("");
                      const code = parsePartyCodeInput(partyCodeInput);
                      if (!code) {
                        setPartyErr("Enter a valid Watch Party code or link");
                        setPartyBusy(false);
                        return;
                      }
                      const summary = await fetchPartySummary(code);
                      if (!summary.ok) {
                        setPartyErr(summary.message || "Could not find Watch Party");
                        setPartyBusy(false);
                        return;
                      }
                      const pt = summary.state?.title;
                      const dest = await resolvePartyDestination(pt, code);
                      if (dest?.isLive) {
                        const wantName = String(pt?.name || pt?.title || "").toLowerCase();
                        const curName = String(effTitle || "").toLowerCase();
                        if (wantName && curName && wantName !== curName) {
                          const found = await findLiveMatchForParty({
                            title: pt?.name || pt?.title || "",
                            slug: dest.liveSlug,
                            liveKind: dest.liveKind,
                          });
                          if (!found?.sources?.length) {
                            setPartyErr("That live match stream is not currently active.");
                            setPartyBusy(false);
                            return;
                          }
                          setActiveMatch(found);
                          setHealthMap({});
                          setErr("");
                          setErrStatus(0);
                          setIdx(0);
                        }
                        party.connect?.(code, { ready: true });
                        setPartyBusy(false);
                        setPartyModalOpen(false);
                        return;
                      }
                      if (dest?.targetSlug) {
                        setPartyBusy(false);
                        setPartyModalOpen(false);
                        onCloseRef.current?.();
                        window.location.assign(`/party/${encodeURIComponent(code)}`);
                        return;
                      }
                      party.connect?.(code, { ready: true });
                      setPartyBusy(false);
                      setPartyModalOpen(false);
                    }}
                    className="min-h-11 px-4 rounded-xl bg-white/15 hover:bg-white/25 disabled:opacity-45 text-sm font-bold"
                  >
                    Join
                  </button>
                </div>
                {partyErr && <p className="text-xs text-red-400">{partyErr}</p>}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  ), document.body);
};

export default LiveViewer;
