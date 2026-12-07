import React from "react";
import { useNavigate } from "react-router-dom";
import { Users, X } from "lucide-react";

function formatInviteTitle(title) {
  if (!title) return "a Watch Party";
  const base = title.name || title.title || "Watch Party";
  if (title.season != null && title.episode != null) {
    return `${base} S${title.season} E${title.episode}`;
  }
  return base;
}

export default function PartyInviteBanner({ invites = [], onDismiss }) {
  const navigate = useNavigate();
  if (!invites.length) return null;

  const inv = invites[0];
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-4 right-4 z-[9500] max-w-[min(92vw,380px)] rounded-2xl bg-[#121624]/95 backdrop-blur-xl border border-blue-400/30 p-3.5 shadow-2xl text-white flex items-start gap-3 animate-in fade-in slide-in-from-top-3 duration-200"
    >
      <span className="w-9 h-9 rounded-full bg-blue-500/20 border border-blue-400/30 flex items-center justify-center text-blue-300 shrink-0">
        <Users size={18} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-xs sm:text-sm font-semibold leading-snug text-white">
          <strong>{inv.fromName}</strong> invited you to watch{" "}
          <span className="text-blue-300">{formatInviteTitle(inv.title)}</span>
        </p>
        <div className="mt-2.5 flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              onDismiss?.(inv.id);
              navigate(`/party/${inv.code}`);
            }}
            className="min-h-9 px-3.5 rounded-lg bg-white text-black hover:bg-white/90 text-xs font-bold transition-colors"
          >
            Join
          </button>
          <button
            type="button"
            onClick={() => onDismiss?.(inv.id)}
            className="min-h-9 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-white/80 transition-colors"
          >
            Dismiss
          </button>
        </div>
      </div>
      <button
        type="button"
        onClick={() => onDismiss?.(inv.id)}
        aria-label="Dismiss party invite"
        className="p-1 text-white/50 hover:text-white transition-colors shrink-0"
      >
        <X size={15} />
      </button>
    </div>
  );
}
