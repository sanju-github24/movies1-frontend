/**
 * Defer non-essential third-party ad script execution until after the initial
 * render has painted and the browser enters idle time (or after a fallback
 * timeout of 2000ms). Guarantees at most one trigger per caller instance and
 * cancels cleanly on unmount.
 */
export function scheduleAfterRender(callback, fallbackMs = 2000) {
  if (typeof window === "undefined") return () => {};

  let cancelled = false;
  let timerId = null;
  let idleId = null;
  let raf1 = null;
  let raf2 = null;

  const run = () => {
    if (cancelled) return;
    callback();
  };

  const queueIdle = () => {
    if (cancelled) return;
    if (typeof window.requestIdleCallback === "function") {
      idleId = window.requestIdleCallback(run, { timeout: fallbackMs });
    } else {
      timerId = window.setTimeout(run, fallbackMs);
    }
  };

  if (typeof window.requestAnimationFrame === "function") {
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(queueIdle);
    });
  } else {
    timerId = window.setTimeout(run, fallbackMs);
  }

  return () => {
    cancelled = true;
    if (raf1 !== null) window.cancelAnimationFrame(raf1);
    if (raf2 !== null) window.cancelAnimationFrame(raf2);
    if (idleId !== null && typeof window.cancelIdleCallback === "function") {
      window.cancelIdleCallback(idleId);
    }
    if (timerId !== null) window.clearTimeout(timerId);
  };
}
