import React from "react";
import { Link } from "react-router-dom";
import { MonitorPlay, ShieldCheck } from "lucide-react";

/** Admin-only shortcut card shown on the Profile page. Non-admins see nothing. */
export default function AdminToolsCard({ isAdmin }) {
  if (!isAdmin) return null;

  return (
    <section className="mt-8 sm:mt-10" aria-label="Admin tools">
      <div className="rounded-2xl bg-white/[0.04] border border-white/[0.08] p-5 sm:p-6">
        <div className="flex items-center gap-2.5 mb-4">
          <ShieldCheck className="w-5 h-5 text-red-400" aria-hidden="true" />
          <h2 className="text-base sm:text-lg font-bold tracking-tight text-white">Admin tools</h2>
        </div>
        <div className="flex flex-col sm:flex-row flex-wrap gap-3">
          <Link
            to="/admin"
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-11 w-full sm:w-auto inline-flex items-center justify-center sm:justify-start gap-2.5 px-4 py-2.5 rounded-xl bg-red-950/30 hover:bg-red-950/50 border border-red-500/30 text-red-400 hover:text-red-300 font-black uppercase italic tracking-tighter text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2 focus-visible:ring-offset-black"
          >
            <span className="w-2 h-2 bg-red-500 rounded-full animate-ping motion-reduce:animate-none shrink-0" aria-hidden="true" />
            Access secure admin panel
          </Link>
          <a
            href="https://upload.1anchormovies.buzz"
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-11 w-full sm:w-auto inline-flex items-center justify-center sm:justify-start gap-2.5 px-4 py-2.5 rounded-xl bg-cyan-950/30 hover:bg-cyan-950/50 border border-cyan-500/30 text-cyan-400 hover:text-cyan-300 font-black uppercase italic tracking-tighter text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2 focus-visible:ring-offset-black"
          >
            <MonitorPlay className="w-4 h-4 shrink-0" aria-hidden="true" />
            R2 movie uploader
          </a>
        </div>
      </div>
    </section>
  );
}
