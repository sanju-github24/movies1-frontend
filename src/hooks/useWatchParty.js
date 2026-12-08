import { useCallback, useEffect, useRef, useState } from "react";
import { getPartyAuthSession } from "../utils/partyAuth";
import { NATIVE_EMOJI_MAP, REACTION_BY_ID, resolveReactionId } from "../components/party/reactionCatalog";

const DEFAULT_PARTY_URL = "https://party.1anchormovies.buzz";

function getPartyHttpBase() {
  const raw = String(import.meta.env.VITE_PARTY_URL || DEFAULT_PARTY_URL).trim();
  return raw.replace(/\/+$/, "");
}

function toWsBase(httpBase) {
  if (httpBase.startsWith("https://")) return "wss://" + httpBase.slice(8);
  if (httpBase.startsWith("http://")) return "ws://" + httpBase.slice(7);
  return httpBase;
}

function genClientReactionId() {
  try {
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    return "rx_" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return "rx_" + Math.random().toString(36).slice(2, 10);
  }
}

export function computeDesiredPosition(state, offsetMs = 0, nowMs = Date.now()) {
  if (!state) return 0;
  const estServerNow = nowMs + offsetMs;
  if (state.startAtServerMs != null && estServerNow < state.startAtServerMs) {
    return Math.max(0, Number(state.position) || 0);
  }
  if (!state.playing) {
    return Math.max(0, Number(state.position) || 0);
  }
  const anchor = Number(state.anchorTimeMs) || estServerNow;
  const elapsed = Math.max(0, (estServerNow - anchor) / 1000);
  const rate = Number(state.rate) || 1;
  return Math.max(0, (Number(state.position) || 0) + elapsed * rate);
}

