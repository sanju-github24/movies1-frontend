/**
 * Shared reaction visual effect profiles, particle budget allocation, and
 * hardware/motion detection for Watch Party reactions.
 *
 * Animations driven from these profiles MUST use CSS transform and opacity only
 * (no blur/filter animations).
 */

export const PARTICLE_DOM_CAP = 60;
export const MOMENT_DISTINCT_USERS = 3;
export const MOMENT_WINDOW_MS = 1500;
export const MOMENT_COOLDOWN_MS = 3000;
export const MOMENT_GLOW_DURATION_MS = 600;
export const SCREAM_VIGNETTE_DURATION_MS = 400;

const TV_OR_LOW_END_UA_RE =
  /smart-?tv|tizen|webos|netcast|viera|bravia|aft[a-z0-9]|appletv|roku|crkey|xbox|playstation|hbbtv|opera tv|google\s?tv|android tv/i;

export function detectLowEndDevice() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  if (TV_OR_LOW_END_UA_RE.test(ua)) return true;
  if (typeof navigator.deviceMemory === "number" && navigator.deviceMemory <= 2) return true;
  if (typeof navigator.hardwareConcurrency === "number" && navigator.hardwareConcurrency <= 2) {
    return true;
  }
  return false;
}

export function prefersReducedMotionNow() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const DEFAULT_PROFILE = {
  effectClass: "prx-eff-like",
  exitFast: false,
  baseParticles: 0,
  maxParticles: 0,
  glowColor: "rgba(255, 255, 255, 0.28)",
  isScream: false,
  particleKind: "none",
};

export const REACTION_EFFECT_PROFILES = {
  like: {
    effectClass: "prx-eff-like",
    exitFast: false,
    baseParticles: 0,
    maxParticles: 0,
    glowColor: "rgba(59, 130, 246, 0.34)",
    isScream: false,
    particleKind: "none",
  },
  love: {
    effectClass: "prx-eff-love",
    exitFast: false,
    baseParticles: 2,
    maxParticles: 4,
    glowColor: "rgba(244, 63, 94, 0.38)",
    isScream: false,
    particleKind: "heart",
  },
  fire: {
    effectClass: "prx-eff-fire",
    exitFast: false,
    baseParticles: 3,
    maxParticles: 5,
    glowColor: "rgba(249, 115, 22, 0.40)",
    isScream: false,
    particleKind: "ember",
  },
  laugh: {
    effectClass: "prx-eff-laugh",
    exitFast: false,
    baseParticles: 0,
    maxParticles: 0,
    glowColor: "rgba(250, 204, 21, 0.34)",
    isScream: false,
    particleKind: "none",
  },
  joy: {
    effectClass: "prx-eff-joy",
    exitFast: false,
    baseParticles: 0,
    maxParticles: 0,
    glowColor: "rgba(250, 204, 21, 0.38)",
    isScream: false,
    particleKind: "none",
  },
  scream: {
    effectClass: "prx-eff-scream",
    exitFast: false,
    baseParticles: 0,
    maxParticles: 0,
    glowColor: "rgba(220, 38, 38, 0.48)",
    isScream: true,
    particleKind: "none",
  },
  cry: {
    effectClass: "prx-eff-cry",
    exitFast: false,
    baseParticles: 2,
    maxParticles: 4,
    glowColor: "rgba(56, 189, 248, 0.36)",
    isScream: false,
    particleKind: "drop",
  },
  skull: {
    effectClass: "prx-eff-skull",
    exitFast: true,
    baseParticles: 0,
    maxParticles: 0,
    glowColor: "rgba(161, 161, 170, 0.32)",
    isScream: false,
    particleKind: "none",
  },
  clap: {
    effectClass: "prx-eff-clap",
    exitFast: false,
    baseParticles: 4,
    maxParticles: 5,
    glowColor: "rgba(250, 204, 21, 0.34)",
    isScream: false,
    particleKind: "clap",
  },
  mindblown: {
    effectClass: "prx-eff-mindblown",
    exitFast: false,
    baseParticles: 6,
    maxParticles: 8,
    glowColor: "rgba(249, 115, 22, 0.42)",
    isScream: false,
    particleKind: "radial",
  },
  seenoevil: {
    effectClass: "prx-eff-seenoevil",
    exitFast: false,
    baseParticles: 0,
    maxParticles: 0,
    glowColor: "rgba(217, 119, 6, 0.30)",
    isScream: false,
    particleKind: "none",
  },
  eyes: {
    effectClass: "prx-eff-eyes",
    exitFast: false,
    baseParticles: 0,
    maxParticles: 0,
    glowColor: "rgba(226, 232, 240, 0.28)",
    isScream: false,
    particleKind: "none",
  },
  popcorn: {
    effectClass: "prx-eff-popcorn",
    exitFast: false,
    baseParticles: 4,
    maxParticles: 6,
    glowColor: "rgba(251, 191, 36, 0.36)",
    isScream: false,
    particleKind: "kernel",
  },
  think: {
    effectClass: "prx-eff-think",
    exitFast: false,
    baseParticles: 0,
    maxParticles: 0,
    glowColor: "rgba(234, 179, 8, 0.30)",
    isScream: false,
    particleKind: "none",
  },
  wow: {
    effectClass: "prx-eff-wow",
    exitFast: false,
    baseParticles: 0,
    maxParticles: 0,
    glowColor: "rgba(245, 158, 11, 0.36)",
    isScream: false,
    particleKind: "none",
  },
  heartEyes: {
    effectClass: "prx-eff-hearteyes",
    exitFast: false,
    baseParticles: 0,
    maxParticles: 0,
    glowColor: "rgba(236, 72, 153, 0.38)",
    isScream: false,
    particleKind: "none",
  },
};

export function getReactionEffectProfile(id) {
  return REACTION_EFFECT_PROFILES[id] || DEFAULT_PROFILE;
}

/**
 * Allocate particle DOM nodes from newest sprite to oldest so total nodes
 * never exceed PARTICLE_DOM_CAP (60), dropping particles from oldest first.
 */
export function allocateParticleCounts(sprites, disableParticles) {
  const counts = {};
  if (!Array.isArray(sprites) || sprites.length === 0) return counts;
  if (disableParticles) {
    for (const sp of sprites) counts[sp.key] = 0;
    return counts;
  }
  let remaining = PARTICLE_DOM_CAP;
  for (let i = sprites.length - 1; i >= 0; i--) {
    const sp = sprites[i];
    const profile = getReactionEffectProfile(sp.id);
    if (profile.baseParticles <= 0 || remaining <= 0) {
      counts[sp.key] = 0;
      continue;
    }
    const intensity = Math.max(1, Math.min(3, Number(sp.intensity) || 1));
    const comboBonus = (sp.count || 1) >= 4 ? 1 : 0;
    const desired = Math.min(
      profile.maxParticles,
      profile.baseParticles + (intensity - 1) + comboBonus
    );
    const granted = Math.min(desired, remaining);
    counts[sp.key] = granted;
    remaining -= granted;
  }
  return counts;
}
