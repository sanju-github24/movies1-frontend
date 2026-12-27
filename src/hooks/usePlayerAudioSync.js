import { useCallback, useEffect, useRef } from "react";

const audioSigOf = (info) => {
  if (!info || typeof info !== "object") return "";
  if (!info.multiLang) return "0";
  const code = typeof info.audioLang === "string" ? info.audioLang.trim() : "";
  if (!code) return "";
  return `1|${code}`;
};

/**
 * Shared coordinator between VideoPlayer's `onAudioInfo` / `onProgress` callbacks
 * and `useContinueWatching().save`.
 * - Keeps the latest audio info in a ref.
 * - Omits language fields before language is known (never overwrites with null/empty).
 * - Immediately saves (bypassing 10s throttle) when a new language is reported,
 *   once duration is known and playback time >= 5s.
 */
export function usePlayerAudioSync({
  initialAudioLang = "",
  initialMultiLang = false,
  canSave,
  buildItem,
  save,
  onProgressTick = null,
}) {
  const audioInfoRef = useRef(null);
  const lastProgressRef = useRef({ time: 0, duration: 0 });
  const savedLangSigRef = useRef(
    initialMultiLang && initialAudioLang ? `1|${String(initialAudioLang).trim()}` : ""
  );

  const canSaveRef = useRef(canSave);
  canSaveRef.current = canSave;
  const buildItemRef = useRef(buildItem);
  buildItemRef.current = buildItem;
  const saveRef = useRef(save);
  saveRef.current = save;
  const onTickRef = useRef(onProgressTick);
  onTickRef.current = onProgressTick;

  useEffect(() => {
    if (initialMultiLang && initialAudioLang && !audioInfoRef.current) {
      savedLangSigRef.current = `1|${String(initialAudioLang).trim()}`;
    } else if (!initialMultiLang && !audioInfoRef.current) {
      savedLangSigRef.current = "";
    }
  }, [initialAudioLang, initialMultiLang]);

  const attachAudio = useCallback((baseItem, info) => {
    if (!baseItem) return null;
    if (!info) return baseItem;
    if (!info.multiLang) return { ...baseItem, multiLang: false };
    if (!info.audioLang) return baseItem;
    return {
      ...baseItem,
      audioLang: info.audioLang,
      ...(info.audioLabel ? { audioLabel: info.audioLabel } : {}),
      multiLang: true,
    };
  }, []);

  const handleAudioInfo = useCallback((info) => {
    audioInfoRef.current = info || null;
    const sig = audioSigOf(info);
    if (!sig || sig === savedLangSigRef.current) return;

    const { time, duration } = lastProgressRef.current;
    if (time >= 0 && duration > 0) {
      onTickRef.current?.(time, duration, { languageChanged: true }, audioInfoRef.current);
    }
    if (!canSaveRef.current(time, duration)) return;

    const base = buildItemRef.current(time, duration);
    const payload = attachAudio(base, info);
    if (!payload) return;
    const res = saveRef.current(payload, { immediate: true });
    if (res !== null) savedLangSigRef.current = sig;
  }, [attachAudio]);

  const handleProgressWithAudio = useCallback((time, duration, opts = {}) => {
    const info = audioInfoRef.current;
    onTickRef.current?.(time, duration, opts, info);
    lastProgressRef.current = { time, duration };
    if (!canSaveRef.current(time, duration)) return;

    const base = buildItemRef.current(time, duration);
    if (!base) return;
    const sig = audioSigOf(info);
    const isNewLang = Boolean(sig && sig !== savedLangSigRef.current);

    const payload = attachAudio(base, info);
    const res = saveRef.current(payload, { immediate: Boolean(opts?.immediate) || isNewLang });
    if (res !== null && sig) {
      savedLangSigRef.current = sig;
    }
  }, [attachAudio]);

  return { audioInfoRef, handleAudioInfo, handleProgressWithAudio };
}