export async function fetchPartySummary(rawCode) {
  const code = String(rawCode || "").trim().toUpperCase();
  if (!code) return { ok: false, error: "invalid_code", message: "Invalid room code" };
  try {
    const auth = await getPartyAuthSession();
    if (!auth.loggedIn || !auth.token) {
      return { ok: false, status: 401, error: "unauthorized", message: "Please sign in to join" };
    }
    const res = await fetch(`${getPartyHttpBase()}/rooms/${encodeURIComponent(code)}`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${auth.token}`,
        Accept: "application/json",
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: data.error || "room_unavailable",
        message:
          data.message ||
          (res.status === 401
            ? "Please sign in again"
            : res.status === 410
              ? "This watch party has ended"
              : "Watch party not found"),
      };
    }
    const members = data.state?.members || [];
    const alreadyMember = members.some((m) => m.id === auth.userId);
    const full = !alreadyMember && members.length >= (data.state?.maxMembers || 5);
    return {
      ok: true,
      serverNowMs: data.serverNowMs,
      state: data.state,
      full,
      auth,
    };
  } catch (err) {
    return { ok: false, error: "network_error", message: err?.message || "Could not reach watch party server" };
  }
}

/**
 * Watch Party sync hook (1–5 authenticated members).
 * Uses verified auth -> one-time 60s ?ticket= for WS -> HTTP poll fallback -> silent token refresh.
 */
export default function useWatchParty({ onReactions } = {}) {
  const [userId, setUserId] = useState("");
  const [code, setCode] = useState("");
  const [state, setState] = useState(null);
  const [transport, setTransport] = useState(null); // "ws" | "poll" | null
  const [roomError, setRoomError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [joinedAtInfo, setJoinedAtInfo] = useState(null); // { position, title }
  const [offsetMs, setOffsetMs] = useState(0);
  const [rttMs, setRttMs] = useState(null);

  const codeRef = useRef("");
  const userIdRef = useRef("");
  const userProfileRef = useRef({ userId: "", name: "Member", avatar: "" });
  const readyRef = useRef(true);
  const wsRef = useRef(null);
  const stateRef = useRef(null);
  const offsetRef = useRef(0);
  const onReactionsRef = useRef(onReactions);
  onReactionsRef.current = onReactions;

  const pingBestRef = useRef({ rtt: Infinity, offset: 0 });
  const noticeTimerRef = useRef(null);
  const wsOpenTimeoutRef = useRef(null);
  const pingIntervalRef = useRef(null);
  const pingBurstTimersRef = useRef([]);
  const pollTimerRef = useRef(null);
  const reconnectTimerRef = useRef(null);
  const reconnectAttemptRef = useRef(0);
  const closedByUserRef = useRef(false);
  const joinedShownRef = useRef("");
  const seenReactionIdsRef = useRef(new Set());
  const handleIncomingReactionsRef = useRef(null);

  stateRef.current = state;

  const pushNotice = useCallback((msg) => {
    if (!msg) return;
    clearTimeout(noticeTimerRef.current);
    setNotice(msg);
    noticeTimerRef.current = setTimeout(() => setNotice(null), 4000);
  }, []);

  const updateOffsetSample = useCallback((clientSentMs, serverNowMs, clientRecvMs = Date.now()) => {
    if (!Number.isFinite(serverNowMs) || !Number.isFinite(clientSentMs)) return;
    const rtt = Math.max(0, clientRecvMs - clientSentMs);
    const estOffset = serverNowMs + rtt / 2 - clientRecvMs;
    if (rtt <= pingBestRef.current.rtt || pingBestRef.current.rtt === Infinity) {
      pingBestRef.current = { rtt, offset: estOffset };
      offsetRef.current = estOffset;
      setOffsetMs(Math.round(estOffset));
      setRttMs(Math.round(rtt));
    }
  }, []);

  const clearTimers = useCallback(() => {
    clearTimeout(wsOpenTimeoutRef.current);
    clearInterval(pingIntervalRef.current);
    clearInterval(pollTimerRef.current);
    clearTimeout(reconnectTimerRef.current);
    for (const t of pingBurstTimersRef.current) clearTimeout(t);
    pingBurstTimersRef.current = [];
  }, []);

  const sendClockPing = useCallback((ws) => {
    try {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "ping", clientSentMs: Date.now() }));
      }
    } catch {
      /* ignore ping send error */
    }
  }, []);

  const startClockBurst = useCallback((ws) => {
    for (const t of pingBurstTimersRef.current) clearTimeout(t);
    pingBurstTimersRef.current = [];
    pingBestRef.current = { rtt: Infinity, offset: offsetRef.current };
    for (let i = 0; i < 5; i++) {
      const id = setTimeout(() => sendClockPing(ws), i * 160);
      pingBurstTimersRef.current.push(id);
    }
  }, [sendClockPing]);

  const stopAll = useCallback(() => {
    closedByUserRef.current = true;
    clearTimers();
    if (wsRef.current) {
      try {
        wsRef.current.onopen = null;
        wsRef.current.onmessage = null;
        wsRef.current.onclose = null;
        wsRef.current.onerror = null;
        wsRef.current.close(1000, "client_leave");
      } catch {
        /* ignore ws close error */
      }
      wsRef.current = null;
    }
  }, [clearTimers]);

  const disconnect = useCallback(() => {
    stopAll();
    codeRef.current = "";
    joinedShownRef.current = "";
    setCode("");
    setState(null);
    setTransport(null);
    setRoomError(null);
    setNotice(null);
    setJoinedAtInfo(null);
  }, [stopAll]);

  const requestTicket = useCallback(async (roomCode) => {
    const auth = await getPartyAuthSession();
    if (!auth.loggedIn || !auth.token) {
      return { ok: false, status: 401, error: "unauthorized", message: "Please sign in again" };
    }
    userIdRef.current = auth.userId;
    userProfileRef.current = auth;
    setUserId(auth.userId);

    const res = await fetch(`${getPartyHttpBase()}/rooms/${encodeURIComponent(roomCode)}/ticket`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${auth.token}`,
        Accept: "application/json",
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: data.error || "ticket_failed",
        message: data.message || (res.status === 401 ? "Please sign in again" : "Could not connect to party"),
      };
    }
    if (data.userId) {
      userIdRef.current = data.userId;
      setUserId(data.userId);
    }
    return { ok: true, ticket: data.ticket, auth };
  }, []);

  const startPollFallback = useCallback((roomCode, initialTicket = "") => {
    if (closedByUserRef.current || !roomCode) return;
    clearInterval(pollTimerRef.current);
    setTransport("poll");
    let ticketForOnce = initialTicket;
    let reactionSinceMs = Date.now() - 1000;

    const pollOnce = async () => {
      if (closedByUserRef.current || codeRef.current !== roomCode) return;
      const since = stateRef.current?.seq || 0;
      const sent = Date.now();
      try {
        const auth = await getPartyAuthSession();
        if (!auth.loggedIn || !auth.token) {
          setRoomError({ code: "auth_expired", message: "Please sign in again" });
          clearInterval(pollTimerRef.current);
          return;
        }
        const headers = { Authorization: `Bearer ${auth.token}`, Accept: "application/json" };
        const qs = new URLSearchParams({ since: String(since), rSince: String(reactionSinceMs) });
        if (ticketForOnce) {
          qs.set("ticket", ticketForOnce);
          ticketForOnce = "";
        }
        const res = await fetch(`${getPartyHttpBase()}/rooms/${encodeURIComponent(roomCode)}/poll?${qs}`, {
          method: "GET",
          headers,
        });
        const recv = Date.now();
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (res.status === 401) {
            setRoomError({ code: "auth_expired", message: "Please sign in again" });
            clearInterval(pollTimerRef.current);
          } else if (data.error === "room_full") {
            setRoomError({ code: "room_full", message: "This room is full (5/5)" });
            clearInterval(pollTimerRef.current);
          } else if (res.status === 404 || res.status === 410 || data.error === "room_ended") {
            setRoomError({ code: "room_ended", message: data.message || "This watch party has ended" });
            clearInterval(pollTimerRef.current);
          }
          return;
        }
        if (data.userId) {
          userIdRef.current = data.userId;
          setUserId(data.userId);
        }
        if (data.joinedAtPosition > 30 && data.state?.playing && joinedShownRef.current !== roomCode) {
          joinedShownRef.current = roomCode;
          setJoinedAtInfo({ position: data.joinedAtPosition, title: data.state?.title });
        }
        if (data.serverNowMs) {
          updateOffsetSample(sent, data.serverNowMs, recv);
          reactionSinceMs = data.serverNowMs;
        } else {
          reactionSinceMs = recv;
        }
        if (Array.isArray(data.reactions) && data.reactions.length > 0) {
          handleIncomingReactionsRef.current?.(data.reactions);
        }
        if (data.notice) pushNotice(data.notice);
        if (data.state) setState(data.state);
      } catch {
        /* keep retrying next poll tick */
      }
    };

    pollOnce();
    pollTimerRef.current = setInterval(pollOnce, 1000);
  }, [pushNotice, updateOffsetSample]);

  const handleIncomingReactions = useCallback((items) => {
    if (!Array.isArray(items) || items.length === 0) return;
    const fresh = [];
    for (const item of items) {
      if (!item) continue;
      const resolvedId =
        resolveReactionId(item.id) ||
        resolveReactionId(item.emoji) ||
        resolveReactionId(item.reaction);
      if (!resolvedId) continue;
      const uniqueId =
        item.rid ||
        item.clientRid ||
        (typeof item.id === "string" && !REACTION_BY_ID[item.id] ? item.id : "");
      if (uniqueId && seenReactionIdsRef.current.has(uniqueId)) continue;
      if (uniqueId) {
        seenReactionIdsRef.current.add(uniqueId);
        if (seenReactionIdsRef.current.size > 200) {
          const oldest = seenReactionIdsRef.current.values().next().value;
          seenReactionIdsRef.current.delete(oldest);
        }
      }
      fresh.push({
        rid: uniqueId || `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        id: resolvedId,
        intensity: Math.min(3, Math.max(1, Number(item.intensity) || 1)),
        from: item.from || { userId: "", name: "Member" },
      });
    }
    if (fresh.length > 0) onReactionsRef.current?.(fresh);
  }, []);
  handleIncomingReactionsRef.current = handleIncomingReactions;

  const connect = useCallback((rawCode, opts = {}) => {
    const cleanCode = String(rawCode || "").trim().toUpperCase();
    if (!cleanCode) return;
    stopAll();
    closedByUserRef.current = false;
    reconnectAttemptRef.current = 0;

    if (typeof opts.ready === "boolean") {
      readyRef.current = opts.ready;
    }

    codeRef.current = cleanCode;
    setCode(cleanCode);
    setRoomError(null);
    setJoinedAtInfo(null);

    const openSocket = async () => {
      if (closedByUserRef.current || codeRef.current !== cleanCode) return;
      clearTimeout(wsOpenTimeoutRef.current);

      const ticketRes = await requestTicket(cleanCode);
      if (closedByUserRef.current || codeRef.current !== cleanCode) return;
      if (!ticketRes.ok) {
        if (ticketRes.status === 401 || ticketRes.error === "unauthorized") {
          closedByUserRef.current = true;
          setRoomError({ code: "auth_expired", message: "Please sign in again" });
        } else if (ticketRes.error === "room_full") {
          closedByUserRef.current = true;
          setRoomError({ code: "room_full", message: ticketRes.message || "This room is full (5/5)" });
        } else if (ticketRes.error === "room_ended" || ticketRes.error === "room_not_found") {
          closedByUserRef.current = true;
          setRoomError({ code: ticketRes.error, message: ticketRes.message || "This watch party has ended" });
        } else {
          startPollFallback(cleanCode);
        }
        return;
      }

      let ws;
      try {
        const wsBase = toWsBase(getPartyHttpBase());
        ws = new WebSocket(`${wsBase}/rooms/${encodeURIComponent(cleanCode)}/ws?ticket=${encodeURIComponent(ticketRes.ticket)}`);
      } catch {
        startPollFallback(cleanCode, ticketRes.ticket);
        return;
      }

      wsRef.current = ws;
      let opened = false;

      wsOpenTimeoutRef.current = setTimeout(() => {
        if (!opened && !closedByUserRef.current) {
          startPollFallback(cleanCode);
        }
      }, 4000);

      ws.onopen = () => {
        opened = true;
        reconnectAttemptRef.current = 0;
        clearTimeout(wsOpenTimeoutRef.current);
        clearInterval(pollTimerRef.current);
        setTransport("ws");
        try {
          ws.send(JSON.stringify({ type: "ready", ready: readyRef.current }));
        } catch {
          /* ignore */
        }
        startClockBurst(ws);
        clearInterval(pingIntervalRef.current);
        pingIntervalRef.current = setInterval(() => startClockBurst(ws), 30_000);
      };

      ws.onmessage = (evt) => {
        const recvMs = Date.now();
        let data;
        try {
          data = JSON.parse(evt.data);
        } catch {
          return;
        }
        if (!data || typeof data !== "object") return;

        if (data.type === "pong") {
          updateOffsetSample(data.clientSentMs, data.serverNowMs, recvMs);
          return;
        }
        if (data.type === "reactions") {
          handleIncomingReactions(data.items);
          return;
        }
        if (data.type === "reaction") {
          handleIncomingReactions(data.item ? [data.item] : [data]);
          return;
        }
        if (data.type === "error") {
          if (data.error === "joined_elsewhere") {
            closedByUserRef.current = true;
            setRoomError({ code: "joined_elsewhere", message: data.message || "Joined in another tab or window" });
            clearTimers();
          } else if (data.error === "room_full") {
            closedByUserRef.current = true;
            setRoomError({ code: "room_full", message: data.message || "This room is full (5/5)" });
            clearTimers();
          } else if (data.error === "room_ended" || data.error === "room_not_found") {
            closedByUserRef.current = true;
            setRoomError({ code: data.error, message: data.message || "This watch party has ended" });
            clearTimers();
          }
          if (data.state) setState(data.state);
          return;
        }
        if (data.type === "ended") {
          closedByUserRef.current = true;
          if (data.state) setState(data.state);
          setRoomError({ code: "room_ended", message: "This watch party has ended" });
          clearTimers();
          return;
        }
        if (data.type === "welcome" || data.type === "state" || data.type === "hostChanged") {
          if (data.userId) {
            userIdRef.current = data.userId;
            setUserId(data.userId);
          }
          if (data.serverNowMs && !Number.isFinite(pingBestRef.current.rtt)) {
            offsetRef.current = data.serverNowMs - recvMs;
            setOffsetMs(Math.round(offsetRef.current));
          }
          if (
            data.type === "welcome" &&
            data.joinedAtPosition > 30 &&
            data.state?.playing &&
            data.userId !== data.state?.hostId &&
            joinedShownRef.current !== cleanCode
          ) {
            joinedShownRef.current = cleanCode;
            setJoinedAtInfo({ position: data.joinedAtPosition, title: data.state?.title });
          }
          if (data.notice) pushNotice(data.notice);
          if (data.state) setState(data.state);
        }
      };

      ws.onclose = (ev) => {
        clearTimeout(wsOpenTimeoutRef.current);
        clearInterval(pingIntervalRef.current);
        if (closedByUserRef.current || codeRef.current !== cleanCode) return;
        if (ev?.code === 4009) {
          closedByUserRef.current = true;
          setRoomError({ code: "joined_elsewhere", message: "Joined in another tab or window" });
          clearTimers();
          return;
        }
        if (ev?.code === 4003) {
          closedByUserRef.current = true;
          setRoomError({ code: "room_full", message: "This room is full (5/5)" });
          return;
        }
        if (ev?.code === 4000 || ev?.code === 4001 || ev?.code === 4004) {
          closedByUserRef.current = true;
          setRoomError({ code: "room_ended", message: "This watch party has ended" });
          return;
        }
        // Keep sync alive via poll fallback while attempting WS backoff reconnect + fresh ticket
        startPollFallback(cleanCode);
        const attempt = reconnectAttemptRef.current;
        reconnectAttemptRef.current = Math.min(attempt + 1, 5);
        const delay = Math.min(20_000, 1500 * Math.pow(2, attempt));
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = setTimeout(openSocket, delay);
      };

      ws.onerror = () => {
        /* handled by onclose / 4s timeout fallback */
      };
    };

    openSocket();
  }, [clearTimers, handleIncomingReactions, pushNotice, requestTicket, startClockBurst, startPollFallback, stopAll, updateOffsetSample]);

  const createRoom = useCallback(async ({ title, position = 0 }) => {
    try {
      const auth = await getPartyAuthSession();
      if (!auth.loggedIn || !auth.token) {
        return { ok: false, error: "unauthorized", message: "Please sign in to start a party" };
      }
      userIdRef.current = auth.userId;
      userProfileRef.current = auth;
      setUserId(auth.userId);

      const res = await fetch(`${getPartyHttpBase()}/rooms`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${auth.token}`,
          Accept: "application/json",
        },
        body: JSON.stringify({ title, position }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.code) {
        return {
          ok: false,
          error: data.error || "create_failed",
          message: data.message || "Could not start watch party",
        };
      }
      if (data.userId) {
        userIdRef.current = data.userId;
        setUserId(data.userId);
      }
      setState(data.state);
      connect(data.code, { ready: true });
      return { ok: true, code: data.code, state: data.state };
    } catch (err) {
      return { ok: false, error: "network_error", message: err?.message || "Watch party server unreachable" };
    }
  }, [connect]);

  const sendAction = useCallback(async (type, payload = {}) => {
    const roomCode = codeRef.current;
    if (!roomCode || closedByUserRef.current) return false;
    const msg = {
      type,
      ...payload,
      seq: stateRef.current?.seq ?? 0,
    };
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify(msg));
        return true;
      } catch {
        /* fall through to HTTP act */
      }
    }
    try {
      const auth = await getPartyAuthSession();
      if (!auth.loggedIn || !auth.token) return false;
      const res = await fetch(`${getPartyHttpBase()}/rooms/${encodeURIComponent(roomCode)}/act`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${auth.token}`,
          Accept: "application/json",
        },
        body: JSON.stringify({ action: msg }),
      });
      if (res.status === 401) {
        setRoomError({ code: "auth_expired", message: "Please sign in again" });
        return false;
      }
      const data = await res.json().catch(() => ({}));
      if (data.state) setState(data.state);
      return res.ok;
    } catch {
      return false;
    }
  }, []);

  const sendReaction = useCallback((rawId, intensity = 1, preGeneratedRid = "") => {
    if (!codeRef.current || closedByUserRef.current) return null;
    const id = resolveReactionId(rawId);
    if (!id) return null;
    const clamped = Math.min(3, Math.max(1, Math.round(Number(intensity) || 1)));
    const rid = preGeneratedRid || genClientReactionId();
    if (preGeneratedRid) {
      // Caller already showed optimistic sprite; record rid so incoming server echo skips duplicate
      seenReactionIdsRef.current.add(rid);
      if (seenReactionIdsRef.current.size > 200) {
        const oldest = seenReactionIdsRef.current.values().next().value;
        seenReactionIdsRef.current.delete(oldest);
      }
    } else {
      // Optimistic emission (deduped cleanly when server batch echoes the same rid)
      handleIncomingReactions([{
        rid,
        id,
        intensity: clamped,
        from: { userId: userIdRef.current, name: userProfileRef.current?.name || "You" },
      }]);
    }
    sendAction("react", {
      id,
      emoji: NATIVE_EMOJI_MAP[id] || id,
      intensity: clamped,
      rid,
    });
    return rid;
  }, [handleIncomingReactions, sendAction]);

  const sendReady = useCallback((ready) => {
    readyRef.current = Boolean(ready);
    if (!codeRef.current || closedByUserRef.current) return;
    if (readyRef.current === stateRef.current?.members?.find((m) => m.id === userIdRef.current)?.ready) {
      return;
    }
    sendAction("ready", { ready: readyRef.current });
  }, [sendAction]);

  useEffect(() => () => {
    closedByUserRef.current = true;
    clearTimeout(noticeTimerRef.current);
    clearTimers();
    if (wsRef.current) {
      try { wsRef.current.close(1000, "unmount"); } catch { /* ignore */ }
      wsRef.current = null;
    }
  }, [clearTimers]);

  const setReactionListener = useCallback((fn) => {
    onReactionsRef.current = fn;
  }, []);

  const currentUserId = userId || userIdRef.current;
  const members = state?.members || [];
  const isHost = Boolean(state && currentUserId && state.hostId === currentUserId);
  const canControl = Boolean(
    state && currentUserId && (state.hostId === currentUserId || state.controlMode === "everyone"),
  );

  return {
    code,
    state,
    userId: currentUserId,
    memberId: currentUserId,
    members,
    waitingFor: state?.waitingFor || [],
    readyCheck: state?.readyCheck || null,
    joinedAtInfo,
    dismissJoinedAt: () => setJoinedAtInfo(null),
    isHost,
    canControl,
    controlMode: state?.controlMode || "host",
    active: Boolean(code && state && !state.ended && !roomError),
    ended: Boolean(state?.ended || roomError?.code === "room_ended"),
    transport,
    roomError,
    notice,
    offsetMs,
    rttMs,
    createRoom,
    connect,
    disconnect,
    sendAction,
    sendReaction,
    sendReady,
    startReadyCheck: () => sendAction("readyCheckStart"),
    answerReadyCheck: (id, ready) => sendAction("readyCheckAnswer", { id, ready }),
    startReadyCheckNow: () => sendAction("readyCheckGo"),
    cancelReadyCheck: () => sendAction("readyCheckCancel"),
    transferHost: (toUserId) => sendAction("transferHost", { toUserId }),
    setReactionListener,
    computeDesiredPosition: (overrideState, nowMs) =>
      computeDesiredPosition(overrideState || stateRef.current, offsetRef.current, nowMs),
  };
}
