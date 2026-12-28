import React, { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";
import { Database, Loader2, Pin, RefreshCw, Search, Trash2, Copy, Compass } from "lucide-react";
import AdminLayout from "../components/AdminLayout";
import { supabase } from "../utils/supabaseClient";
import { backendUrl } from "../utils/api";

async function authHeaders() {
  const { data } = await supabase.auth.getSession().catch(() => ({ data: null }));
  const token = data?.session?.access_token || (() => { try { return localStorage.getItem("token") || ""; } catch { return ""; } })();
  return { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) };
}

const STATUS_BADGE = {
  ok: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  pinned: "bg-blue-500/15 text-blue-300 border-blue-500/30",
  stale: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  negative: "bg-red-500/15 text-red-300 border-red-500/30",
};

const Input = "w-full px-3 py-2 rounded-lg bg-gray-900 border border-gray-700 text-white text-sm placeholder-gray-500 focus:outline-none focus:border-red-500";

export default function AdminProviderMappings() {
  const [items, setItems] = useState([]);
  const [counts, setCounts] = useState({ total: 0, ok: 0, pinned: 0, stale: 0, negative: 0 });
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [provider, setProvider] = useState("");
  const [status, setStatus] = useState("");
  const [busyId, setBusyId] = useState("");

  // Pin / Override form
  const [form, setForm] = useState({
    provider: "moviebox",
    type: "movie",
    tmdbId: "",
    matchedTitle: "",
    matchedYear: "",
    subjectId: "",
    detailPath: "",
    dubs: [],
    movieId: "",
    seasonMovieIds: {},
    imdbId: "",
    watchPath: "",
  });
  const [savingPin, setSavingPin] = useState(false);
  const [refetchForm, setRefetchForm] = useState({ tmdbId: "", title: "", type: "movie", provider: "" });
  const [refetchingTitle, setRefetchingTitle] = useState(false);
  const [syncingLatest, setSyncingLatest] = useState("");

  // Upstream ID Lookup (MoviBox subjectId/detailPath & Castle movieId)
  const [lookupForm, setLookupForm] = useState({ q: "", tmdbId: "", type: "movie", provider: "all" });
  const [lookingUp, setLookingUp] = useState(false);
  const [lookupResult, setLookupResult] = useState(null);
  const [pinningCand, setPinningCand] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (q.trim()) qs.set("q", q.trim());
      if (provider) qs.set("provider", provider);
      if (status) qs.set("status", status);
      const r = await fetch(`${backendUrl}/api/provider-mappings?${qs}`, { headers: await authHeaders() });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) throw new Error(d.message || `Failed (${r.status})`);
      setItems(d.items || []);
      if (d.counts) setCounts(d.counts);
    } catch (e) { toast.error(e.message); }
    setLoading(false);
  }, [q, provider, status]);

  const syncLatestProvider = async (prov) => {
    setSyncingLatest(prov);
    try {
      const r = await fetch(`${backendUrl}/api/provider-mappings/${prov}/sync-latest`, {
        method: "POST",
        headers: await authHeaders(),
        body: JSON.stringify({ pages: 2, warmLimit: 20 }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) throw new Error(d.message || `Sync failed (${r.status})`);
      toast.success(d.message || `${prov} latest synced`);
      load();
    } catch (e) { toast.error(e.message); }
    setSyncingLatest("");
  };

  useEffect(() => { load(); }, [load]);

  const pinMapping = async (e) => {
    e.preventDefault();
    setSavingPin(true);
    try {
      const r = await fetch(`${backendUrl}/api/provider-mappings/pin`, {
        method: "PUT",
        headers: await authHeaders(),
        body: JSON.stringify(form),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) throw new Error(d.message || `Pin failed (${r.status})`);
      toast.success("Mapping pinned");
      setForm({ provider: form.provider, type: form.type, tmdbId: "", matchedTitle: "", matchedYear: "", subjectId: "", detailPath: "", dubs: [], movieId: "", seasonMovieIds: {}, imdbId: "", watchPath: "" });
      load();
    } catch (err) { toast.error(err.message); }
    setSavingPin(false);
  };

  const refetchRow = async (id) => {
    setBusyId(id);
    try {
      const r = await fetch(`${backendUrl}/api/provider-mappings/${id}/refetch`, {
        method: "POST",
        headers: await authHeaders(),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) throw new Error(d.message || `Refetch failed (${r.status})`);
      toast.success(d.message || "Refetched completely");
      load();
    } catch (err) { toast.error(err.message); }
    setBusyId("");
  };

  const refetchByTitle = async (e) => {
    e.preventDefault();
    if (!refetchForm.tmdbId.trim() && !refetchForm.title.trim()) {
      return toast.error("Enter TMDB ID or Title first");
    }
    setRefetchingTitle(true);
    try {
      const r = await fetch(`${backendUrl}/api/provider-mappings/refetch-title`, {
        method: "POST",
        headers: await authHeaders(),
        body: JSON.stringify(refetchForm),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) throw new Error(d.message || `Refetch failed (${r.status})`);
      toast.success(d.message || "Refetched completely");
      setRefetchForm({ tmdbId: "", title: "", type: refetchForm.type, provider: refetchForm.provider });
      load();
    } catch (err) { toast.error(err.message); }
    setRefetchingTitle(false);
  };

  const remove = async (id) => {
    setBusyId(id);
    try {
      const r = await fetch(`${backendUrl}/api/provider-mappings/${id}`, {
        method: "DELETE",
        headers: await authHeaders(),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) throw new Error(d.message || `Delete failed (${r.status})`);
      toast.success("Mapping deleted");
      load();
    } catch (err) { toast.error(err.message); }
    setBusyId("");
  };

  const copyText = async (text, label = "Copied") => {
    try { await navigator.clipboard.writeText(String(text)); toast.success(`${label}: ${text}`); }
    catch { toast.info(String(text)); }
  };

  const runLookup = async (e) => {
    e.preventDefault();
    if (!lookupForm.q.trim() && !lookupForm.tmdbId.trim()) {
      return toast.error("Enter a title name or TMDB ID to search");
    }
    setLookingUp(true);
    setLookupResult(null);
    try {
      const qs = new URLSearchParams({ type: lookupForm.type, provider: lookupForm.provider });
      if (lookupForm.q.trim()) qs.set("q", lookupForm.q.trim());
      if (lookupForm.tmdbId.trim()) qs.set("tmdbId", lookupForm.tmdbId.trim());
      const r = await fetch(`${backendUrl}/api/provider-mappings/lookup?${qs}`, { headers: await authHeaders() });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) throw new Error(d.message || `Lookup failed (${r.status})`);
      setLookupResult(d);
    } catch (err) { toast.error(err.message); }
    setLookingUp(false);
  };

  const applyCandidateToPin = (candProvider, cand) => {
    setForm({
      provider: candProvider,
      type: cand.type === "tv" ? "tv" : (lookupResult?.type || lookupForm.type),
      tmdbId: lookupForm.tmdbId.trim() || (cand.tmdbId ? String(cand.tmdbId) : "") || form.tmdbId || "",
      matchedTitle: cand.title || lookupResult?.query || "",
      matchedYear: cand.year ? String(cand.year) : "",
      subjectId: candProvider === "moviebox" ? (cand.subjectId || "") : "",
      detailPath: candProvider === "moviebox" ? (cand.detailPath || "") : "",
      dubs: candProvider === "moviebox" ? (cand.dubs || []) : [],
      movieId: candProvider === "castle" ? (cand.movieId || "") : "",
      seasonMovieIds: candProvider === "castle" ? (cand.seasonMovieIds || {}) : {},
      imdbId: candProvider === "hdplay4u" ? (cand.imdbId || "") : "",
      watchPath: candProvider === "hdplay4u" ? (cand.watchPath || "") : "",
    });
    toast.info("Filled Pin form below — verify TMDB ID and click Save");
  };

  const pinCandidateDirect = async (candProvider, cand) => {
    const tmdb = lookupForm.tmdbId.trim() || (cand.tmdbId ? String(cand.tmdbId) : "") || form.tmdbId.trim();
    if (!tmdb) {
      applyCandidateToPin(candProvider, cand);
      return toast.warn("Enter the target TMDB ID first, then click Save pinned override");
    }
    const key = `${candProvider}:${cand.subjectId || cand.movieId || cand.imdbId || cand.watchPath}`;
    setPinningCand(key);
    try {
      const providerFields = candProvider === "moviebox"
        ? { subjectId: cand.subjectId, detailPath: cand.detailPath, dubs: cand.dubs || [] }
        : candProvider === "hdplay4u"
          ? { imdbId: cand.imdbId || "", watchPath: cand.watchPath || "", languages: cand.languages || [], qualities: cand.qualities || [] }
          : { movieId: cand.movieId, seasonMovieIds: cand.seasonMovieIds || {} };
      const body = {
        provider: candProvider,
        type: cand.type === "tv" ? "tv" : lookupForm.type,
        tmdbId: tmdb,
        matchedTitle: cand.title || lookupResult?.query || "",
        matchedYear: cand.year || "",
        ...providerFields,
      };
      const r = await fetch(`${backendUrl}/api/provider-mappings/pin`, {
        method: "PUT",
        headers: await authHeaders(),
        body: JSON.stringify(body),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.success) throw new Error(d.message || `Pin failed (${r.status})`);
      toast.success(`Pinned ${candProvider} → TMDB ${tmdb}`);
      load();
    } catch (err) { toast.error(err.message); }
    setPinningCand("");
  };

  const prefillPin = (it) => {
    setForm({
      provider: it.provider,
      type: it.type,
      tmdbId: it.tmdbId ? String(it.tmdbId) : "",
      matchedTitle: it.matchedTitle || "",
      matchedYear: it.matchedYear ? String(it.matchedYear) : "",
      subjectId: it.keys?.subjectId || "",
      detailPath: it.keys?.detailPath || "",
      dubs: it.keys?.dubs || [],
      movieId: it.keys?.movieId || "",
      seasonMovieIds: it.keys?.seasonMovieIds || {},
      imdbId: it.keys?.imdbId || "",
      watchPath: it.keys?.watchPath || "",
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <AdminLayout>
      <div className="max-w-4xl mx-auto p-4 sm:p-6 space-y-6 text-white">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-black flex items-center gap-2">
              <Database className="w-6 h-6 text-red-500" /> Source ID Mappings
            </h1>
            <p className="text-sm text-gray-400 mt-1">
              Cached MoviBox, Castle &amp; HDPlay4u title IDs stored in MongoDB for instant AnchorHD recovery without re-searching.
              Pin custom overrides here instead of editing code.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => syncLatestProvider("moviebox")}
              disabled={Boolean(syncingLatest)}
              className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-bold text-white disabled:opacity-50"
            >
              {syncingLatest === "moviebox" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Pin className="w-3.5 h-3.5" />}
              {syncingLatest === "moviebox" ? "Syncing MoviBox…" : "Sync MoviBox Latest"}
            </button>
            <button
              type="button"
              onClick={() => syncLatestProvider("hdplay4u")}
              disabled={Boolean(syncingLatest)}
              className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-xs font-bold text-white disabled:opacity-50"
            >
              {syncingLatest === "hdplay4u" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Pin className="w-3.5 h-3.5" />}
              {syncingLatest === "hdplay4u" ? "Syncing HDPlay4u…" : "Sync HDPlay4u Latest"}
            </button>
          </div>
        </div>

        {/* Summary pills */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {[
            { label: "Total", val: counts.total, cls: "border-gray-700 bg-gray-800/50 text-white" },
            { label: "Healthy", val: counts.ok, cls: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300" },
            { label: "Pinned", val: counts.pinned, cls: "border-blue-500/30 bg-blue-500/10 text-blue-300" },
            { label: "Stale", val: counts.stale, cls: "border-amber-500/30 bg-amber-500/10 text-amber-300" },
            { label: "Not Found", val: counts.negative, cls: "border-red-500/30 bg-red-500/10 text-red-300" },
          ].map((c) => (
            <div key={c.label} className={`rounded-xl border px-3 py-2.5 ${c.cls}`}>
              <p className="text-[11px] uppercase tracking-wider opacity-75">{c.label}</p>
              <p className="text-xl font-black">{c.val}</p>
            </div>
          ))}
        </div>

        {/* Find MoviBox subjectId / Castle movieId by TMDB ID or Name */}
        <div className="rounded-xl border border-violet-500/30 bg-violet-500/5 p-4 space-y-3">
          <div>
            <p className="font-bold text-sm flex items-center gap-2 text-violet-300">
              <Compass className="w-4 h-4" /> Find MoviBox, Castle &amp; HDPlay4u IDs
            </p>
            <p className="text-xs text-gray-400 mt-0.5">
              Search upstream by title or TMDB ID to inspect exact matches, copy IDs, or pin the right match to fix wrong titles.
            </p>
          </div>
          <form onSubmit={runLookup} className="grid grid-cols-1 sm:grid-cols-5 gap-2">
            <input value={lookupForm.q} onChange={(e) => setLookupForm({ ...lookupForm, q: e.target.value })}
              placeholder="Movie / Series name…" className={Input} />
            <input value={lookupForm.tmdbId} onChange={(e) => setLookupForm({ ...lookupForm, tmdbId: e.target.value })}
              placeholder="TMDB ID (for lookup / pin)" className={Input} />
            <select value={lookupForm.type} onChange={(e) => setLookupForm({ ...lookupForm, type: e.target.value })} className={Input}>
              <option value="movie">Movie</option>
              <option value="tv">TV Series</option>
            </select>
            <select value={lookupForm.provider} onChange={(e) => setLookupForm({ ...lookupForm, provider: e.target.value })} className={Input}>
              <option value="all">All (MoviBox + Castle + HDPlay4u)</option>
              <option value="moviebox">MoviBox only</option>
              <option value="castle">Castle only</option>
              <option value="hdplay4u">HDPlay4u only</option>
            </select>
            <button type="submit" disabled={lookingUp}
              className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 font-bold text-sm disabled:opacity-50">
              {lookingUp ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              {lookingUp ? "Searching…" : "Find IDs"}
            </button>
          </form>

          {lookupResult && (
            <div className="space-y-3 pt-2 border-t border-violet-500/20">
              <p className="text-xs text-gray-300">
                Searched for <span className="font-bold text-white">&ldquo;{lookupResult.query}&rdquo;</span>
                {lookupResult.tmdbId ? ` (TMDB ${lookupResult.tmdbId}${lookupResult.year ? `, ${lookupResult.year}` : ""})` : ""}
              </p>

              {(lookupForm.provider === "all" || lookupForm.provider === "moviebox") && (
                <div className="space-y-1.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-gray-400">
                    MoviBox matches ({lookupResult.moviebox?.length || 0})
                    {lookupResult.movieboxError ? <span className="text-red-400 normal-case ml-2">({lookupResult.movieboxError})</span> : null}
                  </p>
                  {lookupResult.moviebox?.length ? (
                    <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                      {lookupResult.moviebox.map((c) => {
                        const k = `moviebox:${c.subjectId}`;
                        return (
                          <div key={k} className="rounded-lg border border-gray-800 bg-gray-900/80 p-2.5 flex flex-wrap items-center gap-2">
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-semibold truncate">
                                {c.title} {c.year ? `(${c.year})` : ""} <span className="text-xs text-gray-400">· {c.type}</span>
                              </p>
                              <p className="text-[11px] text-gray-400 break-all">
                                subjectId: <span className="text-gray-200">{c.subjectId}</span> · detailPath: <span className="text-gray-200">{c.detailPath}</span>
                              </p>
                              {Array.isArray(c.dubs) && c.dubs.length > 0 && (
                                <p className="text-[11px] text-emerald-300/90 mt-0.5 break-all">
                                  {c.dubs.length} dub(s):{" "}
                                  {c.dubs.map((d) => `${d.language || "Original"}${d.original ? " (orig)" : ""} [${d.subjectId}]`).join(" · ")}
                                </p>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button type="button" onClick={() => copyText(c.subjectId, "subjectId")}
                                className="px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-xs text-gray-300 flex items-center gap-1">
                                <Copy className="w-3 h-3" /> ID
                              </button>
                              <button type="button" onClick={() => applyCandidateToPin("moviebox", c)}
                                className="px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-xs text-blue-300">
                                Fill
                              </button>
                              <button type="button" onClick={() => pinCandidateDirect("moviebox", c)} disabled={pinningCand === k}
                                className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-xs font-bold text-white flex items-center gap-1 disabled:opacity-50">
                                {pinningCand === k ? <Loader2 className="w-3 h-3 animate-spin" /> : <Pin className="w-3 h-3" />} Pin
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : <p className="text-xs text-gray-500">No MoviBox hits.</p>}
                </div>
              )}

              {(lookupForm.provider === "all" || lookupForm.provider === "castle") && (
                <div className="space-y-1.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-gray-400">
                    Castle matches ({lookupResult.castle?.length || 0})
                    {lookupResult.castleError ? <span className="text-red-400 normal-case ml-2">({lookupResult.castleError})</span> : null}
                  </p>
                  {lookupResult.castle?.length ? (
                    <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                      {lookupResult.castle.map((c) => {
                        const k = `castle:${c.movieId}`;
                        return (
                          <div key={k} className="rounded-lg border border-gray-800 bg-gray-900/80 p-2.5 flex flex-wrap items-center gap-2">
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-semibold truncate">
                                {c.title} {c.year ? `(${c.year})` : ""} <span className="text-xs text-gray-400">· {c.type}</span>
                              </p>
                              <p className="text-[11px] text-gray-400 break-all">
                                movieId: <span className="text-gray-200">{c.movieId}</span>
                                {Object.keys(c.seasonMovieIds || {}).length > 0 && ` · ${Object.keys(c.seasonMovieIds).length} season(s)`}
                              </p>
                              {Array.isArray(c.languages) && c.languages.length > 0 && (
                                <p className="text-[11px] text-emerald-300/90 mt-0.5 break-all">
                                  Languages: {c.languages.join(", ")}
                                </p>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button type="button" onClick={() => copyText(c.movieId, "movieId")}
                                className="px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-xs text-gray-300 flex items-center gap-1">
                                <Copy className="w-3 h-3" /> ID
                              </button>
                              <button type="button" onClick={() => applyCandidateToPin("castle", c)}
                                className="px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-xs text-blue-300">
                                Fill
                              </button>
                              <button type="button" onClick={() => pinCandidateDirect("castle", c)} disabled={pinningCand === k}
                                className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-xs font-bold text-white flex items-center gap-1 disabled:opacity-50">
                                {pinningCand === k ? <Loader2 className="w-3 h-3 animate-spin" /> : <Pin className="w-3 h-3" />} Pin
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : <p className="text-xs text-gray-500">No Castle hits.</p>}
                </div>
              )}

              {(lookupForm.provider === "all" || lookupForm.provider === "hdplay4u") && (
                <div className="space-y-1.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-gray-400">
                    HDPlay4u matches ({lookupResult.hdplay4u?.length || 0})
                    {lookupResult.hdplay4uError ? <span className="text-red-400 normal-case ml-2">({lookupResult.hdplay4uError})</span> : null}
                  </p>
                  {lookupResult.hdplay4u?.length ? (
                    <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                      {lookupResult.hdplay4u.map((c) => {
                        const k = `hdplay4u:${c.imdbId || c.watchPath}`;
                        return (
                          <div key={k} className="rounded-lg border border-gray-800 bg-gray-900/80 p-2.5 flex flex-wrap items-center gap-2">
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-semibold truncate">
                                {c.title} {c.year ? `(${c.year})` : ""} <span className="text-xs text-gray-400">· {c.type}</span>
                              </p>
                              <p className="text-[11px] text-gray-400 break-all">
                                imdbId: <span className="text-gray-200">{c.imdbId || "–"}</span> · path: <span className="text-gray-200">{c.watchPath}</span>
                              </p>
                              {(c.languages?.length > 0 || c.qualities?.length > 0) && (
                                <p className="text-[11px] text-emerald-300/90 mt-0.5 break-all">
                                  {c.languages?.length ? `Langs: ${c.languages.join(", ")}` : ""}
                                  {c.languages?.length && c.qualities?.length ? " · " : ""}
                                  {c.qualities?.length ? `Qualities: ${c.qualities.join(", ")}` : ""}
                                </p>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button type="button" onClick={() => copyText(c.imdbId || c.watchPath, c.imdbId ? "imdbId" : "watchPath")}
                                className="px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-xs text-gray-300 flex items-center gap-1">
                                <Copy className="w-3 h-3" /> ID
                              </button>
                              <button type="button" onClick={() => applyCandidateToPin("hdplay4u", c)}
                                className="px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-xs text-blue-300">
                                Fill
                              </button>
                              <button type="button" onClick={() => pinCandidateDirect("hdplay4u", c)} disabled={pinningCand === k}
                                className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-xs font-bold text-white flex items-center gap-1 disabled:opacity-50">
                                {pinningCand === k ? <Loader2 className="w-3 h-3 animate-spin" /> : <Pin className="w-3 h-3" />} Pin
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : <p className="text-xs text-gray-500">No HDPlay4u hits.</p>}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Full Refetch by TMDB ID / Title (when PreDVD -> HD or new languages are added) */}
        <form onSubmit={refetchByTitle} className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 space-y-3">
          <div>
            <p className="font-bold text-sm flex items-center gap-2 text-emerald-300">
              <RefreshCw className="w-4 h-4" /> Full Refetch (PreDVD → HD / New Languages)
            </p>
            <p className="text-xs text-gray-400 mt-0.5">
              Clears all MoviBox, Castle &amp; HDPlay4u caches for a title and pulls fresh IDs, newly added languages, and HD streams.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
            <input value={refetchForm.tmdbId} onChange={(e) => setRefetchForm({ ...refetchForm, tmdbId: e.target.value })}
              placeholder="TMDB ID (e.g. 12345)" className={Input} />
            <input value={refetchForm.title} onChange={(e) => setRefetchForm({ ...refetchForm, title: e.target.value })}
              placeholder="or Title" className={Input} />
            <select value={refetchForm.type} onChange={(e) => setRefetchForm({ ...refetchForm, type: e.target.value })} className={Input}>
              <option value="movie">Movie</option>
              <option value="tv">TV Series</option>
            </select>
            <select value={refetchForm.provider} onChange={(e) => setRefetchForm({ ...refetchForm, provider: e.target.value })} className={Input}>
              <option value="">All (MoviBox + Castle + HDPlay4u)</option>
              <option value="moviebox">MoviBox only</option>
              <option value="castle">Castle only</option>
              <option value="hdplay4u">HDPlay4u only</option>
            </select>
            <button type="submit" disabled={refetchingTitle}
              className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 font-bold text-sm disabled:opacity-50">
              {refetchingTitle ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
              {refetchingTitle ? "Refetching…" : "Refetch"}
            </button>
          </div>
        </form>

        {/* Pin / Override Form */}
        <form onSubmit={pinMapping} className="rounded-xl border border-gray-700 bg-gray-800/40 p-4 space-y-3">
          <p className="font-bold text-sm flex items-center gap-2">
            <Pin className="w-4 h-4 text-blue-400" /> Pin / Override Source ID
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <select value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })} className={Input}>
              <option value="moviebox">MoviBox</option>
              <option value="castle">Castle</option>
              <option value="hdplay4u">HDPlay4u</option>
            </select>
            <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className={Input}>
              <option value="movie">Movie</option>
              <option value="tv">TV Series</option>
            </select>
            <input value={form.tmdbId} onChange={(e) => setForm({ ...form, tmdbId: e.target.value })}
              placeholder="TMDB ID (e.g. 334412)" className={Input} />
            <input value={form.matchedTitle} onChange={(e) => setForm({ ...form, matchedTitle: e.target.value })}
              placeholder="Title (optional)" className={Input} />
          </div>

          {form.provider === "moviebox" ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input value={form.subjectId} onChange={(e) => setForm({ ...form, subjectId: e.target.value })}
                placeholder="MoviBox subjectId (e.g. 8618161652330021112)" className={Input} required />
              <input value={form.detailPath} onChange={(e) => setForm({ ...form, detailPath: e.target.value })}
                placeholder="MoviBox detailPath (e.g. student-of-the-year-3-Ol6BuNQgDga)" className={Input} required />
            </div>
          ) : form.provider === "hdplay4u" ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input value={form.imdbId} onChange={(e) => setForm({ ...form, imdbId: e.target.value })}
                placeholder="IMDb ID (e.g. tt38192494)" className={Input} />
              <input value={form.watchPath} onChange={(e) => setForm({ ...form, watchPath: e.target.value })}
                placeholder="Watch path (optional, e.g. /watch/tt38192494)" className={Input} />
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input value={form.movieId} onChange={(e) => setForm({ ...form, movieId: e.target.value })}
                placeholder="Castle movieId (17-digit ID)" className={Input} required />
              <input value={form.matchedYear} onChange={(e) => setForm({ ...form, matchedYear: e.target.value })}
                placeholder="Year (optional)" className={Input} />
            </div>
          )}

          <button type="submit" disabled={savingPin}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 font-bold text-sm disabled:opacity-50">
            {savingPin ? <Loader2 className="w-4 h-4 animate-spin" /> : <Pin className="w-4 h-4" />} Save pinned override
          </button>
        </form>

        {/* Search & Filter */}
        <div className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-2.5" />
            <input value={q} onChange={(e) => setQ(e.target.value)}
              placeholder="Search title or TMDB ID…" className={`${Input} pl-9`} />
          </div>
          <select value={provider} onChange={(e) => setProvider(e.target.value)} className={`${Input} !w-auto`}>
            <option value="">All providers</option>
            <option value="moviebox">MoviBox</option>
            <option value="castle">Castle</option>
            <option value="hdplay4u">HDPlay4u</option>
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className={`${Input} !w-auto`}>
            <option value="">All statuses</option>
            <option value="ok">Healthy (ok)</option>
            <option value="pinned">Pinned</option>
            <option value="stale">Stale</option>
            <option value="negative">Not found</option>
          </select>
          <button type="button" onClick={load} className="px-3 py-2 rounded-lg bg-gray-800 hover:bg-gray-700 text-sm font-semibold">
            Refresh
          </button>
        </div>

        {/* List */}
        {loading ? (
          <p className="text-sm text-gray-400 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Loading…</p>
        ) : items.length === 0 ? (
          <p className="text-sm text-gray-500">No mappings match your filter yet.</p>
        ) : (
          <div className="space-y-2">
            {items.map((it) => (
              <div key={it._id} className="rounded-xl border border-gray-800 bg-gray-900/60 p-3.5 flex flex-wrap items-center gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold uppercase px-2 py-0.5 rounded bg-gray-800 text-gray-200">{it.provider}</span>
                    <span className="text-xs px-2 py-0.5 rounded bg-gray-800 text-gray-400">{it.type}</span>
                    <span className={`text-xs px-2 py-0.5 rounded border ${STATUS_BADGE[it.status] || STATUS_BADGE.ok}`}>
                      {it.status}
                    </span>
                    <p className="font-bold text-sm truncate">
                      {it.matchedTitle || it.lookupKey} {it.matchedYear ? `(${it.matchedYear})` : ""}
                    </p>
                  </div>
                  <p className="text-xs text-gray-400 mt-1 break-all">
                    {it.tmdbId ? `TMDB ${it.tmdbId} · ` : ""}
                    {it.provider === "moviebox"
                      ? `subjectId: ${it.keys?.subjectId || "–"} · dubs: ${it.keys?.dubs?.length || 0}${it.keys?.dubs?.length ? ` (${it.keys.dubs.map((d) => d.language || d.code || "Orig").join(", ")})` : ""}`
                      : it.provider === "hdplay4u"
                        ? `imdbId: ${it.keys?.imdbId || "–"} · path: ${it.keys?.watchPath || "–"}${it.keys?.seasons?.length ? ` · seasons: ${it.keys.seasons.join(", ")}` : ""}${it.keys?.languages?.length ? ` · langs: ${it.keys.languages.join(", ")}` : ""}${it.keys?.qualities?.length ? ` · qualities: ${it.keys.qualities.join(", ")}` : ""}`
                        : `movieId: ${it.keys?.movieId || "–"} · seasons: ${Object.keys(it.keys?.seasonMovieIds || {}).length}`}
                    {it.lastError ? ` · err: ${it.lastError}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button type="button" onClick={() => refetchRow(it._id)} disabled={busyId === it._id}
                    title="Clear all caches and refetch fresh IDs, languages & HD streams"
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/30 text-emerald-300 text-xs font-bold disabled:opacity-40">
                    {busyId === it._id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                    {busyId === it._id ? "Refetching…" : "Refetch"}
                  </button>
                  <button type="button" onClick={() => copyText(
                    it.provider === "moviebox" ? (it.keys?.subjectId || "")
                      : it.provider === "hdplay4u" ? (it.keys?.imdbId || it.keys?.watchPath || "")
                      : (it.keys?.movieId || ""),
                    it.provider === "moviebox" ? "subjectId" : it.provider === "hdplay4u" ? "imdbId" : "movieId"
                  )}
                    title="Copy source ID"
                    className="p-2 rounded-lg hover:bg-gray-800 text-gray-300"><Copy className="w-4 h-4" /></button>
                  <button type="button" onClick={() => prefillPin(it)} title="Pin / edit IDs"
                    className="p-2 rounded-lg hover:bg-gray-800 text-blue-300"><Pin className="w-4 h-4" /></button>
                  <button type="button" onClick={() => remove(it._id)} disabled={busyId === it._id} title="Delete mapping"
                    className="p-2 rounded-lg hover:bg-gray-800 text-red-400 disabled:opacity-40"><Trash2 className="w-4 h-4" /></button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </AdminLayout>
  );
}
