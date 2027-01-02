import React, { memo, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Play, ClipboardList, Bell, BellRing, Film, MapPin, Calendar } from "lucide-react";

function TeamLogo({ logo, code, name, sport, lazy = true }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [logo]);

  const shapeCls = sport === "cricket" ? "rounded-full" : "rounded-lg";
  const initials = String(code || name || "TM").replace(/[^A-Za-z0-9]/g, "").slice(0, 3).toUpperCase() || "TM";

  return (
    <span
      className={`w-7 h-7 tv:w-8 tv:h-8 ${shapeCls} bg-white/[0.08] ring-1 ring-white/15 flex items-center justify-center overflow-hidden shrink-0`}
    >
      {logo && !broken ? (
        <img
          src={logo}
          alt={name || code || ""}
          width={28}
          height={28}
          loading={lazy ? "lazy" : "eager"}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
          className={`w-full h-full ${sport === "cricket" ? "object-cover" : "object-contain p-0.5"}`}
        />
      ) : (
        <span className="text-[11px] font-extrabold tracking-tight text-white/90 leading-none">
          {initials}
        </span>
      )}
    </span>
  );
}

function StatusBadge({ status, liveClock, startLabel, countdownText }) {
  if (status === "live") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-red-600/20 border border-red-500/40 px-2.5 py-0.5 text-[11px] tv:text-xs font-extrabold uppercase tracking-wider text-red-400 shrink-0">
        <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse motion-reduce:animate-none" aria-hidden="true" />
        <span>{liveClock ? `LIVE · ${liveClock}` : "LIVE"}</span>
      </span>
    );
  }
  if (status === "ft") {
    return (
      <span className="inline-flex items-center rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[11px] tv:text-xs font-extrabold uppercase tracking-wider text-emerald-300 shrink-0">
        FT
      </span>
    );
  }
  if (status === "over") {
    return (
      <span className="inline-flex items-center rounded-full bg-white/10 border border-white/15 px-2.5 py-0.5 text-[11px] tv:text-xs font-extrabold uppercase tracking-wider text-gray-200 shrink-0">
        OVER
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.07] border border-white/10 px-2.5 py-0.5 text-[11px] tv:text-xs font-semibold text-gray-200 shrink-0 max-w-[205px] truncate">
      <Calendar className="w-3 h-3 shrink-0 text-gray-400" aria-hidden="true" />
      <span className="truncate">{startLabel || countdownText || "Upcoming"}</span>
    </span>
  );
}

function TeamScoreLine({ team, sport, isUpcoming, lazyImages }) {
  if (!team) return null;
  const label = team.name || team.shortName || team.code || "TBA";
  const hasScore = !isUpcoming && team.score !== null && team.score !== undefined && team.score !== "";

  return (
    <div className="flex items-center justify-between gap-2.5 min-h-[30px]">
      <div className="flex items-center gap-2.5 min-w-0">
        <TeamLogo logo={team.logo} code={team.code} name={label} sport={sport} lazy={lazyImages} />
        <span
          className={`text-[13px] tv:text-base font-bold truncate ${
            team.winner ? "text-white" : "text-gray-100"
          }`}
        >
          {label}
        </span>
      </div>
      <div className="shrink-0 text-right tabular-nums">
        {hasScore ? (
          <span className={`text-[13px] tv:text-base font-extrabold ${team.winner ? "text-emerald-300" : "text-white"}`}>
            {team.score}
            {sport === "cricket" && team.overs ? (
              <span className="ml-1 text-xs font-semibold text-gray-400">({team.overs})</span>
            ) : null}
          </span>
        ) : (
          <span className="text-xs tv:text-sm font-semibold text-gray-400 uppercase">
            {team.code || ""}
          </span>
        )}
      </div>
    </div>
  );
}

