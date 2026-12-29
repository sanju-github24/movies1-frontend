import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2 } from "lucide-react";
import AnchorPlayer from "./AnchorPlayer";
import ServerChipsRow from "./live/ServerChipsRow";
import { parseSourceLink, resolveSource, forgetFeeds } from "../utils/liveSources";
import { startLiveStreamTracking, stopLiveStreamTracking } from "../utils/analytics";
import { pickNextServerIndex, sendLiveProblemReport } from "../utils/livePlayerHelpers";
import { MANUAL_CHIP_LOCK_SEC, formatLiveDelay } from "../utils/useLiveState";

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
  matchContext = "", scheduledStartMs = null, onClose,
}) => {
  const list = prioritizeWillowAlt(sources && sources.length ? sources : (src ? [{ label: "Live", src }] : []));
  const [idx, setIdx] = useState(0);
  const [err, setErr] = useState("");
  const [errStatus, setErrStatus] = useState(0);
  const [reported, setReported] = useState(false);
  const [note, setNote] = useState("");
  const [switchPill, setSwitchPill] = useState("");
  const [healthMap, setHealthMap] = useState({});
  const [chipFocused, setChipFocused] = useState(false);
  const [autoSwitch, setAutoSwitch] = useState(() => readAutoSwitchPref());
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [remindOn, setRemindOn] = useState(false);
  const manualPickAtRef = useRef(0);
  const switchTimerRef = useRef(null);
  const errorChipsRef = useRef(null);
  const healthMapRef = useRef(healthMap);
  healthMapRef.current = healthMap;
  const isScheduled = Boolean(scheduledStartMs && scheduledStartMs > nowTick && !link);
  const canRemind = typeof window !== "undefined" && "Notification" in window;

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

  // Countdown tick & 20s visible-tab retry when a scheduled match is waiting to begin
  useEffect(() => {
    if (!open || !scheduledStartMs || link) return undefined;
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
  }, [open, scheduledStartMs, link]);

  useEffect(() => {
    if (!remindOn || !scheduledStartMs || !canRemind) return undefined;
    if (nowTick >= scheduledStartMs && Notification.permission === "granted") {
      try { new Notification(`${title || "Match"} is starting now`); } catch { /* ignore */ }
      setRemindOn(false);
    }
    return undefined;
  }, [remindOn, scheduledStartMs, nowTick, title, canRemind]);

  const current = list[idx] || list[0];
  const link = current?.src || "";
  const currentRef = useRef({ current, title });
  currentRef.current = { current, title };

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
  const [gen, setGen] = useState(0);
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
    return () => { document.body.style.overflow = prev; };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === "Escape") onCloseRef.current(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // Stamp URL with a unique per-click live identifier (?live=<slug>&lt=<tv|sports>&lid=<id>)
  // and report live playback to analytics while this stream viewer is active.
  const hasLink = Boolean(link);
  useEffect(() => {
    if (!open || !hasLink) return;
    const inferredKind = streamType || (() => {
      try {
        const p = window.location.pathname || "";
        const q = new URLSearchParams(window.location.search || "");
        if (/^\/(?:live-stream|live-cricket-tv)\b/i.test(p) || q.get("tab") === "live") return "live_tv";
      } catch { /* ignore */ }
      return "live_sports";
    })();
    const effectiveTitle = title || currentRef.current?.current?.label || "Live Stream";
    startLiveStreamTracking({
      title: effectiveTitle,
      kind: inferredKind,
      section,
      poster: poster || "",
    });
    return () => {
      stopLiveStreamTracking({ restoreUrl: true });
    };
  }, [open, hasLink, title, streamType, section, poster]);

  if (!open || (!link && !scheduledStartMs)) return null;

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
      aria-label={title}
    >
      {/* The player is the whole screen, as Hotstar's is: its own top bar
          carries the way back, the title and the menus — nothing sits over
          the picture but them, and they fade with the rest of the controls. */}
      <div className="flex-1 min-h-0 w-full h-full">
        {isScheduled ? (
          <div className="relative w-full h-full flex flex-col items-center justify-center p-6 text-center overflow-hidden">
            {poster && (
              <img src={poster} alt="" className="absolute inset-0 w-full h-full object-cover opacity-25 pointer-events-none" referrerPolicy="no-referrer" />
            )}
            <div className="relative z-10 max-w-md space-y-4">
              <p className="text-[11px] font-black uppercase tracking-[0.25em] text-amber-400">Scheduled live match</p>
              <h2 className="text-xl sm:text-3xl font-black text-white">{title}</h2>
              <p className="text-2xl sm:text-4xl font-mono font-bold text-white tabular-nums">
                Starts in {formatLiveDelay((scheduledStartMs - nowTick) / 1000)}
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
                  title={title || x.source.title}
                  poster={poster || x.source.poster}
                  languages={x.source.languages?.filter((l) => l.code === x.source.lang || !failedIds.includes(l.id))}
                  lang={x.source.lang}
                  standby={x.key !== live}
                  isSports={streamType === "live_sports" || section === "Live Sports" || section === "Live Now" || section === "Scheduled"}
                  matchContext={matchContext || x.source?.event || x.source?.category || ""}
                  autoSwitch={autoSwitch}
                  onToggleAutoSwitch={toggleAutoSwitch}
                  chipFocused={chipFocused}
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
                  topExtra={(list.length > 1 ? (
                    <ServerChipsRow
                      sources={list}
                      activeIndex={idx}
                      healthMap={healthMap}
                      onSelect={(i) => selectServer(i, { manual: true })}
                      onFocusChange={setChipFocused}
                    />
                  ) : null)}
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
    </div>
  ), document.body);
};

export default LiveViewer;
