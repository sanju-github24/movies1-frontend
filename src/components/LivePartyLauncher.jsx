import React, { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Loader2, RefreshCw, X } from "lucide-react";
import LiveViewer from "./LiveViewer";
import { fetchPartySummary } from "../hooks/useWatchParty";
import { buildLoginReturnUrl, getPartyAuthSession } from "../utils/partyAuth";
import { findLiveMatchForParty } from "../utils/livePlayerHelpers";
import { parseLivePartyMeta } from "./party/partyJoinHelper";

/**
 * Global launcher activated when ?liveParty=<CODE> is in the URL (from /party/:code,
 * Watch Together modal on a movie page, or Android/TV APK deep links).
 * Resolves the active live sports / Live TV stream and opens LiveViewer synced to the room.
 */
export default function LivePartyLauncher() {
  const location = useLocation();
  const navigate = useNavigate();

  const sp = new URLSearchParams(location.search || "");
  const livePartyCode = String(sp.get("liveParty") || "").trim().toUpperCase();
  const liveSlugHint = String(sp.get("live") || "").trim();
  const liveKindHint = String(sp.get("lt") || "sports").trim() === "tv" ? "tv" : "sports";

  const [state, setState] = useState({ status: "idle", match: null, error: "" });
  const [attempt, setAttempt] = useState(0);

  const clearParams = useCallback(() => {
    try {
      const u = new URL(window.location.href);
      u.searchParams.delete("liveParty");
      u.searchParams.delete("live");
      u.searchParams.delete("lt");
      u.searchParams.delete("lid");
      const next = `${u.pathname}${u.search}${u.hash}` || "/sports";
      navigate(next, { replace: true });
    } catch {
      navigate("/sports", { replace: true });
    }
  }, [navigate]);

  useEffect(() => {
    if (!livePartyCode) {
      setState({ status: "idle", match: null, error: "" });
      return undefined;
    }
    let alive = true;
    (async () => {
      setState({ status: "loading", match: null, error: "" });
      const auth = await getPartyAuthSession();
      if (!alive) return;
      if (!auth?.loggedIn || !auth?.token) {
        navigate(buildLoginReturnUrl(`${location.pathname}${location.search}`), { replace: true });
        return;
      }

      const summary = await fetchPartySummary(livePartyCode);
      if (!alive) return;
      if (!summary.ok) {
        if (summary.status === 401 || summary.error === "unauthorized") {
          navigate(buildLoginReturnUrl(`${location.pathname}${location.search}`), { replace: true });
          return;
        }
        setState({
          status: "error",
          match: null,
          error: summary.message || "This Watch Party has ended.",
        });
        return;
      }

      const pt = summary.state?.title;
      const meta = parseLivePartyMeta(pt);
      const wantTitle = pt?.name || pt?.title || liveSlugHint.replace(/-/g, " ");
      const found = await findLiveMatchForParty({
        title: wantTitle,
        slug: meta?.liveSlug || liveSlugHint,
        liveKind: meta?.liveKind || liveKindHint,
      });
      if (!alive) return;

      if (!found?.sources?.length) {
        setState({
          status: "error",
          match: null,
          error: `Could not find an active live stream for "${wantTitle || "this match"}".`,
        });
        return;
      }

      setState({ status: "ready", match: found, error: "" });
    })();

    return () => { alive = false; };
  }, [livePartyCode, liveSlugHint, liveKindHint, attempt, location.pathname, location.search, navigate]);

  if (!livePartyCode) return null;

  if (state.status === "ready" && state.match) {
    return (
      <LiveViewer
        open
        title={state.match.title}
        sources={state.match.sources}
        poster={state.match.poster}
        streamType={state.match.liveType === "tv" ? "live_tv" : "live_sports"}
        section={state.match.section || "Live Sports"}
        matchContext={state.match.context || ""}
        initialPartyCode={livePartyCode}
        onClose={() => {
          setState({ status: "idle", match: null, error: "" });
          clearParams();
        }}
      />
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Live Watch Party"
      className="fixed inset-0 z-[2147482900] bg-black/90 flex items-center justify-center p-6 text-white"
    >
      <div className="w-full max-w-sm rounded-2xl bg-[#131622] border border-white/15 p-6 text-center space-y-4 shadow-2xl">
        {state.status === "error" ? (
          <>
            <p className="text-sm font-bold text-red-300">{state.error}</p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                data-tv-focus="true"
                onClick={() => setAttempt((a) => a + 1)}
                className="min-h-11 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-black text-xs font-bold inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-4 h-4" /> Retry
              </button>
              <button
                type="button"
                data-tv-focus="true"
                onClick={clearParams}
                className="min-h-11 px-4 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <X className="w-4 h-4" /> Close
              </button>
            </div>
          </>
        ) : (
          <div className="py-4 flex flex-col items-center gap-3">
            <Loader2 className="w-8 h-8 animate-spin text-amber-400" />
            <p className="text-sm font-bold">Opening Live Watch Party ({livePartyCode})…</p>
            <button
              type="button"
              data-tv-focus="true"
              onClick={clearParams}
              className="min-h-9 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-xs text-white/75"
            >
              Cancel
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
