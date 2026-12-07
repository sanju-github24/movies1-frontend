import React, { useEffect, useState } from "react";
import { Check, Crown, Loader2, Play, X } from "lucide-react";
import { userColorFromId, userInitials } from "../../utils/partyAuth";

export default function ReadyCheck({
  readyCheck,
  members = [],
  currentUserId = "",
  isHost = false,
  offsetMs = 0,
  startAtServerMs = null,
  playing = false,
  videoReady = false,
  onAnswer,
  onStartNow,
  onCancel,
  onUnlockAudio,
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const countdownActive = Boolean(
    playing && startAtServerMs != null && startAtServerMs - (nowMs + offsetMs) > 0,
  );
  const checkActive = Boolean(readyCheck);

  useEffect(() => {
    if (!checkActive && !countdownActive) return undefined;
    const step = countdownActive ? 100 : 250;
    const id = setInterval(() => setNowMs(Date.now()), step);
    return () => clearInterval(id);
  }, [checkActive, countdownActive]);

  const estServerNow = nowMs + offsetMs;

  // Countdown phase: large server-synced 3, 2, 1 numerals
  if (countdownActive) {
    const secs = Math.max(1, Math.min(3, Math.ceil((startAtServerMs - estServerNow) / 1000)));
    return (
      <div
        role="status"
        aria-live="assertive"
        className="absolute inset-0 z-[105] flex flex-col items-center justify-center pointer-events-none bg-black/35"
      >
        <div
          key={secs}
          className="text-7xl sm:text-8xl font-black text-white drop-shadow-[0_6px_28px_rgba(0,0,0,0.8)] motion-safe:animate-in motion-safe:zoom-in-75 motion-safe:fade-in duration-300"
        >
          {secs}
        </div>
        <p className="mt-2 text-xs sm:text-sm font-semibold uppercase tracking-[0.2em] text-white/80">
          Starting together…
        </p>
      </div>
    );
  }

  if (!checkActive) return null;

  const connected = members.filter((m) => m.connected);
  const responses = readyCheck.responses || {};
  const myReady = Boolean(responses[currentUserId]);
  const allReady = connected.length > 0 && connected.every((m) => responses[m.id] === true);
  const totalMs = Math.max(1000, (readyCheck.deadlineServerMs || 0) - (readyCheck.startedAtServerMs || 0));
  const remMs = Math.max(0, (readyCheck.deadlineServerMs || 0) - estServerNow);
  const remSec = Math.ceil(remMs / 1000);
  const pct = Math.max(0, Math.min(1, remMs / totalMs));
  const r = 18;
  const circ = 2 * Math.PI * r;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Ready check"
      aria-live="polite"
      onClick={(e) => e.stopPropagation()}
      className="absolute inset-0 z-[105] flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
    >
      <div className="w-full max-w-sm rounded-2xl bg-neutral-950/95 border border-white/15 p-5 shadow-2xl text-white space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base sm:text-lg font-bold">Everyone ready?</h3>
            <p className="text-xs text-white/60">
              {remSec > 0 ? `Starts automatically when all ready (${remSec}s)` : "Time up — waiting for host"}
            </p>
          </div>
          <div className="relative w-11 h-11 flex items-center justify-center shrink-0" aria-label={`${remSec} seconds left`}>
            <svg viewBox="0 0 44 44" className="w-11 h-11 -rotate-90">
              <circle cx="22" cy="22" r={r} fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth="3.5" />
              <circle
                cx="22"
                cy="22"
                r={r}
                fill="none"
                stroke="#3b82f6"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeDasharray={circ}
                strokeDashoffset={circ * (1 - pct)}
              />
            </svg>
            <span className="absolute text-[11px] font-bold tabular-nums">{remSec}</span>
          </div>
        </div>

        <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
          {connected.map((m) => {
            const ok = Boolean(responses[m.id]);
            return (
              <div key={m.id} className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/5 border border-white/10">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    style={{ backgroundColor: userColorFromId(m.id) }}
                    className="w-7 h-7 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0"
                  >
                    {userInitials(m.name)}
                  </span>
                  <span className="text-sm font-medium truncate">
                    {m.name}{m.id === currentUserId ? " (you)" : ""}
                  </span>
                  {m.isHost && <Crown size={13} className="text-amber-400 shrink-0" aria-label="Host" />}
                </div>
                {ok ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400 shrink-0">
                    <Check size={14} strokeWidth={3} /> Ready
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-300 shrink-0">
                    <span className="w-2 h-2 rounded-full bg-amber-400 motion-safe:animate-pulse" /> Waiting
                  </span>
                )}
              </div>
            );
          })}
        </div>

        <div className="space-y-2 pt-1">
          <button
            type="button"
            disabled={!videoReady || myReady}
            onClick={() => {
              onUnlockAudio?.();
              onAnswer?.(readyCheck.id, true);
            }}
            className={`w-full min-h-12 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-all ${
              myReady
                ? "bg-emerald-600/30 border border-emerald-400/50 text-emerald-200 cursor-default"
                : !videoReady
                  ? "bg-white/15 text-white/55 cursor-not-allowed"
                  : "bg-white text-black hover:bg-white/90 active:scale-[0.98]"
            }`}
          >
            {!videoReady ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                <span>Loading…</span>
              </>
            ) : myReady ? (
              <>
                <Check size={16} strokeWidth={3} />
                <span>You are ready</span>
              </>
            ) : (
              <span>I&apos;m ready</span>
            )}
          </button>

          {isHost && (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onStartNow}
                className="flex-1 min-h-11 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-colors"
              >
                <Play size={14} fill="currentColor" />
                <span>{allReady ? "Start now" : "Start anyway"}</span>
              </button>
              <button
                type="button"
                onClick={onCancel}
                className="min-h-11 px-4 rounded-xl bg-white/10 hover:bg-white/20 text-xs sm:text-sm font-semibold text-white/85 flex items-center justify-center gap-1"
              >
                <X size={14} />
                <span>Cancel</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
