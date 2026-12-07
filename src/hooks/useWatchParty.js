import { useCallback, useEffect, useRef, useState } from "react";

const DEFAULT_PARTY_URL = "https://party.1anchormovies.buzz";
const MEMBER_ID_KEY = "anchorhd_party_member_id";
const HOST_TOKENS_KEY = "anchorhd_party_host_tokens";
const NAME_PREF_KEY = "anchorhd_party_display_name";

function getPartyHttpBase() {
  const raw = String(import.meta.env.VITE_PARTY_URL || DEFAULT_PARTY_URL).trim();
  return raw.replace(/\/+$/, "");
}

function toWsBase(httpBase) {
  if (httpBase.startsWith("https://")) return "wss://" + httpBase.slice(8);
  if (httpBase.startsWith("http://")) return "ws://" + httpBase.slice(7);
  return httpBase;
}

function getOrCreateMemberId() {
  try {
    const existing = sessionStorage.getItem(MEMBER_ID_KEY);
    if (existing) return existing;
    const bytes = new Uint8Array(8);
    if (typeof crypto !== "undefined" && crypto.getRandomValues) {
      crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    const id = "m_" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    sessionStorage.setItem(MEMBER_ID_KEY, id);
    return id;
  } catch {
    return "m_" + Math.random().toString(36).slice(2, 12);
  }
}

function loadHostToken(code) {
  if (!code) return null;
  try {
    const map = JSON.parse(sessionStorage.getItem(HOST_TOKENS_KEY) || "{}") || {};
    return map[String(code).toUpperCase()] || null;
  } catch {
    return null;
  }
}

function saveHostToken(code, token) {
  if (!code || !token) return;
  try {
    const map = JSON.parse(sessionStorage.getItem(HOST_TOKENS_KEY) || "{}") || {};
    map[String(code).toUpperCase()] = token;
    sessionStorage.setItem(HOST_TOKENS_KEY, JSON.stringify(map));
  } catch {
    /* ignore storage unavailable */
  }
}

export function loadSavedPartyName(fallback = "") {
  try {
    return sessionStorage.getItem(NAME_PREF_KEY) || localStorage.getItem(NAME_PREF_KEY) || fallback;
  } catch {
    return fallback;
  }
}

export function savePartyName(name) {
  const cleaned = String(name || "").trim().slice(0, 32);
  if (!cleaned) return;
  try { sessionStorage.setItem(NAME_PREF_KEY, cleaned); } catch { /* ignore */ }
  try { localStorage.setItem(NAME_PREF_KEY, cleaned); } catch { /* ignore */ }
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
    const res = await fetch(`${getPartyHttpBase()}/rooms/${encodeURIComponent(code)}`, {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: data.error || "room_unavailable",
        message: data.message || (res.status === 410 ? "This watch party has ended" : "Watch party not found"),
      };
    }
    const members = data.state?.members || [];
    const full = members.length >= (data.state?.maxMembers || 5);
    return {
      ok: true,
      serverNowMs: data.serverNowMs,
      state: data.state,
      full,
    };
  } catch (err) {
    return { ok: false, error: "network_error", message: err?.message || "Could not reach watch party server" };
  }
}

/**
 * Watch Party sync hook (1–5 members, playback state only).
 * Connects over WebSocket first with a 4s fallback to HTTP polling.
 */
