import React from "react";
import { Link } from "react-router-dom";
import { Home, Search } from "lucide-react";

export default function NotFoundPage() {
  return (
    <div className="min-h-[75vh] bg-[#070709] text-white flex flex-col items-center justify-center px-6 py-16 text-center">
      <p className="text-xs font-black uppercase tracking-[0.25em] text-blue-400 mb-3">404</p>
      <h1 className="text-2xl sm:text-3xl font-black tracking-tight mb-2">Page not found</h1>
      <p className="text-sm text-gray-400 max-w-md mb-8">
        The link you opened may have moved or is no longer available.
      </p>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <Link
          to="/"
          className="min-h-11 inline-flex items-center gap-2 rounded-full bg-white text-black px-6 py-2.5 text-sm font-bold hover:bg-gray-200 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
        >
          <Home className="w-4 h-4" /> Back to Home
        </Link>
        <Link
          to="/watch/search"
          className="min-h-11 inline-flex items-center gap-2 rounded-full bg-white/10 border border-white/15 text-white px-6 py-2.5 text-sm font-semibold hover:bg-white/20 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
        >
          <Search className="w-4 h-4" /> Search Titles
        </Link>
      </div>
    </div>
  );
}
