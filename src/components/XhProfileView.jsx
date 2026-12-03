import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  Film,
  Frown,
  Loader2,
  Smartphone,
  Sparkles,
  User,
  Users,
} from "lucide-react";
import { LANDSCAPE_GRID, POSTER_GRID } from "../utils/posterGrid";
import { backendUrl } from "../utils/api";
import FastPosterImg, { prefetchPosterBatch } from "./FastPoster";
import XhVideoCard, { formatXhCount } from "./XhVideoCard";

export default function XhProfileView({ profileTarget, onBack, onPlay, onSwitchProfile }) {
  const [tab, setTab] = useState("videos");
  const [profile, setProfile] = useState(null);
  const [items, setItems] = useState([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [showBio, setShowBio] = useState(false);

  const loadPage = useCallback(
    async (nextTab, nextPage, append) => {
      if (!profileTarget?.url && !profileTarget?.name) return;
      if (append) setLoadingMore(true);
      else {
        setLoading(true);
        setError("");
      }

      try {
        const targetUrl = profileTarget.url || profileTarget.name;
        const qs = new URLSearchParams({
          url: targetUrl,
          kind: profileTarget.kind || profileTarget.type || "auto",
          tab: nextTab,
          page: String(nextPage),
        });
        const res = await fetch(`${backendUrl}/api/xh/profile?${qs.toString()}`, {
          signal: AbortSignal.timeout(45000),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw new Error(data.error || `HTTP ${res.status}`);
        }
        setProfile(data.profile);
        setPage(nextPage);
        setHasMore(Boolean(data.has_more));
        setItems((prev) => (append ? [...prev, ...(data.items || [])] : data.items || []));
        prefetchPosterBatch((data.items || []).map((it) => it.thumbnail), 18);
      } catch (err) {
        if (!append) setError(err.message || "Failed to load profile");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [profileTarget]
  );

  useEffect(() => {
    setTab("videos");
    setShowBio(false);
    setItems([]);
    loadPage("videos", 1, false);
  }, [profileTarget, loadPage]);

  const handleTabChange = (nextTab) => {
    if (nextTab === tab) return;
    setTab(nextTab);
    setItems([]);
    loadPage(nextTab, 1, false);
  };

  const infoEntries = profile?.info ? Object.entries(profile.info).filter(([, v]) => v) : [];

  return (
    <div className="space-y-6">
      {/* Top back bar */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/10 ring-1 ring-white/10 text-xs sm:text-sm font-semibold text-white transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>

        {(profile?.url || profileTarget?.url) && (
          <a
            href={profile?.url || profileTarget?.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/10 ring-1 ring-white/10 text-xs font-medium text-gray-300 hover:text-white transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            xHamster Page
          </a>
        )}
      </div>

      {/* Profile Header */}
      <div className="rounded-2xl bg-gradient-to-br from-white/[0.07] via-white/[0.04] to-rose-500/[0.06] ring-1 ring-white/10 p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center gap-5">
          <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-white/[0.06] ring-2 ring-white/15 overflow-hidden relative flex items-center justify-center shrink-0">
            <FastPosterImg
              src={profile?.avatar_url || profileTarget?.avatar}
              alt={profile?.name || profileTarget?.name || "Profile"}
              priority
              className="w-full h-full object-cover"
              fallback={<User className="w-10 h-10 text-gray-500" />}
            />
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-xl sm:text-2xl font-black text-white truncate">
                {profile?.name || profileTarget?.name || "Profile"}
              </h2>
              {(profile?.kind || profileTarget?.kind || profileTarget?.type) && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/30">
                  <Sparkles className="w-3 h-3" />
                  {profile?.kind || profileTarget?.kind || profileTarget?.type}
                </span>
              )}
            </div>

            {/* Stats */}
            <div className="flex flex-wrap items-center gap-3 mt-3 text-xs text-gray-300">
              {profile?.subscribers_count && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/30 ring-1 ring-white/10">
                  <Users className="w-3.5 h-3.5 text-rose-400" />
                  <strong className="text-white">{formatXhCount(profile.subscribers_count)}</strong> Subscribers
                </span>
              )}
              {profile?.videos_count && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/30 ring-1 ring-white/10">
                  <Film className="w-3.5 h-3.5 text-sky-400" />
                  <strong className="text-white">{formatXhCount(profile.videos_count)}</strong> Videos
                </span>
              )}
              {profile?.total_views_count && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/30 ring-1 ring-white/10">
                  <Eye className="w-3.5 h-3.5 text-emerald-400" />
                  <strong className="text-white">{formatXhCount(profile.total_views_count)}</strong> Views
                </span>
              )}
            </div>

            {infoEntries.length > 0 && (
              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => setShowBio((b) => !b)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-300 hover:text-white transition-colors"
                >
                  {showBio ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  {showBio ? "Hide Profile Details" : `About & Profile Details (${infoEntries.length})`}
                </button>
              </div>
            )}
          </div>
        </div>

        {showBio && infoEntries.length > 0 && (
          <div className="mt-4 pt-4 border-t border-white/10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {infoEntries.map(([k, v]) => (
              <div key={k} className="rounded-xl bg-black/30 ring-1 ring-white/10 px-3 py-2 text-xs">
                <span className="text-gray-400 font-semibold">{k.replace(/:$/, "")}: </span>
                <span className="text-white/90 break-words">{v}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Videos / Shorts Tabs */}
      <div className="flex items-center gap-2 border-b border-white/10 pb-3">
        <button
          type="button"
          onClick={() => handleTabChange("videos")}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors ${
            tab === "videos"
              ? "bg-white text-black"
              : "bg-white/[0.05] text-gray-300 hover:bg-white/10 ring-1 ring-white/10"
          }`}
        >
          <Film className="w-4 h-4" />
          Videos
        </button>
        <button
          type="button"
          onClick={() => handleTabChange("shorts")}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors ${
            tab === "shorts"
              ? "bg-white text-black"
              : "bg-white/[0.05] text-gray-300 hover:bg-white/10 ring-1 ring-white/10"
          }`}
        >
          <Smartphone className="w-4 h-4" />
          Shorts / Moments
        </button>
      </div>

      {/* Content */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-20 text-gray-400">
          <Loader2 className="w-8 h-8 animate-spin mb-3 text-white/75" />
          <p className="text-sm font-medium">Loading {tab}...</p>
        </div>
      ) : error ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <AlertCircle className="w-9 h-9 text-red-500/80 mb-3" />
          <p className="text-sm text-gray-300 mb-4">{error}</p>
          <button
            type="button"
            onClick={() => loadPage(tab, 1, false)}
            className="px-4 py-2 rounded-xl bg-white text-black text-xs font-bold hover:bg-gray-200 transition-colors"
          >
            Retry
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-gray-500">
          <Frown className="w-9 h-9 mb-3 opacity-60" />
          <p className="text-sm">No {tab === "shorts" ? "shorts" : "videos"} available for this profile.</p>
        </div>
      ) : (
        <>
          <div className={tab === "shorts" ? POSTER_GRID : LANDSCAPE_GRID}>
            {items.map((item, idx) => (
              <XhVideoCard
                key={`${item.id}-${item.url}`}
                item={item}
                portrait={tab === "shorts"}
                priority={idx < 12}
                onPlay={onPlay}
                onOpenProfile={onSwitchProfile}
              />
            ))}
          </div>

          {hasMore && (
            <div className="pt-4 flex justify-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => loadPage(tab, page + 1, true)}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 ring-1 ring-white/15 text-sm font-semibold text-white transition-colors disabled:opacity-50"
              >
                {loadingMore && <Loader2 className="w-4 h-4 animate-spin" />}
                Load More {tab === "shorts" ? "Shorts" : "Videos"}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
