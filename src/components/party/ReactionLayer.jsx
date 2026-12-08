import { useMemo } from "react";
import ReactionArtwork from "./ReactionArtwork";
import { REACTION_BY_ID } from "./reactionCatalog";
import {
  allocateParticleCounts,
  detectLowEndDevice,
  getReactionEffectProfile,
} from "./reactionEffects";

const PARTICLE_VECTORS = [
  { x: -18, y: -22 },
  { x: 18, y: -20 },
  { x: -24, y: 2 },
  { x: 24, y: 4 },
  { x: -14, y: 22 },
  { x: 16, y: 20 },
  { x: 0, y: -28 },
  { x: 0, y: 26 },
];

const KERNEL_PATHS = [
  { cls: "prx-kernel-a" },
  { cls: "prx-kernel-b" },
  { cls: "prx-kernel-c" },
  { cls: "prx-kernel-d" },
  { cls: "prx-kernel-a" },
  { cls: "prx-kernel-b" },
];

function renderSpriteParticles(kind, count) {
  if (!count || count <= 0) return null;
  const items = [];
  for (let idx = 0; idx < count; idx++) {
    const v = PARTICLE_VECTORS[idx % PARTICLE_VECTORS.length];
    const delayMs = idx * 45;
    if (kind === "heart") {
      items.push(
        <span
          key={idx}
          aria-hidden="true"
          className="prx-particle prx-p-heart"
          style={{
            "--px": `${idx % 2 === 0 ? -10 - idx * 3 : 10 + idx * 3}px`,
            "--py": `${18 + idx * 6}px`,
            animationDelay: `${delayMs}ms`,
          }}
        >
          ♥
        </span>
      );
    } else if (kind === "ember") {
      items.push(
        <span
          key={idx}
          aria-hidden="true"
          className="prx-particle prx-p-ember"
          style={{
            "--px": `${idx % 2 === 0 ? -9 - idx * 2 : 9 + idx * 2}px`,
            "--py": `${-22 - idx * 5}px`,
            animationDelay: `${delayMs}ms`,
          }}
        />
      );
    } else if (kind === "drop") {
      items.push(
        <span
          key={idx}
          aria-hidden="true"
          className="prx-particle prx-p-drop"
          style={{
            "--px": `${idx % 2 === 0 ? -10 : 10}px`,
            "--py": `${26 + idx * 6}px`,
            animationDelay: `${delayMs + 80}ms`,
          }}
        />
      );
    } else if (kind === "clap") {
      const isSparkle = idx === 3;
      items.push(
        <span
          key={idx}
          aria-hidden="true"
          className={isSparkle ? "prx-particle prx-p-sparkle" : "prx-particle prx-p-echo"}
          style={{
            "--px": `${v.x}px`,
            "--py": `${v.y}px`,
            animationDelay: `${delayMs}ms`,
          }}
        >
          {isSparkle ? "✦" : "•"}
        </span>
      );
    } else if (kind === "radial") {
      items.push(
        <span
          key={idx}
          aria-hidden="true"
          className="prx-particle prx-p-radial"
          style={{
            "--px": `${Math.round(v.x * 1.25)}px`,
            "--py": `${Math.round(v.y * 1.25)}px`,
            animationDelay: `${idx * 20}ms`,
          }}
        />
      );
    } else if (kind === "kernel") {
      const kp = KERNEL_PATHS[idx % KERNEL_PATHS.length];
      items.push(
        <span
          key={idx}
          aria-hidden="true"
          className={`prx-particle prx-p-kernel ${kp.cls}`}
          style={{
            animationDelay: `${idx * 55}ms`,
          }}
        />
      );
    }
  }
  return items;
}

/**
 * Floating Watch Party reaction overlay + optional Room Moment edge glow.
 * Animations strictly use CSS transform and opacity only (zero blur/filter).
 */
