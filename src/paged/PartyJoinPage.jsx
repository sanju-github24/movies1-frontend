import React, { useEffect, useState } from "react";
import { useNavigate, useParams, Link } from "react-router-dom";
import { Users, Play, Loader2, Crown, AlertCircle, Film } from "lucide-react";
import { supabase } from "../utils/supabaseClient";
import { Avatar } from "../utils/avatars";
import { fetchPartySummary } from "../hooks/useWatchParty";
import { buildLoginReturnUrl, getPartyAuthSession } from "../utils/partyAuth";

const generateSlug = (title) =>
  String(title || "")
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");

export default function PartyJoinPage() {
  const { code: rawCode } = useParams();
  const code = String(rawCode || "").trim().toUpperCase();
  const navigate = useNavigate();

  const [authInfo, setAuthInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState(null);
  const [errorInfo, setErrorInfo] = useState(null);
  const [titleRow, setTitleRow] = useState(null);
  const [joining, setJoining] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      setLoading(true);
      setErrorInfo(null);

      const auth = await getPartyAuthSession();
      if (!alive) return;
      if (!auth.loggedIn || !auth.token) {
        navigate(buildLoginReturnUrl(`/party/${code}`), { replace: true });
        return;
      }
      setAuthInfo(auth);

      const res = await fetchPartySummary(code);
      if (!alive) return;
      if (!res.ok) {
        if (res.status === 401 || res.error === "unauthorized") {
          navigate(buildLoginReturnUrl(`/party/${code}`), { replace: true });
          return;
        }
        setErrorInfo({ code: res.error || "room_ended", message: res.message || "This watch party has ended" });
        setLoading(false);
        return;
      }
      setSummary(res);
      if (res.full) {
        setErrorInfo({ code: "room_full", message: "This room is full (5/5)" });
      }

      const pt = res.state?.title;
      if (pt) {
        try {
          let row = null;
          if (pt.slug) {
            const { data } = await supabase.from("watch_html").select("*").eq("slug", pt.slug).maybeSingle();
            row = data;
          }
          if (!row && pt.id && /^\d+$/.test(String(pt.id))) {
            const { data } = await supabase
              .from("watch_html")
              .select("*")
              .eq("tmdb_id", String(pt.id))
              .limit(1)
              .maybeSingle();
            row = data;
          }
          if (!row && (pt.name || pt.title)) {
            const { data } = await supabase
              .from("watch_html")
              .select("*")
              .ilike("title", pt.name || pt.title)
              .limit(1)
              .maybeSingle();
            row = data;
          }
          if (alive && row) setTitleRow(row);
        } catch {
          /* ignore metadata lookup error; fall back cleanly */
        }
      }
      if (alive) setLoading(false);
    };
    load();
    return () => { alive = false; };
  }, [code, navigate]);

  const pt = summary?.state?.title;
  const targetSlug = titleRow?.slug || pt?.slug || generateSlug(pt?.name || pt?.title) || "";
  const isTv = pt?.type === "tv" || pt?.type === "series" || (pt?.season != null && pt?.episode != null);
  const members = summary?.state?.members || [];
  const host = members.find((m) => m.isHost);

  const navigateToPlayer = (extraState = {}) => {
    if (!targetSlug) {
      navigate("/");
      return;
    }
    navigate(`/watch/${targetSlug}`, {
      state: {
        movie: titleRow || (pt ? {
          slug: targetSlug,
          title: pt.name || pt.title || "Watch Party",
          tmdb_id: /^\d+$/.test(String(pt.id)) ? pt.id : undefined,
          content_type: isTv ? "tv" : "movie",
        } : undefined),
        autoPlay: true,
        autoPlayEpisode: isTv && pt?.episode != null
          ? { season: pt.season || 1, episode: pt.episode }
          : undefined,
        fromParty: true,
        ...extraState,
      },
    });
  };

  const handleJoin = async (e) => {
    e.preventDefault();
    if (joining) return;
    setJoining(true);
    const recheck = await fetchPartySummary(code);
    if (!recheck.ok) {
      if (recheck.status === 401 || recheck.error === "unauthorized") {
        navigate(buildLoginReturnUrl(`/party/${code}`), { replace: true });
        return;
      }
      setErrorInfo({ code: recheck.error, message: recheck.message || "This watch party has ended" });
      setJoining(false);
      return;
    }
    if (recheck.full) {
      setErrorInfo({ code: "room_full", message: "This room is full (5/5)" });
      setSummary(recheck);
      setJoining(false);
      return;
    }
    navigateToPlayer({ partyCode: code, isParty: true });
  };

  return (
    <div className="min-h-[100dvh] bg-[#0a0b10] text-white flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md rounded-2xl bg-[#131622] border border-white/10 shadow-2xl overflow-hidden">
        <div className="relative h-40 bg-gradient-to-br from-blue-950/80 via-[#151a2e] to-black flex items-end p-5">
          {(titleRow?.background || titleRow?.poster || pt?.poster) && (
            <img
              src={titleRow?.background || titleRow?.poster || pt?.poster}
              alt=""
              className="absolute inset-0 w-full h-full object-cover opacity-35"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#131622] via-black/45 to-transparent" />
          <div className="relative z-10 flex items-center gap-3 min-w-0">
            {(titleRow?.poster || pt?.poster) ? (
              <img src={titleRow?.poster || pt?.poster} alt="" className="w-12 h-18 rounded-md object-cover border border-white/20 shrink-0" />
            ) : (
              <div className="w-12 h-16 rounded-md bg-white/10 flex items-center justify-center shrink-0">
                <Film className="w-6 h-6 text-white/50" />
              </div>
            )}
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-blue-400">
                <Users size={13} />
                <span>Watch Party · {code}</span>
              </div>
              <h1 className="text-lg sm:text-xl font-bold text-white truncate mt-0.5">
                {titleRow?.title || pt?.name || pt?.title || "1AnchorMovies Watch Party"}
              </h1>
              {isTv && pt?.season != null && pt?.episode != null && (
                <p className="text-xs text-white/70 font-medium">Season {pt.season} · Episode {pt.episode}</p>
              )}
            </div>
          </div>
        </div>

        <div className="p-5 sm:p-6 space-y-4">
          {loading ? (
            <div className="py-10 flex flex-col items-center gap-3 text-white/70">
              <Loader2 className="w-8 h-8 animate-spin text-blue-400" />
              <p className="text-sm font-medium">Checking party room {code}…</p>
            </div>
          ) : errorInfo ? (
            <div className="space-y-4">
              <div className="flex items-start gap-3 p-3.5 rounded-xl bg-red-500/10 border border-red-400/25 text-red-100">
                <AlertCircle className="w-5 h-5 text-red-300 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-bold">{errorInfo.message}</p>
                  <p className="text-xs text-red-200/75 mt-1">
                    {errorInfo.code === "room_full"
                      ? "Rooms allow up to 5 synced viewers. You can start a new party of your own or watch solo."
                      : "This party link may have expired or been ended by the host."}
                  </p>
                </div>
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5">
                {targetSlug ? (
                  <button
                    type="button"
                    onClick={() => navigateToPlayer({ startNewParty: true })}
                    className="flex-1 min-h-11 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold transition-colors"
                  >
                    Start your own
                  </button>
                ) : (
                  <Link
                    to="/"
                    className="flex-1 min-h-11 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold flex items-center justify-center transition-colors"
                  >
                    Start your own
                  </Link>
                )}
                {targetSlug && (
                  <button
                    type="button"
                    onClick={() => navigateToPlayer()}
                    className="flex-1 min-h-11 rounded-xl bg-white/10 hover:bg-white/15 text-white text-sm font-semibold transition-colors"
                  >
                    Watch solo
                  </button>
                )}
              </div>
            </div>
          ) : (
            <form onSubmit={handleJoin} className="space-y-4">
              <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10">
                <div className="flex items-center gap-2 text-xs text-white/80">
                  {host && <Crown size={14} className="text-amber-400" />}
                  <span>Hosted by <strong className="text-white">{host?.name || "Host"}</strong></span>
                </div>
                <span className="text-xs font-bold text-blue-300">{members.length}/5 in room</span>
              </div>

              {authInfo && (
                <div className="flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/10">
                  <Avatar id={authInfo.avatar || "smile-blue"} size={40} className="shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs text-white/55 font-medium">Joining as</p>
                    <p className="text-sm font-bold text-white truncate">{authInfo.name}</p>
                    {authInfo.email && <p className="text-[11px] text-white/45 truncate">{authInfo.email}</p>}
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={joining}
                className="w-full min-h-12 rounded-xl bg-white text-black hover:bg-white/90 disabled:opacity-60 font-bold text-sm flex items-center justify-center gap-2 shadow-lg transition-all active:scale-[0.98]"
              >
                {joining ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" fill="currentColor" />}
                <span>{joining ? "Joining…" : "Join Watch Party"}</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