function MatchCardBase({
  match,
  onWatch,
  onPlayHighlight,
  isReminded = false,
  onToggleRemind,
  lazyImages = true,
  className = "",
}) {
  if (!match) return null;
  const sport = match.sport || "cricket";
  const status = match.status || "upcoming"; // "live" | "upcoming" | "over" | "ft"
  const isLive = status === "live";
  const isUpcoming = status === "upcoming";
  const canWatch = Boolean(match.canWatch && onWatch);
  const hasScorecard = Boolean(match.scorecardTo);
  const highlights = Array.isArray(match.highlights) ? match.highlights : [];
  const hasHighlights = highlights.length > 0 && Boolean(onPlayHighlight);

  const secondaryLabel = match.scorecardLabel || (hasScorecard && isLive ? "Scorecard" : isUpcoming ? "Match info" : "Scorecard");

  const borderCls = isLive
    ? "border-red-500/40 bg-white/[0.04]"
    : "border-white/10 bg-white/[0.025] hover:border-white/20";

  return (
    <article
      data-tv-focus="true"
      className={`min-h-[214px] tv:min-h-[244px] rounded-2xl border p-4 tv:p-5 flex flex-col justify-between transition-colors ${borderCls} ${className}`}
    >
      {/* Top Meta Row: Competition + Status Badge */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs tv:text-sm font-semibold text-gray-300 truncate">
            {match.competition || "Sports"}
          </span>
          <StatusBadge
            status={status}
            liveClock={match.liveClock}
            startLabel={match.startLabel}
            countdownText={match.countdownText}
          />
        </div>

        {/* Teams & Scores */}
        <div className="space-y-2">
          <TeamScoreLine team={match.home} sport={sport} isUpcoming={isUpcoming} lazyImages={lazyImages} />
          <TeamScoreLine team={match.away} sport={sport} isUpcoming={isUpcoming} lazyImages={lazyImages} />
        </div>

        {/* Status / Countdown / Scorers / Upcoming Venue */}
        <div className="space-y-1 min-h-[20px]">
          {isUpcoming && match.countdownText && (
            <p className="text-xs tv:text-sm font-bold text-sky-300 truncate">
              {match.countdownText}
            </p>
          )}
          {match.statusLine && (
            <p className="text-xs tv:text-sm font-medium text-gray-300 truncate">
              {match.statusLine}
            </p>
          )}
          {isUpcoming && match.venue && (
            <p className="text-xs tv:text-sm text-gray-400 truncate flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 shrink-0 text-gray-400" aria-hidden="true" />
              <span className="truncate">{match.venue}</span>
            </p>
          )}
        </div>
      </div>

      {/* Action Row */}
      <div className="mt-3 pt-3 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {canWatch && (
            <button
              type="button"
              data-tv-focus="true"
              onClick={() => onWatch(match)}
              className="min-h-11 tv:min-h-12 inline-flex items-center gap-1.5 rounded-xl bg-red-600 hover:bg-red-500 active:scale-[0.98] px-3.5 py-2 text-[13px] tv:text-sm font-bold text-white transition-transform cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              <Play className="w-4 h-4 fill-white shrink-0" aria-hidden="true" />
              <span>Watch</span>
            </button>
          )}

          {hasHighlights && (
            <button
              type="button"
              data-tv-focus="true"
              onClick={() => onPlayHighlight(highlights[0], match)}
              className="min-h-11 tv:min-h-12 inline-flex items-center gap-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 px-3 py-2 text-xs tv:text-sm font-bold text-amber-300 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
            >
              <Film className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{highlights.length > 1 ? `Highlights (${highlights.length})` : "Highlights"}</span>
            </button>
          )}

          {isUpcoming && onToggleRemind && (
            <button
              type="button"
              data-tv-focus="true"
              onClick={() => onToggleRemind(match)}
              aria-pressed={isReminded}
              className={`min-h-11 tv:min-h-12 inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs tv:text-sm font-bold border transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                isReminded
                  ? "bg-emerald-500/20 border-emerald-400/45 text-emerald-300"
                  : "bg-white/[0.06] hover:bg-white/[0.12] border-white/15 text-gray-200"
              }`}
            >
              {isReminded
                ? <BellRing className="w-3.5 h-3.5 fill-current shrink-0" aria-hidden="true" />
                : <Bell className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
              <span>{isReminded ? "Reminded" : "Remind me"}</span>
            </button>
          )}
        </div>

        {hasScorecard ? (
          <Link
            to={match.scorecardTo}
            data-tv-focus="true"
            className="min-h-11 tv:min-h-12 inline-flex items-center gap-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.12] px-3 py-2 text-xs tv:text-sm font-bold text-sky-300 hover:text-sky-200 transition-colors ml-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
          >
            <ClipboardList className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{secondaryLabel}</span>
          </Link>
        ) : null}
      </div>
    </article>
  );
}

const MatchCard = memo(MatchCardBase, (prev, next) => {
  const a = prev.match;
  const b = next.match;
  return (
    a === b ||
    (
      a?.id === b?.id &&
      a?.status === b?.status &&
      a?.liveClock === b?.liveClock &&
      a?.statusLine === b?.statusLine &&
      a?.startLabel === b?.startLabel &&
      a?.countdownText === b?.countdownText &&
      a?.home?.score === b?.home?.score &&
      a?.home?.overs === b?.home?.overs &&
      a?.away?.score === b?.away?.score &&
      a?.away?.overs === b?.away?.overs &&
      a?.canWatch === b?.canWatch &&
      a?.highlights?.length === b?.highlights?.length &&
      prev.isReminded === next.isReminded &&
      prev.lazyImages === next.lazyImages &&
      prev.className === next.className
    )
  );
});

export default MatchCard;
