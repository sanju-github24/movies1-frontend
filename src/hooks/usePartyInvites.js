import { useCallback, useEffect, useRef, useState } from "react";
import { getPartyAuthSession } from "../utils/partyAuth";

const DEFAULT_PARTY_URL = "https://party.1anchormovies.buzz";
const POLL_MS = 45_000;

export function partyApiBase() {
  return String(import.meta.env.VITE_PARTY_URL || DEFAULT_PARTY_URL).trim().replace(/\/+$/, "");
}

/**
 * Polls pending in-app Watch Party re-invites for the signed-in user every 45s
 * when the page is visible, plus on load and visibilitychange.
 */
export default function usePartyInvites(enabled = true) {
  const [invites, setInvites] = useState([]);
  const inflightRef = useRef(false);

  const refreshInvites = useCallback(async () => {
    if (!enabled || inflightRef.current) return;
    if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
    inflightRef.current = true;
    try {
      const auth = await getPartyAuthSession();
      if (!auth.loggedIn || !auth.token) {
        setInvites([]);
        return;
      }
      const res = await fetch(`${partyApiBase()}/me/party-invites`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${auth.token}`,
          Accept: "application/json",
        },
      });
      if (!res.ok) return;
      const data = await res.json().catch(() => ({}));
      if (Array.isArray(data.invites)) {
        setInvites(data.invites);
      }
    } catch {
      /* keep silent on transient network drop */
    } finally {
      inflightRef.current = false;
    }
  }, [enabled]);

  const dismissInvite = useCallback(async (inviteId) => {
    if (!inviteId) return;
    setInvites((prev) => prev.filter((x) => x.id !== inviteId && x.code !== inviteId));
    try {
      const auth = await getPartyAuthSession();
      if (!auth.loggedIn || !auth.token) return;
      await fetch(`${partyApiBase()}/me/party-invites/${encodeURIComponent(inviteId)}/dismiss`, {
        method: "POST",
        headers: { Authorization: `Bearer ${auth.token}`, Accept: "application/json" },
      });
    } catch {
      /* already removed locally */
    }
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;
    refreshInvites();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") refreshInvites();
    }, POLL_MS);
    const onVis = () => {
      if (document.visibilityState === "visible") refreshInvites();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [enabled, refreshInvites]);

  return { invites, refreshInvites, dismissInvite };
}
