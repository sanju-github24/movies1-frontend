// Single source of truth for Watch Party reactions.
// MUST stay in sync with party-worker/src/constants.ts (ids and costs).
import { REACTION_SVG_DATA_URLS } from "./reactionSvgData.js";

export const REACTION_CATALOG = [
  { id: "like", label: "Like", cost: 1, emoji: "👍", effect: "like", color: "#3b82f6" },
  { id: "laugh", label: "Laugh", cost: 1, emoji: "😂", effect: "wobble", color: "#facc15" },
  { id: "wow", label: "Wow", cost: 1, emoji: "😮", effect: "pulse", color: "#38bdf8" },
  { id: "love", label: "Love", cost: 1, emoji: "❤️", effect: "love", color: "#f43f5e" },
  { id: "cry", label: "Cry", cost: 1, emoji: "😢", effect: "cry", color: "#60a5fa" },
  { id: "fire", label: "Fire", cost: 1, emoji: "🔥", effect: "fire", color: "#f97316" },
  { id: "scream", label: "Scream", cost: 2, emoji: "😱", effect: "scream", color: "#ef4444" },
  { id: "clap", label: "Clap", cost: 1, emoji: "👏", effect: "clap", color: "#fbbf24" },
  { id: "mindblown", label: "Mind blown", cost: 2, emoji: "🤯", effect: "mindblown", color: "#a855f7" },
  { id: "skull", label: "Dead", cost: 1, emoji: "💀", effect: "skull", color: "#e2e8f0" },
  { id: "seenoevil", label: "Can't look", cost: 1, emoji: "🙈", effect: "seenoevil", color: "#d97706" },
  { id: "eyes", label: "Eyes", cost: 1, emoji: "👀", effect: "eyes", color: "#94a3b8" },
  { id: "heartEyes", label: "Heart eyes", cost: 1, emoji: "😍", effect: "pulse", color: "#ec4899" },
  { id: "think", label: "Thinking", cost: 1, emoji: "🤔", effect: "think", color: "#eab308" },
  { id: "popcorn", label: "Popcorn", cost: 1, emoji: "🍿", effect: "popcorn", color: "#f59e0b" },
  { id: "joy", label: "Joy", cost: 1, emoji: "🤣", effect: "wobble", color: "#fde047" },
  { id: "cricket", label: "Cricket", cost: 1, emoji: "🏏", effect: "fire", color: "#22c55e" },
];

export const SPORTS_REACTION_IDS = ["cricket", "clap", "scream", "fire", "mindblown", "heartEyes"];

export const REACTION_IDS = REACTION_CATALOG.map((r) => r.id);

export const REACTION_BY_ID = Object.fromEntries(
  REACTION_CATALOG.map((r) => [r.id, r]),
);

export const NATIVE_EMOJI_MAP = Object.fromEntries(
  REACTION_CATALOG.map((r) => [r.id, r.emoji]),
);

export const LEGACY_EMOJI_TO_ID = {
  "👍": "like",
  "😂": "laugh",
  "😮": "wow",
  "❤️": "love",
  "❤": "love",
};

export function resolveReactionId(raw) {
  if (typeof raw !== "string") return null;
  if (REACTION_BY_ID[raw]) return raw;
  return LEGACY_EMOJI_TO_ID[raw] || null;
}

export function getReactionMeta(rawId) {
  const id = resolveReactionId(rawId);
  return id ? REACTION_BY_ID[id] : null;
}

export function reactionArtworkSrc(id) {
  return REACTION_SVG_DATA_URLS[id] || `/reactions/${id}.svg`;
}

// Genre-aware picker rows (Row 1 fixed; Row 2 matched case-insensitively in priority order)
export const PICKER_ROW1_IDS = ["like", "laugh", "wow", "love", "cry", "fire"];

const GENRE_ROW2_RULES = [
  { match: /horror|thriller/i, ids: ["scream", "seenoevil", "skull", "eyes"] },
  { match: /comedy/i, ids: ["joy", "skull", "clap", "popcorn"] },
  { match: /romance|drama/i, ids: ["heartEyes", "cry", "clap", "love"] },
  { match: /action|adventure/i, ids: ["mindblown", "fire", "clap", "wow"] },
  { match: /mystery|sci-?fi|science fiction/i, ids: ["think", "eyes", "mindblown", "wow"] },
];

const DEFAULT_ROW2_IDS = ["popcorn", "clap", "mindblown", "heartEyes"];

export function getPickerRowsForGenres(genres = []) {
  const joined = Array.isArray(genres)
    ? genres.map((g) => (typeof g === "string" ? g : g?.name || "")).join(" ")
    : String(genres || "");
  const matchedRule = GENRE_ROW2_RULES.find((rule) => rule.match.test(joined));
  const rawRow2 = matchedRule ? matchedRule.ids : DEFAULT_ROW2_IDS;
  const row1Set = new Set(PICKER_ROW1_IDS);
  const row2 = rawRow2.filter((id) => !row1Set.has(id));
  return { row1: PICKER_ROW1_IDS, row2 };
}

export const REACTION_COOLDOWN_MS = 300;
export const PICKER_AUTO_CLOSE_MS = 4000;
export const HOLD_DELAY_MS = 350;
export const CHARGE_FILL_MS = 900;

let artworkPreloaded = false;
export function preloadReactionArtwork() {
  if (artworkPreloaded || typeof Image === "undefined") return;
  artworkPreloaded = true;
  for (const item of REACTION_CATALOG) {
    try {
      const img = new Image();
      img.decoding = "async";
      img.src = reactionArtworkSrc(item.id);
    } catch {
      /* ignore image preload failures */
    }
  }
}