export default function useWatchParty() {
  const memberIdRef = useRef(getOrCreateMemberId());
  const [code, setCode] = useState("");
  const [state, setState] = useState(null);
  const [transport, setTransport] = useState(null); // "ws" | "poll" | null
  const [roomError, setRoomError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [offsetMs, setOffsetMs] = useState(0);
  const [rttMs, setRttMs] = useState(null);

  const codeRef = useRef("");
  const nameRef = useRef(loadSavedPartyName("Guest"));
  const readyRef = useRef(true);
  const wsRef = useRef(null);
  const stateRef = useRef(null);
  const offsetRef = useRef(0);
  const pingBestRef = useRef({ rtt: Infinity, offset: 0 });
  const noticeTimerRef = useRef(null);
  const wsOpenTimeoutRef = useRef(null);
  const pingIntervalRef = useRef(null);
  const pingBurstTimersRef = useRef([]);
  const pollTimerRef = useRef(null);
  const reconnectTimerRef = useRef(null);
  const reconnectAttemptRef = useRef(0);
  const closedByUserRef = useRef(false);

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
    setCode("");
    setState(null);
    setTransport(null);
    setRoomError(null);
    setNotice(null);
  }, [stopAll]);

  const startPollFallback = useCallback((roomCode) => {
    if (closedByUserRef.current || !roomCode) return;
    clearInterval(pollTimerRef.current);
    setTransport("poll");

    const pollOnce = async () => {
      if (closedByUserRef.current || codeRef.current !== roomCode) return;
      const since = stateRef.current?.seq || 0;
      const sent = Date.now();
      try {
        const qs = new URLSearchParams({
          since: String(since),
          memberId: memberIdRef.current,
          name: nameRef.current || "Guest",
        });
        const res = await fetch(`${getPartyHttpBase()}/rooms/${encodeURIComponent(roomCode)}/poll?${qs}`, {
          method: "GET",
          headers: { Accept: "application/json" },
        });
        const recv = Date.now();
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (data.error === "room_full") {
            setRoomError({ code: "room_full", message: "This room is full (5/5)" });
            clearInterval(pollTimerRef.current);
          } else if (res.status === 404 || res.status === 410 || data.error === "room_ended") {
            setRoomError({ code: "room_ended", message: data.message || "This watch party has ended" });
            clearInterval(pollTimerRef.current);
          }
          return;
        }
        if (data.serverNowMs) updateOffsetSample(sent, data.serverNowMs, recv);
        if (data.notice) pushNotice(data.notice);
        if (data.state) setState(data.state);
      } catch {
        /* keep retrying next poll tick */
      }
    };

    pollOnce();
    pollTimerRef.current = setInterval(pollOnce, 1000);
  }, [pushNotice, updateOffsetSample]);

  const connect = useCallback((rawCode, opts = {}) => {
    const cleanCode = String(rawCode || "").trim().toUpperCase();
    if (!cleanCode) return;
    stopAll();
    closedByUserRef.current = false;
    reconnectAttemptRef.current = 0;

    if (opts.name) {
      nameRef.current = String(opts.name).trim().slice(0, 32) || "Guest";
      savePartyName(nameRef.current);
    }
    if (typeof opts.ready === "boolean") {
      readyRef.current = opts.ready;
    }

    codeRef.current = cleanCode;
    setCode(cleanCode);
    setRoomError(null);

    const openSocket = () => {
      if (closedByUserRef.current || codeRef.current !== cleanCode) return;
      clearTimeout(wsOpenTimeoutRef.current);

      let ws;
      try {
        const wsBase = toWsBase(getPartyHttpBase());
        const qs = new URLSearchParams({
          memberId: memberIdRef.current,
          name: nameRef.current || "Guest",
        });
        ws = new WebSocket(`${wsBase}/rooms/${encodeURIComponent(cleanCode)}/ws?${qs}`);
      } catch {
        startPollFallback(cleanCode);
        return;
      }

      wsRef.current = ws;
      let opened = false;

      // Fall back to HTTP polling if WebSocket cannot establish within 4 seconds.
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
          ws.send(JSON.stringify({
            type: "hello",
            memberId: memberIdRef.current,
            name: nameRef.current || "Guest",
            ready: readyRef.current,
            hostToken: loadHostToken(cleanCode),
          }));
        } catch {
          /* ignore hello error */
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
        if (data.type === "error") {
          if (data.error === "room_full") {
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
        if (data.type === "welcome" || data.type === "state") {
          if (data.serverNowMs && !Number.isFinite(pingBestRef.current.rtt)) {
            offsetRef.current = data.serverNowMs - recvMs;
            setOffsetMs(Math.round(offsetRef.current));
          }
          if (data.notice) pushNotice(data.notice);
          if (data.state) setState(data.state);
        }
      };

      ws.onclose = (ev) => {
        clearTimeout(wsOpenTimeoutRef.current);
        clearInterval(pingIntervalRef.current);
        if (closedByUserRef.current || codeRef.current !== cleanCode) return;
        if (ev?.code === 4003) {
          setRoomError({ code: "room_full", message: "This room is full (5/5)" });
          return;
        }
        if (ev?.code === 4000 || ev?.code === 4001 || ev?.code === 4004) {
          setRoomError({ code: "room_ended", message: "This watch party has ended" });
          return;
        }
        // Keep sync alive via poll fallback while attempting WS backoff reconnect.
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
  }, [clearTimers, pushNotice, startClockBurst, startPollFallback, stopAll, updateOffsetSample]);

  const createRoom = useCallback(async ({ title, name, position = 0 }) => {
    const cleanName = String(name || loadSavedPartyName("Host") || "Host").trim().slice(0, 32) || "Host";
    savePartyName(cleanName);
    nameRef.current = cleanName;
    try {
      const res = await fetch(`${getPartyHttpBase()}/rooms`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          memberId: memberIdRef.current,
          hostName: cleanName,
          title,
          position,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.code) {
        return {
          ok: false,
          error: data.error || "create_failed",
          message: data.message || "Could not start watch party",
        };
      }
      saveHostToken(data.code, data.hostToken);
      setState(data.state);
      connect(data.code, { name: cleanName, ready: true });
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
      hostToken: loadHostToken(roomCode),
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
      const res = await fetch(`${getPartyHttpBase()}/rooms/${encodeURIComponent(roomCode)}/act`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          memberId: memberIdRef.current,
          name: nameRef.current,
          hostToken: loadHostToken(roomCode),
          action: msg,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.state) setState(data.state);
      return res.ok;
    } catch {
      return false;
    }
  }, []);

  const sendReady = useCallback((ready) => {
    readyRef.current = Boolean(ready);
    if (!codeRef.current || closedByUserRef.current) return;
    if (readyRef.current === stateRef.current?.members?.find((m) => m.id === memberIdRef.current)?.ready) {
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

  const memberId = memberIdRef.current;
  const members = state?.members || [];
  const isHost = Boolean(state && state.hostId === memberId);
  const canControl = Boolean(state && (state.hostId === memberId || state.controlMode === "everyone"));

  return {
    code,
    state,
    memberId,
    members,
    waitingFor: state?.waitingFor || [],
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
    sendReady,
    computeDesiredPosition: (overrideState, nowMs) =>
      computeDesiredPosition(overrideState || stateRef.current, offsetRef.current, nowMs),
  };
}
