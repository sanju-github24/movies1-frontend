import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "react-toastify";
import { confirmDialog } from "../utils/confirmDialog";
import {
  Image as ImageIcon,
  RefreshCw,
  Copy,
  Check,
  Plus,
  Trash2,
  Loader2,
  ChevronDown,
  ChevronUp,
  Smartphone,
  Monitor,
} from "lucide-react";
import { supabase } from "../utils/supabaseClient";
import { backendUrl } from "../utils/api";

async function adminHeaders() {
  const { data } = await supabase.auth.getSession().catch(() => ({ data: null }));
  const token =
    data?.session?.access_token ||
    (() => {
      try {
        return localStorage.getItem("token") || "";
      } catch {
        return "";
      }
    })();
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

function relativeTime(ts) {
  if (!ts) return "";
  const mins = Math.max(0, Math.round((Date.now() - ts) / 60_000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ${mins % 60}m ago`;
}

const SYNC_CMD = "cd /Users/sanjays/authentication/movies1-backend && npm run sync-hotstar-sports";

/**
 * Admin widget for Hotstar live sports cover & mobile posters (/api/hotstar-sports).
 * - compact: pill button for AdminDashboard header showing active count & linking to /admin/live-now.
 * - default: full panel for AdminLiveNow with refresh, CLI copy, add/merge poster, raw JSON import & delete.
 */
export default function HotstarPostersPanel({ compact = false }) {
  const [items, setItems] = useState([]);
  const [meta, setMeta] = useState({ ok: false, source: "", fetchedAt: 0, error: "" });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [copied, setCopied] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [showJson, setShowJson] = useState(false);
  const [form, setForm] = useState({ title: "", coverPoster: "", mobilePoster: "" });
  const [rawJson, setRawJson] = useState("");

  const load = useCallback(async (fresh = false) => {
    setBusy(fresh ? "refresh" : "load");
    try {
      const url = `${backendUrl}/api/hotstar-sports${fresh ? "?fresh=1" : ""}`;
      const res = await fetch(url);
      const body = await res.json().catch(() => ({}));
      setItems(Array.isArray(body?.items) ? body.items : []);
      setMeta({
        ok: Boolean(body?.ok),
        source: body?.source || "",
        fetchedAt: Number(body?.fetchedAt || 0),
        error: body?.error || "",
      });
      if (fresh) {
        if (body?.ok && body?.items?.length) toast.success(`Loaded ${body.items.length} sports poster(s)`);
        else if (body?.error) toast.info(`Server reported: ${body.error} (use Sync or Add below)`);
      }
    } catch (e) {
      if (fresh) toast.error(e?.message || "Failed to check sports posters");
    } finally {
      setLoading(false);
      setBusy("");
    }
  }, []);

  useEffect(() => {
    load(false);
  }, [load]);

  const copySyncCmd = async () => {
    try {
      await navigator.clipboard.writeText(SYNC_CMD);
      setCopied(true);
      toast.success("Copied sync command");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.info(SYNC_CMD);
    }
  };

  const addPoster = async (e) => {
    e.preventDefault();
    if (!form.title.trim() || (!form.coverPoster.trim() && !form.mobilePoster.trim())) {
      toast.error("Enter match title and at least one https poster URL");
      return;
    }
    setBusy("add");
    try {
      const res = await fetch(`${backendUrl}/api/hotstar-sports`, {
        method: "POST",
        headers: await adminHeaders(),
        body: JSON.stringify({
          merge: true,
          items: [
            {
              title: form.title.trim(),
              coverPoster: form.coverPoster.trim() || form.mobilePoster.trim(),
              mobilePoster: form.mobilePoster.trim() || form.coverPoster.trim(),
              cardPoster: form.coverPoster.trim() || form.mobilePoster.trim(),
            },
          ],
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body?.ok) throw new Error(body?.error || body?.message || `HTTP ${res.status}`);
      setForm({ title: "", coverPoster: "", mobilePoster: "" });
      setShowAdd(false);
      setItems(body.items || []);
      setMeta({ ok: true, source: "sync", fetchedAt: body.fetchedAt || Date.now(), error: "" });
      toast.success("Sports poster saved");
    } catch (err) {
      toast.error(err?.message || "Failed to save poster");
    } finally {
      setBusy("");
    }
  };

  const importJson = async (e) => {
    e.preventDefault();
    let parsed;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      toast.error("Invalid JSON");
      return;
    }
    const payload = Array.isArray(parsed) ? { items: parsed } : parsed;
    setBusy("json");
    try {
      const res = await fetch(`${backendUrl}/api/hotstar-sports`, {
        method: "POST",
        headers: await adminHeaders(),
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body?.ok) throw new Error(body?.error || body?.message || `HTTP ${res.status}`);
      setRawJson("");
      setShowJson(false);
      setItems(body.items || []);
      setMeta({ ok: true, source: "sync", fetchedAt: body.fetchedAt || Date.now(), error: "" });
      toast.success(`Imported ${body.count} sports poster(s)`);
    } catch (err) {
      toast.error(err?.message || "Import failed");
    } finally {
      setBusy("");
    }
  };

  const removeOne = async (title) => {
    setBusy(title);
    try {
      const res = await fetch(`${backendUrl}/api/hotstar-sports?title=${encodeURIComponent(title)}`, {
        method: "DELETE",
        headers: await adminHeaders(),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.message || `HTTP ${res.status}`);
      setItems(body.items || []);
      toast.success("Removed");
    } catch (err) {
      toast.error(err?.message || "Delete failed");
    } finally {
      setBusy("");
    }
  };

  const clearAll = async () => {
    if (!(await confirmDialog({ title: "Clear posters", message: "Clear all synced Hotstar sports posters?" }))) return;
    setBusy("clear");
    try {
      const res = await fetch(`${backendUrl}/api/hotstar-sports`, {
        method: "DELETE",
        headers: await adminHeaders(),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.message || `HTTP ${res.status}`);
      setItems([]);
      setMeta({ ok: false, source: "", fetchedAt: 0, error: "" });
      toast.success("Cleared sports posters");
    } catch (err) {
      toast.error(err?.message || "Clear failed");
    } finally {
      setBusy("");
    }
  };

  if (compact) {
    const active = items.length > 0;
    return (
      <Link
        to="/admin/live-now#hotstar-posters"
        className={`inline-flex items-center gap-2 px-3.5 py-2 min-h-[38px] rounded-[9px] border text-xs font-semibold transition-all ${
          active
            ? "bg-sky-500/15 border-sky-400/35 text-sky-300 hover:bg-sky-500/25"
            : "bg-white/[0.05] border-white/10 text-gray-300 hover:bg-white/10"
        }`}
      >
        <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
        <span>
          {loading ? "Sports Posters…" : active ? `Sports Posters: ${items.length} Live` : "Sports Posters: Sync"}
        </span>
      </Link>
    );
  }

  return (
    <section
      id="hotstar-posters"
      className="rounded-xl border border-gray-700 bg-gray-800/40 p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2 text-white">
            <ImageIcon className="w-5 h-5 text-sky-400" aria-hidden="true" />
            Hotstar Live Sports Posters ({items.length})
          </h2>
          <p className="text-xs text-gray-400 mt-1">
            {items.length > 0
              ? `Active (${meta.source || "sync"})${meta.fetchedAt ? ` · updated ${relativeTime(meta.fetchedAt)}` : ""}`
              : meta.error
                ? `Auto-fetch blocked on server (${meta.error}) — sync from your Mac or add posters below.`
                : "No synced live match posters right now."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => load(true)}
            disabled={busy === "refresh"}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg bg-gray-700 hover:bg-gray-600 text-xs font-semibold text-white disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy === "refresh" ? "animate-spin" : ""}`} aria-hidden="true" />
            Try Server Sync
          </button>
          <button
            type="button"
            onClick={copySyncCmd}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-bold text-white"
          >
            {copied ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
            {copied ? "Copied!" : "Copy Mac Sync Cmd"}
          </button>
          <button
            type="button"
            onClick={() => { setShowAdd((v) => !v); setShowJson(false); }}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-white"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Add Poster
            {showAdd ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => { setShowJson((v) => !v); setShowAdd(false); }}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-white"
          >
            Paste JSON
          </button>
          {items.length > 0 && (
            <button
              type="button"
              onClick={clearAll}
              disabled={busy === "clear"}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-lg bg-red-600/20 hover:bg-red-600/35 text-xs font-semibold text-red-300 disabled:opacity-50"
            >
              {busy === "clear" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
              Clear All
            </button>
          )}
        </div>
      </div>

      {showAdd && (
        <form onSubmit={addPoster} className="rounded-lg border border-gray-700 bg-gray-900/70 p-3.5 grid sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-gray-400 mb-1">Match title *</label>
            <input
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="India vs Sri Lanka: 2nd ODI"
              className="w-full px-3 py-2 rounded-lg bg-gray-800 border border-gray-700 text-white text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-400 mb-1">Cover poster (https, 16:9 desktop)</label>
            <input
              value={form.coverPoster}
              onChange={(e) => setForm({ ...form, coverPoster: e.target.value })}
              placeholder="https://img10.hotstar.com/..."
              className="w-full px-3 py-2 rounded-lg bg-gray-800 border border-gray-700 text-white text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-400 mb-1">Mobile poster (https, optional)</label>
            <input
              value={form.mobilePoster}
              onChange={(e) => setForm({ ...form, mobilePoster: e.target.value })}
              placeholder="https://img10.hotstar.com/..."
              className="w-full px-3 py-2 rounded-lg bg-gray-800 border border-gray-700 text-white text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={busy === "add"}
            className="sm:col-span-2 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-sm font-bold text-white disabled:opacity-50"
          >
            {busy === "add" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            Save Match Poster
          </button>
        </form>
      )}

      {showJson && (
        <form onSubmit={importJson} className="rounded-lg border border-gray-700 bg-gray-900/70 p-3.5 space-y-3">
          <label className="block text-xs font-semibold text-gray-400">
            Paste Hotstar BFF freshstart JSON or <code>{`{"items": [...]}`}</code>
          </label>
          <textarea
            required
            rows={4}
            value={rawJson}
            onChange={(e) => setRawJson(e.target.value)}
            placeholder='{"items":[{"title":"India vs Sri Lanka: 2nd ODI","coverPoster":"https://...","mobilePoster":"https://..."}]}'
            className="w-full px-3 py-2 rounded-lg bg-gray-800 border border-gray-700 text-white text-xs font-mono"
          />
          <button
            type="submit"
            disabled={busy === "json"}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-sm font-bold text-white disabled:opacity-50"
          >
            {busy === "json" && <Loader2 className="w-4 h-4 animate-spin" />}
            Import Snapshot
          </button>
        </form>
      )}

      {items.length > 0 && (
        <div className="grid sm:grid-cols-2 gap-3">
          {items.map((item) => (
            <div
              key={item.id || item.title}
              className="flex items-center gap-3 rounded-lg border border-gray-700/80 bg-gray-900/60 p-2.5"
            >
              <div className="flex items-center gap-1.5 shrink-0">
                <div className="relative w-20 aspect-video rounded overflow-hidden bg-gray-800" title="Cover poster">
                  {(item.coverPoster || item.cardPoster) && (
                    <img
                      src={item.coverPoster || item.cardPoster}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  )}
                  <Monitor className="absolute bottom-1 right-1 w-3 h-3 text-white/80 drop-shadow" aria-hidden="true" />
                </div>
                {item.mobilePoster && item.mobilePoster !== item.coverPoster && (
                  <div className="relative w-12 aspect-[4/3] rounded overflow-hidden bg-gray-800" title="Mobile poster">
                    <img
                      src={item.mobilePoster}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <Smartphone className="absolute bottom-1 right-1 w-2.5 h-2.5 text-white/80 drop-shadow" aria-hidden="true" />
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-white truncate">{item.title}</p>
                <p className="text-[11px] text-gray-400 truncate">
                  {item.tags?.slice(0, 2).join(" · ") || "Live match"}
                </p>
              </div>

              <button
                type="button"
                onClick={() => removeOne(item.title)}
                disabled={busy === item.title}
                aria-label={`Remove ${item.title}`}
                className="p-2 rounded-lg text-gray-400 hover:text-red-400 hover:bg-red-500/10 disabled:opacity-50"
              >
                {busy === item.title ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
