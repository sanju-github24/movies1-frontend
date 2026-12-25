import React, { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Film, Loader2, Play, RotateCcw, Trash2, Users } from "lucide-react";
import { toast } from "react-toastify";
import { supabase } from "../../utils/supabaseClient";
import { getPartyAuthSession } from "../../utils/partyAuth";
import { partyApiBase } from "../../hooks/usePartyInvites";
import { confirmDialog } from "../../utils/confirmDialog";
import { userColorFromId, userInitials } from "../../utils/partyAuth";

const generateSlug = (t) =>
  String(t || "")
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");

function formatRelativeDate(ms) {
  if (!ms) return "";
  const diff = Math.max(0, Date.now() - ms);
  const min = Math.floor(diff / 60_000);
  if (min < 1) return "Just now";
  if (min < 60) return `${min}m ago`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return "Yesterday";
  if (days < 30) return `${days}d ago`;
  return new Date(ms).toLocaleDateString();
}

export default function PartyHistory({ variant = "profile", onRestarted }) {
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [clearing, setClearing] = useState(false);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      const auth = await getPartyAuthSession();
      if (!auth.loggedIn || !auth.token) {
        setItems([]);
        return;
      }
      const res = await fetch(`${partyApiBase()}/me/parties`, {
        method: "GET",
        headers: { Authorization: `Bearer ${auth.token}`, Accept: "application/json" },
      });
      if (!res.ok) return;
      const data = await res.json().catch(() => ({}));
      setItems(Array.isArray(data.history) ? data.history : []);
    } catch {
      /* ignore load error */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadHistory(); }, [loadHistory]);

  const removeOne = async (partyId) => {
    setItems((prev) => prev.filter((x) => x.partyId !== partyId));
    try {
      const auth = await getPartyAuthSession();
      if (!auth.loggedIn || !auth.token) return;
      await fetch(`${partyApiBase()}/me/parties/${encodeURIComponent(partyId)}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${auth.token}` },
      });
    } catch {
      /* already removed in state */
    }
  };

  const clearAll = async () => {
    if (!(await confirmDialog({ title: "Clear history", message: "Clear your entire Watch Party history?" }))) return;
    setClearing(true);
    try {
      const auth = await getPartyAuthSession();
      if (!auth.loggedIn || !auth.token) return;
      await fetch(`${partyApiBase()}/me/parties`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${auth.token}` },
      });
      setItems([]);
      toast.success("Watch party history cleared");
    } catch {
      toast.error("Could not clear history");
    } finally {
      setClearing(false);
    }
  };

  const restartParty = async (entry, fromStart = false) => {
    if (busyId) return;
    setBusyId(entry.partyId);
    try {
      const auth = await getPartyAuthSession();
      if (!auth.loggedIn || !auth.token) {
        toast.info("Please sign in to restart a Watch Party");
        return;
      }
      const res = await fetch(`${partyApiBase()}/me/parties/${encodeURIComponent(entry.partyId)}/restart`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${auth.token}`,
          Accept: "application/json",
        },
        body: JSON.stringify({ fromStart }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.code) {
        toast.error(data.message || "Could not restart Watch Party");
        return;
      }
      if (data.invitedCount > 0) {
        toast.success(`New room ${data.code} started · Invited ${data.invitedCount} viewer${data.invitedCount > 1 ? "s" : ""}`);
      } else {
        toast.success(`New Watch Party ${data.code} started`);
      }

      if (onRestarted && onRestarted(data, entry) === true) {
        return;
      }

      const pt = entry.title || {};
      let row = null;
      try {
        if (pt.slug) {
          const r = await supabase.from("watch_html").select("*").eq("slug", pt.slug).maybeSingle();
          row = r.data;
        }
        if (!row && pt.id && /^\d+$/.test(String(pt.id))) {
          const r = await supabase.from("watch_html").select("*").eq("tmdb_id", String(pt.id)).limit(1).maybeSingle();
          row = r.data;
        }
      } catch {
        /* fallback below */
      }
      const slug = row?.slug || pt.slug || generateSlug(pt.name || pt.title);
      if (!slug) return;
      const isTv = pt.type === "tv" || pt.type === "series" || (pt.season != null && pt.episode != null);
      navigate(`/watch/${slug}`, {
        state: {
          movie: row || {
            slug,
            title: pt.name || "Watch Party",
            tmdb_id: /^\d+$/.test(String(pt.id)) ? pt.id : undefined,
            content_type: isTv ? "tv" : "movie",
          },
          autoPlay: true,
          autoPlayEpisode: isTv && pt.episode != null
            ? { season: pt.season || 1, episode: pt.episode }
            : undefined,
          partyCode: data.code,
          openPartyPanel: true,
          fromParty: true,
        },
      });
    } catch {
      toast.error("Could not restart Watch Party");
    } finally {
      setBusyId("");
    }
  };

  if (variant === "panel") {
    return (
      <div className="space-y-2 border-t border-white/10 pt-2.5">
        <p className="text-[10px] font-black uppercase tracking-wider text-white/45">Recent parties</p>
        {loading ? (
          <div className="py-3 flex justify-center">
            <Loader2 size={16} className="animate-spin text-white/50" />
          </div>
        ) : items.length === 0 ? (
          <p className="text-xs text-white/45">No past watch parties yet.</p>
        ) : (
          <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
            {items.slice(0, 5).map((entry) => {
              const titleText = entry.title?.name || "Watch Party";
              const epTag = entry.title?.season != null && entry.title?.episode != null
                ? `S${entry.title.season} E${entry.title.episode}`
                : "";
              return (
                <div key={entry.partyId} className="rounded-lg bg-white/5 border border-white/10 p-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white truncate">{titleText}</p>
                      <p className="text-[10px] text-white/50">
                        {epTag ? `${epTag} · ` : ""}{formatRelativeDate(entry.endedAt || entry.startedAt)}
                      </p>
                    </div>
                    <div className="flex -space-x-1 shrink-0">
                      {(entry.members || []).slice(0, 5).map((m) => (
                        <span
                          key={m.userId}
                          title={m.name}
                          style={{ backgroundColor: userColorFromId(m.userId) }}
                          className="w-5 h-5 rounded-full border border-black text-[9px] font-bold flex items-center justify-center text-white"
                        >
                          {userInitials(m.name)}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busyId === entry.partyId}
                      onClick={() => restartParty(entry, false)}
                      className="flex-1 min-h-8 px-2 rounded bg-blue-600 hover:bg-blue-500 text-[11px] font-bold text-white flex items-center justify-center gap-1"
                    >
                      <Play size={11} fill="currentColor" />
                      <span>{busyId === entry.partyId ? "Starting…" : "Start again"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => restartParty(entry, true)}
                      title="Start from the beginning"
                      className="min-h-8 px-2 rounded bg-white/10 hover:bg-white/15 text-[10px] text-white/80"
                    >
                      0:00
                    </button>
                    <button
                      type="button"
                      onClick={() => removeOne(entry.partyId)}
                      aria-label={`Remove ${titleText}`}
                      className="min-h-8 px-1.5 rounded bg-white/5 hover:bg-red-500/20 text-white/50 hover:text-red-300"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <section className="mt-12 sm:mt-16">
      <div className="flex items-center justify-between gap-4 mb-5">
        <div className="flex items-center gap-2.5">
          <Users className="w-5 h-5 sm:w-6 sm:h-6 text-blue-400" aria-hidden="true" />
          <h2 className="text-lg sm:text-[26px] font-semibold tracking-tight">Watch parties</h2>
        </div>
        {items.length > 0 && (
          <button
            type="button"
            disabled={clearing}
            onClick={clearAll}
            className="text-xs sm:text-sm font-semibold text-gray-400 hover:text-white transition"
          >
            {clearing ? "Clearing…" : "Clear history"}
          </button>
        )}
      </div>

      {loading ? (
        <div className="py-10 flex items-center gap-2 text-sm text-gray-400">
          <Loader2 className="w-4 h-4 animate-spin text-blue-400" /> Loading watch parties…
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl bg-white/[0.04] border border-white/[0.06] p-6 text-sm text-gray-400">
          No past watch parties yet. Start one with friends from any video player to resume together anytime.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((entry) => {
            const titleText = entry.title?.name || "Watch Party";
            const epTag = entry.title?.season != null && entry.title?.episode != null
              ? `S${entry.title.season} E${entry.title.episode}`
              : "";
            return (
              <div
                key={entry.partyId}
                className="rounded-2xl bg-white/[0.04] border border-white/[0.07] p-4 flex gap-3.5"
              >
                <div className="w-16 sm:w-20 aspect-[2/3] rounded-lg overflow-hidden bg-white/5 shrink-0 flex items-center justify-center">
                  {entry.poster ? (
                    <img src={entry.poster} alt="" loading="lazy" className="w-full h-full object-cover" />
                  ) : (
                    <Film className="w-6 h-6 text-white/30" />
                  )}
                </div>
                <div className="min-w-0 flex-1 flex flex-col justify-between gap-2">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm sm:text-base font-bold text-white truncate">{titleText}</h3>
                      <button
                        type="button"
                        onClick={() => removeOne(entry.partyId)}
                        aria-label={`Remove ${titleText}`}
                        className="p-1 text-gray-500 hover:text-red-400 transition shrink-0"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                    <p className="text-xs text-gray-400 mt-0.5">
                      {epTag ? `${epTag} · ` : ""}
                      {formatRelativeDate(entry.endedAt || entry.startedAt)}
                    </p>
                    <div className="flex items-center gap-1.5 mt-2">
                      {(entry.members || []).slice(0, 5).map((m) => (
                        <span
                          key={m.userId}
                          title={m.name}
                          style={{ backgroundColor: userColorFromId(m.userId) }}
                          className="w-6 h-6 rounded-full text-[10px] font-bold text-white flex items-center justify-center border border-black"
                        >
                          {userInitials(m.name)}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={busyId === entry.partyId}
                      onClick={() => restartParty(entry, false)}
                      className="min-h-9 px-3 rounded-lg bg-white text-black hover:bg-white/90 disabled:opacity-60 text-xs font-bold flex items-center gap-1.5 transition"
                    >
                      <Play size={12} fill="currentColor" />
                      <span>{busyId === entry.partyId ? "Starting…" : "Start again with same people"}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyId === entry.partyId}
                      onClick={() => restartParty(entry, true)}
                      className="min-h-9 px-2.5 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-gray-300 flex items-center gap-1 transition"
                    >
                      <RotateCcw size={11} /> From the beginning
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