export default function ReactionLayer({
  sprites = [],
  currentUserId = "",
  visible = true,
  simpleMode = false,
  moment = null,
  onSpriteEnd,
}) {
  const isLowEnd = useMemo(() => detectLowEndDevice(), []);
  const reduceEffects = Boolean(simpleMode || isLowEnd);

  const particleCounts = useMemo(
    () => allocateParticleCounts(sprites, reduceEffects),
    [sprites, reduceEffects]
  );

  if (!visible) return null;

  return (
    <div
      className={`pointer-events-none absolute inset-0 overflow-hidden z-[35] select-none ${
        reduceEffects ? "prx-mode-simple" : "prx-mode-full"
      }`}
      aria-hidden="true"
    >
      <style>{`
        @keyframes prx-float-up {
          0%   { transform: translate3d(-50%, 0, 0); opacity: 0; }
          8%   { transform: translate3d(-50%, -18px, 0); opacity: 1; }
          70%  { transform: translate3d(-50%, -158px, 0) scale(1); opacity: 1; }
          100% { transform: translate3d(-50%, -228px, 0) scale(0.76); opacity: 0; }
        }
        @keyframes prx-float-fast {
          0%   { transform: translate3d(-50%, 0, 0); opacity: 0; }
          8%   { transform: translate3d(-50%, -18px, 0); opacity: 1; }
          56%  { transform: translate3d(-50%, -140px, 0) scale(1); opacity: 1; }
          92%  { transform: translate3d(-50%, -220px, 0) scale(0.68); opacity: 0; }
          100% { transform: translate3d(-50%, -228px, 0) scale(0.68); opacity: 0; }
        }
        @keyframes prx-pop-entry {
          0%   { transform: scale(0.4); opacity: 0.2; }
          65%  { transform: scale(1.2); opacity: 1; }
          100% { transform: scale(1); opacity: 1; }
        }
        @keyframes prx-eff-love {
          0%, 100% { transform: scale(1); }
          25%      { transform: scale(1.16); }
          50%      { transform: scale(0.96); }
          75%      { transform: scale(1.12); }
        }
        @keyframes prx-eff-fire {
          0%, 100% { transform: translate3d(-4px, 0, 0) rotate(-5deg); }
          25%      { transform: translate3d(5px, -3px, 0) rotate(6deg); }
          50%      { transform: translate3d(-5px, -5px, 0) rotate(-6deg); }
          75%      { transform: translate3d(4px, -2px, 0) rotate(5deg); }
        }
        @keyframes prx-eff-laugh {
          0%, 100% { transform: translate3d(0, 0, 0) rotate(-6deg); }
          33%      { transform: translate3d(0, -6px, 0) rotate(7deg) scale(1.06); }
          66%      { transform: translate3d(0, 2px, 0) rotate(-7deg); }
        }
        @keyframes prx-eff-joy {
          0%, 100% { transform: translate3d(0, 0, 0) rotate(-9deg) scale(1); }
          30%      { transform: translate3d(0, -10px, 0) rotate(10deg) scale(1.14); }
          65%      { transform: translate3d(0, 2px, 0) rotate(-10deg) scale(1.02); }
        }
        @keyframes prx-eff-scream {
          0%, 100% { transform: translate3d(0, 0, 0); }
          15%      { transform: translate3d(-4px, -2px, 0); }
          30%      { transform: translate3d(4px, -4px, 0); }
          45%      { transform: translate3d(-4px, -3px, 0); }
          60%      { transform: translate3d(4px, -5px, 0); }
          75%      { transform: translate3d(-3px, -2px, 0); }
        }
        @keyframes prx-eff-cry {
          0%   { transform: translate3d(0, 0, 0) rotate(-2deg); }
          50%  { transform: translate3d(0, 8px, 0) rotate(3deg); }
          100% { transform: translate3d(0, 14px, 0) rotate(-2deg); }
        }
        @keyframes prx-eff-skull {
          0%, 100% { transform: rotate(-15deg); }
          50%      { transform: rotate(15deg); }
        }
        @keyframes prx-eff-clap {
          0%, 100% { transform: scale(1); }
          22%      { transform: scale(1.22); }
          45%      { transform: scale(0.92); }
          70%      { transform: scale(1.18); }
        }
        @keyframes prx-eff-mindblown {
          0%   { transform: scale(0.9); }
          24%  { transform: scale(1.35); }
          55%  { transform: scale(1.04); }
          100% { transform: scale(1); }
        }
        @keyframes prx-eff-seenoevil {
          0%, 100% { transform: translate3d(0, 0, 0); }
          25%      { transform: translate3d(-8px, 0, 0) rotate(-4deg); }
          75%      { transform: translate3d(8px, 0, 0) rotate(4deg); }
        }
        @keyframes prx-eff-eyes {
          0%, 100% { transform: translate3d(0, 0, 0); }
          20%      { transform: translate3d(-5px, 0, 0); }
          45%      { transform: translate3d(5px, 0, 0); }
          70%      { transform: translate3d(-4px, 0, 0); }
        }
        @keyframes prx-eff-popcorn {
          0%, 100% { transform: translate3d(0, 0, 0) scale(1); }
          35%      { transform: translate3d(0, -7px, 0) scale(1.1); }
          70%      { transform: translate3d(0, 1px, 0) scale(0.98); }
        }
        @keyframes prx-eff-like {
          0%, 100% { transform: scale(1) rotate(0deg); }
          35%      { transform: scale(1.12) rotate(-7deg); }
          70%      { transform: scale(0.98) rotate(3deg); }
        }
        @keyframes prx-eff-think {
          0%, 100% { transform: rotate(-6deg) translate3d(0, 0, 0); }
          50%      { transform: rotate(5deg) translate3d(0, -4px, 0); }
        }
        @keyframes prx-eff-wow {
          0%, 100% { transform: scale(1); }
          35%      { transform: scale(1.18) translate3d(0, -4px, 0); }
          70%      { transform: scale(0.97); }
        }
        @keyframes prx-eff-hearteyes {
          0%, 100% { transform: scale(1); }
          30%      { transform: scale(1.18); }
          60%      { transform: scale(0.98); }
          80%      { transform: scale(1.12); }
        }

        /* Particle keyframes (transform + opacity only) */
        @keyframes prx-particle-drift {
          0%   { transform: translate3d(0, 0, 0) scale(0.6); opacity: 0; }
          18%  { transform: translate3d(calc(var(--px) * 0.25), calc(var(--py) * 0.25), 0) scale(1); opacity: 0.95; }
          100% { transform: translate3d(var(--px), var(--py), 0) scale(0.45); opacity: 0; }
        }
        @keyframes prx-kernel-arc-a {
          0%   { transform: translate3d(0, 0, 0) scale(0.7); opacity: 0; }
          25%  { transform: translate3d(-12px, -22px, 0) scale(1); opacity: 0.95; }
          100% { transform: translate3d(-22px, 24px, 0) scale(0.5); opacity: 0; }
        }
        @keyframes prx-kernel-arc-b {
          0%   { transform: translate3d(0, 0, 0) scale(0.7); opacity: 0; }
          25%  { transform: translate3d(12px, -24px, 0) scale(1); opacity: 0.95; }
          100% { transform: translate3d(22px, 22px, 0) scale(0.5); opacity: 0; }
        }
        @keyframes prx-kernel-arc-c {
          0%   { transform: translate3d(0, 0, 0) scale(0.7); opacity: 0; }
          25%  { transform: translate3d(-6px, -28px, 0) scale(1); opacity: 0.95; }
          100% { transform: translate3d(-14px, 26px, 0) scale(0.5); opacity: 0; }
        }
        @keyframes prx-kernel-arc-d {
          0%   { transform: translate3d(0, 0, 0) scale(0.7); opacity: 0; }
          25%  { transform: translate3d(7px, -26px, 0) scale(1); opacity: 0.95; }
          100% { transform: translate3d(15px, 25px, 0) scale(0.5); opacity: 0; }
        }
        @keyframes prx-moment-fade {
          0%   { opacity: 0; }
          22%  { opacity: 1; }
          100% { opacity: 0; }
        }

        .prx-lane {
          animation-name: prx-float-up;
          animation-timing-function: cubic-bezier(0.22, 0.61, 0.36, 1);
          animation-fill-mode: forwards;
          will-change: transform, opacity;
        }
        .prx-lane-fast {
          animation-name: prx-float-fast;
        }
        .prx-entry {
          animation: prx-pop-entry 220ms cubic-bezier(.2, 1.4, .4, 1) both;
          will-change: transform, opacity;
        }

        .prx-mode-full .prx-eff-love      { animation: prx-eff-love 760ms ease-in-out infinite; }
        .prx-mode-full .prx-eff-fire      { animation: prx-eff-fire 440ms ease-in-out infinite; }
        .prx-mode-full .prx-eff-laugh     { animation: prx-eff-laugh 480ms ease-in-out infinite; }
        .prx-mode-full .prx-eff-joy       { animation: prx-eff-joy 440ms ease-in-out infinite; }
        .prx-mode-full .prx-eff-scream    { animation: prx-eff-scream 320ms linear infinite; }
        .prx-mode-full .prx-eff-cry       { animation: prx-eff-cry 1100ms ease-in forwards; }
        .prx-mode-full .prx-eff-skull     { animation: prx-eff-skull 560ms ease-in-out infinite; }
        .prx-mode-full .prx-eff-clap      { animation: prx-eff-clap 460ms ease-in-out infinite; }
        .prx-mode-full .prx-eff-mindblown { animation: prx-eff-mindblown 720ms ease-out 1; }
        .prx-mode-full .prx-eff-seenoevil { animation: prx-eff-seenoevil 680ms ease-in-out infinite; }
        .prx-mode-full .prx-eff-eyes      { animation: prx-eff-eyes 620ms ease-in-out infinite; }
        .prx-mode-full .prx-eff-popcorn   { animation: prx-eff-popcorn 520ms ease-in-out infinite; }
        .prx-mode-full .prx-eff-like      { animation: prx-eff-like 620ms ease-out 1; }
        .prx-mode-full .prx-eff-think     { animation: prx-eff-think 920ms ease-in-out infinite; }
        .prx-mode-full .prx-eff-wow       { animation: prx-eff-wow 640ms ease-out 1; }
        .prx-mode-full .prx-eff-hearteyes { animation: prx-eff-hearteyes 700ms ease-in-out infinite; }

        .prx-particle {
          position: absolute;
          left: 50%;
          top: 50%;
          margin-left: -4px;
          margin-top: -4px;
          pointer-events: none;
          will-change: transform, opacity;
        }
        .prx-p-heart {
          font-size: 11px;
          line-height: 1;
          color: #fb7185;
          animation: prx-particle-drift 950ms ease-out infinite;
        }
        .prx-p-ember {
          width: 5px;
          height: 5px;
          border-radius: 9999px;
          background: #fb923c;
          animation: prx-particle-drift 760ms ease-out infinite;
        }
        .prx-p-drop {
          width: 4px;
          height: 6px;
          border-radius: 9999px;
          background: #38bdf8;
          animation: prx-particle-drift 900ms ease-in infinite;
        }
        .prx-p-echo {
          font-size: 10px;
          line-height: 1;
          color: #fde047;
          animation: prx-particle-drift 680ms ease-out infinite;
        }
        .prx-p-sparkle {
          font-size: 12px;
          line-height: 1;
          color: #fef08a;
          animation: prx-particle-drift 760ms ease-out infinite;
        }
        .prx-p-radial {
          width: 5px;
          height: 5px;
          border-radius: 9999px;
          background: #f97316;
          animation: prx-particle-drift 650ms ease-out 1 forwards;
        }
        .prx-p-kernel {
          width: 5px;
          height: 5px;
          border-radius: 9999px;
          background: #fde68a;
        }
        .prx-kernel-a { animation: prx-kernel-arc-a 850ms ease-out infinite; }
        .prx-kernel-b { animation: prx-kernel-arc-b 880ms ease-out infinite; }
        .prx-kernel-c { animation: prx-kernel-arc-c 820ms ease-out infinite; }
        .prx-kernel-d { animation: prx-kernel-arc-d 900ms ease-out infinite; }

        .prx-moment-overlay {
          animation-name: prx-moment-fade;
          animation-timing-function: ease-out;
          animation-fill-mode: forwards;
          will-change: opacity;
        }

        @media (prefers-reduced-motion: reduce) {
          .prx-lane {
            animation-name: prx-moment-fade !important;
            animation-duration: 1800ms !important;
          }
          .prx-entry,
          .prx-eff-love, .prx-eff-fire, .prx-eff-laugh, .prx-eff-joy,
          .prx-eff-scream, .prx-eff-cry, .prx-eff-skull, .prx-eff-clap,
          .prx-eff-mindblown, .prx-eff-seenoevil, .prx-eff-eyes, .prx-eff-popcorn,
          .prx-eff-like, .prx-eff-think, .prx-eff-wow, .prx-eff-hearteyes {
            animation: none !important;
          }
          .prx-particle,
          .prx-moment-overlay {
            display: none !important;
          }
        }
      `}</style>

      {moment && !reduceEffects && (
        <div
          key={moment.key}
          className="prx-moment-overlay absolute inset-0"
          style={{
            animationDuration: `${moment.durationMs}ms`,
            background: moment.isScream
              ? "radial-gradient(ellipse at center, transparent 52%, rgba(220, 38, 38, 0.52) 100%)"
              : `radial-gradient(ellipse at center, transparent 62%, ${moment.glowColor} 100%)`,
          }}
        />
      )}

      {sprites.map((sp) => {
        const isMine = Boolean(currentUserId && sp.userId === currentUserId);
        const intensity = Math.max(1, Math.min(3, Number(sp.intensity) || 1));
        const isCombo = (sp.count || 1) >= 4;
        const sizeScale = (1 + (intensity - 1) * 0.22) * (isCombo ? 1.18 : 1);
        const profile = getReactionEffectProfile(sp.id);
        const pCount = particleCounts[sp.key] || 0;
        const meta = REACTION_BY_ID[sp.id];

        return (
          <div
            key={sp.key}
            className={`prx-lane absolute bottom-[84px] flex flex-col items-center ${
              profile.exitFast && !reduceEffects ? "prx-lane-fast" : ""
            }`}
            style={{
              left: `${sp.xPct}%`,
              animationDuration: `${sp.durationMs || 3200}ms`,
            }}
            onAnimationEnd={(e) => {
              if (e.target === e.currentTarget) {
                onSpriteEnd?.(sp.key);
              }
            }}
          >
            <div className="prx-entry">
              <div
                className="relative flex flex-col items-center"
                style={{ transform: `scale(${sizeScale.toFixed(3)})` }}
              >
                {pCount > 0 && renderSpriteParticles(profile.particleKind, pCount)}

                <div
                  className={`relative leading-none ${reduceEffects ? "" : profile.effectClass}`}
                >
                  <ReactionArtwork id={sp.id} sizePx={36} className="w-9 h-9" />
                  {isCombo && (
                    <span
                      className="absolute -top-1.5 -right-2.5 px-1.5 py-0.5 rounded-full bg-amber-400 text-black text-[10px] font-black leading-none"
                      aria-label={`${meta?.label || sp.id} times ${sp.count}`}
                    >
                      ×{sp.count}
                    </span>
                  )}
                </div>

                {sp.name && (
                  <span
                    className={`mt-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium leading-none whitespace-nowrap ${
                      isMine
                        ? "bg-amber-400/90 text-black font-semibold"
                        : "bg-black/70 text-white/90"
                    }`}
                  >
                    {isMine ? "You" : sp.name}
                  </span>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
