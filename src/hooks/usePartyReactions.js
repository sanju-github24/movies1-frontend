import { useCallback, useEffect, useRef, useState } from "react";

const MAX_SPRITES = 25;
const COMBO_WINDOW_MS = 1000;
const COOLDOWN_MS = 300;
const PICKER_AUTO_CLOSE_MS = 4000;

/**
 * Manages floating reaction sprites (25 max, 1s combo grouping for 4+ of the same
 * emoji) and the reaction picker cooldown/auto-close timers.
 */
export default function usePartyReactions(sendReactionFn) {
  const [sprites, setSprites] = useState([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [coolingDown, setCoolingDown] = useState(false);

  const recentByEmojiRef = useRef({});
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
        if (!item?.emoji) continue;
        const emoji = item.emoji;
        const winList = (recentByEmojiRef.current[emoji] || []).filter((t) => now - t <= COMBO_WINDOW_MS);
        winList.push(now);
        recentByEmojiRef.current[emoji] = winList;

        // If 4+ of the same emoji arrive within 1s, collapse/upgrade an active burst rather than spawning duplicates.
        if (winList.length >= 4) {
          const existingIdx = next.findIndex((s) => s.emoji === emoji && now - s.createdAt <= COMBO_WINDOW_MS);
          if (existingIdx >= 0) {
            const updated = { ...next[existingIdx], count: Math.max(next[existingIdx].count + 1, winList.length) };
            next[existingIdx] = updated;
            continue;
          }
        }

        const sprite = {
          key: item.id || `${now}_${Math.random().toString(36).slice(2, 8)}`,
          emoji,
          userId: item.from?.userId || "",
          name: item.from?.name || "Member",
          xPct: 74 + Math.random() * 16, // right 24% lane inside container
          durationMs: 2800 + Math.floor(Math.random() * 801),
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

  const pickEmoji = useCallback((emoji) => {
    if (coolingDown) return false;
    setCoolingDown(true);
    clearTimeout(cooldownTimerRef.current);
    cooldownTimerRef.current = setTimeout(() => setCoolingDown(false), COOLDOWN_MS);
    sendRef.current?.(emoji);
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
    pickEmoji,
  };
}
