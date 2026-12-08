import { useCallback, useEffect, useRef, useState } from "react";
import {
  NATIVE_EMOJI_MAP,
  PICKER_AUTO_CLOSE_MS,
  REACTION_COOLDOWN_MS,
  resolveReactionId,
} from "../components/party/reactionCatalog";

const MAX_SPRITES = 25;
const COMBO_WINDOW_MS = 1000;

/**
 * Manages floating reaction sprites (25 max, 1s combo grouping for 4+ of the same
 * id) and the reaction picker cooldown/auto-close timers.
 */
export default function usePartyReactions(sendReactionFn) {
  const [sprites, setSprites] = useState([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [coolingDown, setCoolingDown] = useState(false);

  const recentByIdRef = useRef({});
  const pickerTimerRef = useRef(null);
  const cooldownTimerRef = useRef(null);
  const sendRef = useRef(sendReactionFn);
  sendRef.current = sendReactionFn;

  useEffect(() => () => {
    clearTimeout(pickerTimerRef.current);
    clearTimeout(cooldownTimerRef.current);
  }, []);

  const pushReactions = useCallback((items) => {
    if (!Array.isArray(items) || items.length === 0) return;
    const now = Date.now();
    setSprites((prev) => {
      let next = [...prev];
      for (const item of items) {
        const id = resolveReactionId(item?.id) || resolveReactionId(item?.emoji);
        if (!id) continue;
        const emoji = NATIVE_EMOJI_MAP[id] || item.emoji || "👍";
        const intensity = Math.min(3, Math.max(1, Math.round(Number(item.intensity) || 1)));
        const winList = (recentByIdRef.current[id] || []).filter((t) => now - t <= COMBO_WINDOW_MS);
        winList.push(now);
        recentByIdRef.current[id] = winList;

        // If 4+ of the same id arrive within 1s, collapse/upgrade an active burst rather than spawning duplicates.
        if (winList.length >= 4) {
          const existingIdx = next.findIndex((s) => s.id === id && now - s.createdAt <= COMBO_WINDOW_MS);
          if (existingIdx >= 0) {
            const updated = {
              ...next[existingIdx],
              count: Math.max(next[existingIdx].count + 1, winList.length),
              intensity: Math.max(next[existingIdx].intensity || 1, intensity),
            };
            next[existingIdx] = updated;
            continue;
          }
        }

        const sprite = {
          key: item.rid || `${now}_${Math.random().toString(36).slice(2, 8)}`,
          id,
          emoji,
          intensity,
          userId: item.from?.userId || "",
          name: item.from?.name || "Member",
          xPct: 74 + Math.random() * 16,
          durationMs: 2600 + Math.floor(Math.random() * 1201),
          count: winList.length >= 4 ? winList.length : 1,
          createdAt: now,
        };
        next.push(sprite);
        if (next.length > MAX_SPRITES) {
          next = next.slice(next.length - MAX_SPRITES);
        }
      }
      return next;
    });
  }, []);

  const removeSprite = useCallback((key) => {
    setSprites((prev) => prev.filter((s) => s.key !== key));
  }, []);

  const closePicker = useCallback(() => {
    clearTimeout(pickerTimerRef.current);
    setPickerOpen(false);
  }, []);

  const resetPickerTimer = useCallback(() => {
    clearTimeout(pickerTimerRef.current);
    pickerTimerRef.current = setTimeout(() => setPickerOpen(false), PICKER_AUTO_CLOSE_MS);
  }, []);

  const togglePicker = useCallback(() => {
    setPickerOpen((was) => {
      clearTimeout(pickerTimerRef.current);
      const next = !was;
      if (next) {
        pickerTimerRef.current = setTimeout(() => setPickerOpen(false), PICKER_AUTO_CLOSE_MS);
      }
      return next;
    });
  }, []);

  const pickReaction = useCallback((rawId, intensity = 1) => {
    if (coolingDown) return false;
    const id = resolveReactionId(rawId);
    if (!id) return false;
    setCoolingDown(true);
    clearTimeout(cooldownTimerRef.current);
    cooldownTimerRef.current = setTimeout(() => setCoolingDown(false), REACTION_COOLDOWN_MS);
    sendRef.current?.(id, intensity);
    clearTimeout(pickerTimerRef.current);
    setPickerOpen(false);
    return true;
  }, [coolingDown]);

  return {
    sprites,
    pickerOpen,
    coolingDown,
    pushReactions,
    removeSprite,
    togglePicker,
    closePicker,
    resetPickerTimer,
    pickReaction,
    pickEmoji: pickReaction,
  };
}
