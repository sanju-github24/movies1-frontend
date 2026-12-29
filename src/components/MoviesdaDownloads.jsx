import React, { useEffect, useState } from "react";
import { Download, Loader2, Film } from "lucide-react";
import { backendUrl as apiBase } from "../utils/api";
import { resolveMoviesdaCached, getMoviesdaTamilOnly } from "../utils/anchorTmdb";
import { isTamilOnlyTitle } from "../utils/tamilOnly";

/** Direct Tamil MP4 files from Moviesda when the title only carries Tamil audio and Admin toggle is ON. */
export function useMoviesda(title, year = "", { original = "", languages = [], tv = false, season = 1, episode = 1 } = {}) {
  const langKey = Array.isArray(languages) ? languages.join(",") : String(languages || "");
  const enabled = Boolean(title) && isTamilOnlyTitle({ original, languages: langKey });
  const [state, setState] = useState({ loading: false, matched: null, streams: [] });

  useEffect(() => {
    if (!enabled) {
      setState({ loading: false, matched: null, streams: [] });
      return undefined;
    }
    let alive = true;
    (async () => {
      const allowed = await getMoviesdaTamilOnly(apiBase);
      if (!alive) return;
      if (!allowed) {
        setState({ loading: false, matched: null, streams: [] });
        return;
      }
      setState({ loading: true, matched: null, streams: [] });
      try {
        const d = await resolveMoviesdaCached({
          title,
          year: String(year || ""),
          original: String(original || ""),
          languages: langKey,
          type: tv ? "tv" : "movie",
          season: season || 1,
          episode: episode || 1,
          backendUrl: apiBase,
        });
        if (!alive) return;
        setState({
          loading: false,
          matched: d?.matched || null,
          streams: Array.isArray(d?.streams) ? d.streams : [],
        });
      } catch {
        if (alive) setState({ loading: false, matched: null, streams: [] });
      }
    })();
    return () => { alive = false; };
  }, [enabled, title, year, original, langKey, tv, season, episode]);

  return state;
}

export default function MoviesdaDownloads({ state, serverNo = 1 }) {
  if (state.loading) {
    return (
      <div className="space-y-3" aria-busy="true">
        <div className="flex items-center gap-2.5 text-sm font-semibold text-gray-400">
          <Loader2 className="w-4 h-4 animate-spin text-amber-400" /> Loading direct Tamil links…
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {[0, 1].map((i) => (
            <div key={i} className="h-[66px] rounded-xl border border-white/[0.05] bg-white/[0.03] animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (!state.streams?.length) return null;

  return (
    <div className="space-y-3.5">
      <div className="flex items-center gap-3">
        <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/15">
          <Film size={18} className="text-amber-400" />
        </div>
        <div>
          <h2 className="text-base font-black uppercase tracking-[0.15em] text-white">
            Server {serverNo} · Tamil Direct MP4
          </h2>
          <p className="text-[10px] text-gray-500 font-bold">
            {state.streams.length} direct MP4 options{state.matched?.quality ? ` · ${state.matched.quality}` : ""}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {state.streams.map((s) => (
          <a
            key={s.playPath}
            href={s.directUrl || `${apiBase}${s.playPath}`}
            target="_blank"
            rel="noopener"
            className="group p-4 min-h-[44px] rounded-xl bg-white/[0.02] border border-white/[0.05] hover:border-amber-500/35 hover:bg-amber-500/5 transition-all flex items-center gap-3 active:scale-[0.98] touch-manipulation"
          >
            <span className="p-2 rounded-lg bg-amber-500/10 text-amber-400 group-hover:bg-amber-500/20 shrink-0">
              <Download size={14} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold text-gray-200 group-hover:text-white truncate">
                {s.quality || "HD"} · Tamil MP4
                {s.print ? ` · ${s.print}` : ""}
              </span>
              <span className="block text-[11px] text-gray-500 truncate">
                {s.size || "Direct R2 CDN"}{s.fileName ? ` · ${s.fileName}` : ""}
              </span>
            </span>
          </a>
        ))}
      </div>
    </div>
  );
}
