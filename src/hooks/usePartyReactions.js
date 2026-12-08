import { useState, useRef, useCallback, useEffect } from "react";
import {
  REACTION_BY_ID,
  NATIVE_EMOJI_MAP,
  REACTION_COOLDOWN_MS,
  PICKER_AUTO_CLOSE_MS,
  resolveReactionId,
} from "../components/party/reactionCatalog";
import {
  MOMENT_DISTINCT_USERS,
  MOMENT_WINDOW_MS,
  MOMENT_COOLDOWN_MS,
  MOMENT_GLOW_DURATION_MS,
  SCREAM_VIGNETTE_DURATION_MS,
  getReactionEffectProfile,
} from "../components/party/reactionEffects";

const MAX_ACTIVE_SPRITES = 20;
const COMBO_WINDOW_MS = 1000;

function makeRid() {
  return `r_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function clampIntensity(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n < 1) return 1;
  if (n > 3) return 3;
  return n;
}

/**
 * Manages Watch Party floating reaction sprites, combo merging, room-moment
 * edge glow detection, optimistic local echo deduplication, and reaction picker UI state.
 */
export default function usePartyReactions(sendReaction, options = {}) {
  const {
    cooldownMs = REACTION_COOLDOWN_MS,
    autoCloseMs = PICKER_AUTO_CLOSE_MS,
    simpleEffects = false,
  } = options;

  const [sprites, setSprites] = useState([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [coolingDown, setCoolingDown] = useState(false);
  const [moment, setMoment] = useState(null);

  const lastSentAtRef = useRef(0);
  const cooldownTimerRef = useRef(null);
  const pickerTimerRef = useRef(null);
  const momentTimerRef = useRef(null);
  const lastMomentAtRef = useRef(0);
  const comboWindowRef = useRef(new Map());
  const momentWindowRef = useRef(new Map());
  const simpleEffectsRef = useRef(simpleEffects);
  simpleEffectsRef.current = Boolean(simpleEffects);

  useEffect(() => {
    return () => {
      if (cooldownTimerRef.current) clearTimeout(cooldownTimerRef.current);
      if (pickerTimerRef.current) clearTimeout(pickerTimerRef.current);
      if (momentTimerRef.current) clearTimeout(momentTimerRef.current);
    };
  }, []);

  const pausePickerTimer = useCallback(() => {
    if (pickerTimerRef.current) {
      clearTimeout(pickerTimerRef.current);
      pickerTimerRef.current = null;
    }
  }, []);

  const resetPickerTimer = useCallback(() => {
    if (pickerTimerRef.current) clearTimeout(pickerTimerRef.current);
    pickerTimerRef.current = setTimeout(() => {
      setPickerOpen(false);
      pickerTimerRef.current = null;
    }, autoCloseMs);
  }, [autoCloseMs]);

  const closePicker = useCallback(() => {
    pausePickerTimer();
    setPickerOpen(false);
  }, [pausePickerTimer]);

  const togglePicker = useCallback(() => {
    setPickerOpen((prev) => {
      const next = !prev;
      if (next) {
        resetPickerTimer();
      } else {
        pausePickerTimer();
      }
      return next;
    });
  }, [resetPickerTimer, pausePickerTimer]);

  const removeSprite = useCallback((key) => {
    setSprites((prev) => prev.filter((s) => s.key !== key));
  }, []);

  const maybeTriggerRoomMoment = useCallback((id, senderKey, now) => {
    if (simpleEffectsRef.current) return;
    if (!senderKey) return;

    const entries = (momentWindowRef.current.get(id) || []).filter(
      (entry) => now - entry.at <= MOMENT_WINDOW_MS
    );
    entries.push({ userId: senderKey, at: now });
    momentWindowRef.current.set(id, entries);

    const distinctUsers = new Set(entries.map((entry) => entry.userId));
    if (distinctUsers.size < MOMENT_DISTINCT_USERS) return;
    if (now - lastMomentAtRef.current < MOMENT_COOLDOWN_MS) return;

    lastMomentAtRef.current = now;
    momentWindowRef.current.set(id, []);

    const profile = getReactionEffectProfile(id);
    const durationMs = profile.isScream ? SCREAM_VIGNETTE_DURATION_MS : MOMENT_GLOW_DURATION_MS;
    const momentKey = `m_${now}_${id}`;
    setMoment({
      key: momentKey,
      id,
      glowColor: profile.glowColor,
      isScream: profile.isScream,
      durationMs,
    });

    if (momentTimerRef.current) clearTimeout(momentTimerRef.current);
    momentTimerRef.current = setTimeout(() => {
      setMoment((curr) => (curr && curr.key === momentKey ? null : curr));
      momentTimerRef.current = null;
    }, durationMs + 40);
  }, []);

  const pushReactions = useCallback((items) => {
    if (!Array.isArray(items) || items.length === 0) return;
    const now = Date.now();

    const added = [];
    let mergeComboKey = null;
    let mergeComboCount = 1;
    let mergeIntensity = 1;

    for (const raw of items) {
      if (!raw || typeof raw !== "object") continue;

      const id = resolveReactionId(raw.id ?? raw.emoji ?? "");
      if (!id || !REACTION_BY_ID[id]) continue;

      const intensity = clampIntensity(raw.intensity);
      const senderUserId = raw.from?.userId || "";
      const senderName = raw.from?.name || "Member";

      maybeTriggerRoomMoment(id, senderUserId || senderName, now);

      const recentTimes = (comboWindowRef.current.get(id) || []).filter(
        (ts) => now - ts <= COMBO_WINDOW_MS
      );
      recentTimes.push(now);
      comboWindowRef.current.set(id, recentTimes);

      if (recentTimes.length >= 4) {
        mergeComboKey = id;
        mergeComboCount = recentTimes.length;
        mergeIntensity = Math.max(intensity, mergeIntensity);
      }

      const key = raw.rid || makeRid();
      added.push({
        key,
        id,
        emoji: NATIVE_EMOJI_MAP[id] || "👍",
        intensity,
        userId: senderUserId,
        name: senderName,
        xPct: 72 + Math.random() * 18,
        durationMs: 2600 + Math.floor(Math.random() * 1201),
        count: recentTimes.length >= 4 ? recentTimes.length : 1,
        createdAt: now,
      });
    }

    if (added.length === 0) return;

    setSprites((prev) => {
      let next = [...prev];
      if (mergeComboKey) {
        // Merge recent individual sprites of same id within combo window into one larger burst
        let foundExistingCombo = false;
        next = next.filter((sp) => {
          if (sp.id === mergeComboKey && now - sp.createdAt <= COMBO_WINDOW_MS) {
            if (!foundExistingCombo && sp.count >= 4) {
              foundExistingCombo = true;
              return true;
            }
            return false;
          }
          return true;
        });

        if (foundExistingCombo) {
          next = next.map((sp) =>
            sp.id === mergeComboKey && now - sp.createdAt <= COMBO_WINDOW_MS && sp.count >= 4
              ? {
                  ...sp,
                  count: Math.max(sp.count, mergeComboCount),
                  intensity: Math.max(sp.intensity, mergeIntensity, 2),
                }
              : sp
          );
          const remainingOthers = added.filter((sp) => sp.id !== mergeComboKey);
          next = [...next, ...remainingOthers];
        } else {
          const nonCombo = added.filter((sp) => sp.id !== mergeComboKey);
          const lastComboItem = [...added].reverse().find((sp) => sp.id === mergeComboKey);
          if (lastComboItem) {
            lastComboItem.count = mergeComboCount;
            lastComboItem.intensity = Math.max(lastComboItem.intensity, mergeIntensity, 2);
            next = [...next, ...nonCombo, lastComboItem];
          } else {
            next = [...next, ...nonCombo];
          }
        }
      } else {
        next = [...next, ...added];
      }

      if (next.length > MAX_ACTIVE_SPRITES) {
        next = next.slice(next.length - MAX_ACTIVE_SPRITES);
      }
      return next;
    });
  }, [maybeTriggerRoomMoment]);

  const pickReaction = useCallback(
    (rawId, rawIntensity = 1, userInfo = null) => {
      const id = resolveReactionId(rawId);
      if (!id || !REACTION_BY_ID[id]) return false;

      const now = Date.now();
      if (now - lastSentAtRef.current < cooldownMs) return false;

      lastSentAtRef.current = now;
      setCoolingDown(true);
      if (cooldownTimerRef.current) clearTimeout(cooldownTimerRef.current);
      cooldownTimerRef.current = setTimeout(() => {
        setCoolingDown(false);
        cooldownTimerRef.current = null;
      }, cooldownMs);

      const intensity = clampIntensity(rawIntensity);
      const rid = makeRid();

      // Always pop locally right away even if WS/listener rebinds mid-render; rid deduplicates echo
      pushReactions([
        {
          rid,
          id,
          emoji: NATIVE_EMOJI_MAP[id] || "👍",
          intensity,
          from: {
            userId: userInfo?.userId || "local",
            name: userInfo?.name || "You",
          },
        },
      ]);

      if (typeof sendReaction === "function") {
        sendReaction(id, intensity, rid);
      }
      closePicker();
      return true;
    },
    [cooldownMs, pushReactions, sendReaction, closePicker]
  );

  return {
    sprites,
    moment,
    pickerOpen,
    coolingDown,
    pushReactions,
    removeSprite,
    togglePicker,
    closePicker,
    resetPickerTimer,
    pausePickerTimer,
    pickReaction,
  };
}
