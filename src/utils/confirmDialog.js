let listener = null;
const pendingQueue = [];
let activeReq = null;

export function dispatchNextConfirm() {
  if (activeReq || !pendingQueue.length || !listener) return;
  activeReq = pendingQueue.shift();
  listener(activeReq);
}

export function registerConfirmListener(fn) {
  listener = fn;
  if (fn) dispatchNextConfirm();
  return () => {
    if (listener === fn) listener = null;
  };
}

export function clearActiveConfirm() {
  activeReq = null;
}

/**
 * Promise-based dark in-app confirmation modal replacing native window.confirm / window.prompt.
 * Falls back cleanly if host isn't mounted yet.
 */
export function confirmDialog(options) {
  const opts = typeof options === "string" ? { message: options } : (options || {});
  if (!listener) {
    if (opts.requireWord) {
      return Promise.resolve(
        window.prompt(`${opts.message || "Confirm action"} (Type "${opts.requireWord}" to confirm)`)?.toLowerCase()
          === String(opts.requireWord).toLowerCase()
      );
    }
    return Promise.resolve(window.confirm(opts.message || "Are you sure?"));
  }
  return new Promise((resolve) => {
    pendingQueue.push({
      title: opts.title || (opts.destructive === false ? "Confirm action" : "Confirm deletion"),
      message: opts.message || "Are you sure you want to continue?",
      confirmLabel: opts.confirmLabel || (opts.destructive === false ? "Confirm" : "Delete"),
      cancelLabel: opts.cancelLabel || "Cancel",
      destructive: opts.destructive !== false,
      requireWord: String(opts.requireWord || "").trim(),
      resolve,
    });
    dispatchNextConfirm();
  });
}
