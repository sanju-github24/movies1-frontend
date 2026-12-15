import React, { useState } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { toast } from "react-toastify";
import { updateSiteSettings, useSiteSettings } from "../utils/siteSettings";

/**
 * Admin toggle button/banner to show or hide the Featured Stories rail on the homepage.
 * Persists globally via /api/site-settings.
 */
export default function StoriesVisibilityToggle({ compact = false }) {
  const { showStories } = useSiteSettings();
  const [saving, setSaving] = useState(false);

  const handleToggle = async () => {
    if (saving) return;
    const next = !showStories;
    setSaving(true);
    try {
      await updateSiteSettings({ showStories: next });
      toast.success(next ? "Stories visible on homepage" : "Stories hidden from homepage");
    } catch (err) {
      toast.error(err?.message || "Failed to update Stories setting");
    } finally {
      setSaving(false);
    }
  };

  if (compact) {
    return (
      <button
        type="button"
        onClick={handleToggle}
        disabled={saving}
        aria-pressed={showStories}
        className={`inline-flex items-center gap-2 px-3.5 py-2 min-h-[38px] rounded-[9px] border text-xs font-semibold transition-all cursor-pointer disabled:opacity-60 ${
          showStories
            ? "bg-emerald-500/15 border-emerald-400/35 text-emerald-300 hover:bg-emerald-500/25"
            : "bg-rose-500/15 border-rose-400/35 text-rose-300 hover:bg-rose-500/25"
        }`}
      >
        {saving ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
        ) : showStories ? (
          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
        ) : (
          <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
        )}
        <span>{showStories ? "Stories: Shown" : "Stories: Hidden"}</span>
      </button>
    );
  }

  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3 bg-gray-900 px-5 py-4 rounded-xl border border-gray-800">
      <div>
        <div className="flex items-center gap-2">
          <span className="text-sm font-bold text-white">Homepage Stories Rail</span>
          <span
            className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
              showStories
                ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                : "bg-rose-500/15 text-rose-300 border border-rose-500/30"
            }`}
          >
            {showStories ? "Visible" : "Hidden"}
          </span>
        </div>
        <p className="text-xs text-gray-400 mt-1">
          {showStories
            ? "Featured Stories are currently shown on the home page."
            : "Featured Stories are currently hidden from all visitors."}
        </p>
      </div>

      <button
        type="button"
        onClick={handleToggle}
        disabled={saving}
        aria-pressed={showStories}
        className={`inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-lg font-semibold text-sm transition-colors disabled:opacity-60 ${
          showStories
            ? "bg-rose-600 hover:bg-rose-700 text-white"
            : "bg-emerald-600 hover:bg-emerald-700 text-white"
        }`}
      >
        {saving ? (
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
        ) : showStories ? (
          <EyeOff className="w-4 h-4" aria-hidden="true" />
        ) : (
          <Eye className="w-4 h-4" aria-hidden="true" />
        )}
        <span>{showStories ? "Hide Stories" : "Show Stories"}</span>
      </button>
    </div>
  );
}
