import React, { useEffect, useRef, useState } from "react";
import { Users, X, Loader2, Play, LogIn, ArrowRight } from "lucide-react";
import { fetchPartySummary } from "../../hooks/useWatchParty";
import { getPartyAuthSession } from "../../utils/partyAuth";
import { parsePartyCodeInput, resolvePartyDestination } from "./partyJoinHelper";
import { useMobileBackHandler } from "../../utils/mobileBackStack";

/**
 * Watch Together modal launched from WatchPage.
 * Lets a user enter a Watch Party code (including a different movie's code) to jump straight
 * to that movie and auto-launch the player inside the room, or start a party on the current title.
 */
export default function WatchTogetherModal({
  open = false,
  currentSlug = "",
  currentTmdbId = "",
  movieTitle = "",
  onClose,
  onJoinRoom,
  onStartCurrentParty,
  onRequireLogin,
}) {
  const [authUser, setAuthUser] = useState(null);
  const [checkingAuth, setCheckingAuth] = useState(false);
  const [codeInput, setCodeInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const inputRef = useRef(null);

  useMobileBackHandler(Boolean(open), () => onClose?.());

  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    setErrorMsg("");
    setCheckingAuth(true);
    getPartyAuthSession().then((u) => {
      if (!alive) return;
      setAuthUser(u?.loggedIn ? u : null);
      setCheckingAuth(false);
    });
    const t = setTimeout(() => inputRef.current?.focus?.(), 40);
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose?.();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      alive = false;
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const handleJoinSubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    const cleanCode = parsePartyCodeInput(codeInput);
    if (!cleanCode) {
      setErrorMsg("Enter a Watch Party code or paste a party link");
      return;
    }

    setBusy(true);
    setErrorMsg("");
    try {
      const auth = await getPartyAuthSession();
      if (!auth.loggedIn || !auth.token) {
        setBusy(false);
        onRequireLogin?.(`/party/${cleanCode}`);
        return;
      }

      const summary = await fetchPartySummary(cleanCode);
      if (!summary.ok) {
        if (summary.status === 401 || summary.error === "unauthorized") {
          setBusy(false);
          onRequireLogin?.(`/party/${cleanCode}`);
          return;
        }
        setErrorMsg(summary.message || "Could not find an active Watch Party with that code");
        setBusy(false);
        return;
      }

      if (summary.full) {
        setErrorMsg("This watch party is full (5/5)");
        setBusy(false);
        return;
      }

      const dest = await resolvePartyDestination(summary.state?.title, cleanCode);
      const pt = summary.state?.title || {};
      const sameMovie = Boolean(
        (dest.targetSlug && currentSlug && dest.targetSlug === currentSlug) ||
          (pt.id && currentTmdbId && String(pt.id) === String(currentTmdbId))
      );

      setBusy(false);
      onJoinRoom?.({ code: cleanCode, dest, sameMovie, summary });
    } catch {
      setErrorMsg("Could not reach the watch party server");
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[720] flex items-end sm:items-center justify-center p-0 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Watch Together"
    >
      <div
        className="absolute inset-0 bg-black/80 backdrop-blur-sm"
        onClick={() => !busy && onClose?.()}
      />

      <div className="relative w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-[#131622] border border-white/15 shadow-2xl overflow-hidden text-white">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-400/15 text-amber-300">
              <Users size={17} />
            </span>
            <div>
              <h2 className="text-sm font-black uppercase tracking-[0.14em] text-white">Watch Together</h2>
              {movieTitle && (
                <p className="text-[11px] text-white/55 truncate max-w-[230px]">{movieTitle}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => !busy && onClose?.()}
            aria-label="Close"
            className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white/80 hover:text-white transition"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {checkingAuth ? (
            <div className="flex items-center justify-center py-6 text-white/60 gap-2 text-xs">
              <Loader2 size={16} className="animate-spin text-amber-400" />
              <span>Checking account…</span>
            </div>
          ) : !authUser ? (
            <div className="rounded-xl bg-white/[0.04] border border-white/10 p-4 text-center space-y-3">
              <p className="text-sm text-white/80">
                Sign in to start a Watch Party or join a friend&apos;s movie code.
              </p>
              <button
                type="button"
                onClick={() => onRequireLogin?.(currentSlug ? `/watch/${currentSlug}` : "/")}
                className="w-full min-h-[44px] rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-bold text-sm flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <LogIn size={16} />
                Sign in to Watch Together
              </button>
            </div>
          ) : (
            <>
              <form onSubmit={handleJoinSubmit} className="space-y-2.5">
                <label className="block text-xs font-bold uppercase tracking-wider text-white/70">
                  Join a party with code
                </label>
                <p className="text-[11px] text-white/50">
                  Enter any Watch Party code (even for another movie) and we&apos;ll take you straight there and start playing.
                </p>
                <div className="flex items-center gap-2">
                  <input
                    ref={inputRef}
                    type="text"
                    value={codeInput}
                    onChange={(e) => {
                      setCodeInput(e.target.value.toUpperCase());
                      if (errorMsg) setErrorMsg("");
                    }}
                    placeholder="Enter party code (e.g. ABC2345)"
                    autoCapitalize="characters"
                    autoCorrect="off"
                    spellCheck={false}
                    className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-black/50 border border-white/15 focus:border-amber-400/70 focus:outline-none text-sm font-mono tracking-wider text-white placeholder:text-white/35 placeholder:font-sans placeholder:tracking-normal"
                  />
                  <button
                    type="submit"
                    disabled={busy || !codeInput.trim()}
                    className="min-h-[44px] px-4 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-black font-bold text-sm flex items-center gap-1.5 transition cursor-pointer shrink-0"
                  >
                    {busy ? <Loader2 size={15} className="animate-spin" /> : <ArrowRight size={15} />}
                    <span>Join</span>
                  </button>
                </div>
                {errorMsg && (
                  <p className="text-xs text-red-400 pt-0.5" role="alert">
                    {errorMsg}
                  </p>
                )}
              </form>

              <div className="flex items-center gap-3 text-[11px] uppercase tracking-widest text-white/35">
                <span className="flex-1 h-px bg-white/10" />
                <span>or</span>
                <span className="flex-1 h-px bg-white/10" />
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() => onStartCurrentParty?.()}
                className="w-full min-h-[46px] px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-bold text-sm flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <Play size={15} fill="currentColor" />
                <span>Start Watch Party on this title</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
