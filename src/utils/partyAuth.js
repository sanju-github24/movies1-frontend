import { supabase } from "./supabaseClient";
import { readProfiles } from "./profiles";

export const PARTY_RETURN_KEY = "party_return";

export const REACTION_EMOJIS = ["👍", "😂", "😮", "❤️"];

const CHIP_PALETTE = [
  "#3b82f6",
  "#8b5cf6",
  "#ec4899",
  "#f59e0b",
  "#10b981",
  "#06b6d4",
  "#ef4444",
  "#6366f1",
];

export function userColorFromId(userId) {
  const s = String(userId || "u");
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return CHIP_PALETTE[Math.abs(h) % CHIP_PALETTE.length];
}

export function userInitials(name) {
  const parts = String(name || "?").trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return String(parts[0] || "?").slice(0, 2).toUpperCase();
}

/**
 * Resolves the currently signed-in user session for Watch Party auth.
 * Uses Supabase Auth first (and refreshes nearly-expired tokens), with fallback
 * to legacy localStorage token auth when present.
 */
export async function getPartyAuthSession() {
  try {
    let { data } = await supabase.auth.getSession();
    let session = data?.session || null;

    if (session?.expires_at && session.expires_at * 1000 - Date.now() < 60_000) {
      try {
        const refreshed = await supabase.auth.refreshSession();
        if (refreshed?.data?.session) session = refreshed.data.session;
      } catch {
        /* caller will treat expired session gracefully */
      }
    }

    if (session?.access_token && session?.user) {
      const { list, active } = readProfiles(session.user);
      const prof = list.find((p) => p.id === active) || list[0];
      const fallbackName =
        session.user.user_metadata?.full_name ||
        (session.user.email ? session.user.email.split("@")[0] : "Member");
      return {
        loggedIn: true,
        token: session.access_token,
        userId: session.user.id,
        name: prof?.name || fallbackName || "Member",
        avatar: prof?.avatar || "smile-blue",
        email: session.user.email || "",
        provider: "supabase",
      };
    }
  } catch {
    /* ignore supabase unavailable */
  }

  try {
    const token = localStorage.getItem("token");
    const isLoggedIn = localStorage.getItem("isLoggedIn") === "true";
    const userRaw = localStorage.getItem("userData");
    const userData = userRaw ? JSON.parse(userRaw) : null;
    if (token && isLoggedIn) {
      return {
        loggedIn: true,
        token,
        userId: String(userData?._id || userData?.id || userData?.email || "user"),
        name: userData?.name || (userData?.email ? userData.email.split("@")[0] : "Member"),
        avatar: "smile-blue",
        email: userData?.email || "",
        provider: "legacy",
      };
    }
  } catch {
    /* ignore storage error */
  }

  return { loggedIn: false, token: "", userId: "", name: "", avatar: "", email: "", provider: null };
}

export function buildLoginReturnUrl(targetPath) {
  const safe = typeof targetPath === "string" && /^\/(?!\/)/.test(targetPath) ? targetPath : "/";
  try {
    sessionStorage.setItem(PARTY_RETURN_KEY, safe);
  } catch {
    /* ignore sessionStorage unavailable */
  }
  const qs = new URLSearchParams({ next: safe, returnTo: safe });
  return `/auth?${qs.toString()}`;
}

export function consumePartyReturnPath() {
  try {
    const v = sessionStorage.getItem(PARTY_RETURN_KEY);
    if (v && /^\/(?!\/)/.test(v)) {
      sessionStorage.removeItem(PARTY_RETURN_KEY);
      return v;
    }
  } catch {
    /* ignore */
  }
  return null;
}
