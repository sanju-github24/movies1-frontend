import React, { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, X } from "lucide-react";
import { clearActiveConfirm, dispatchNextConfirm, registerConfirmListener } from "../utils/confirmDialog";
import { useMobileBackHandler } from "../utils/mobileBackStack";

export function ConfirmDialogHost() {
  const [req, setReq] = useState(null);
  const [typed, setTyped] = useState("");
  const cancelBtnRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => registerConfirmListener((next) => {
    setTyped("");
    setReq(next);
  }), []);

  const close = useCallback((result) => {
    const done = req?.resolve;
    clearActiveConfirm();
    setReq(null);
    setTyped("");
    done?.(Boolean(result));
    dispatchNextConfirm();
  }, [req]);

  useMobileBackHandler(Boolean(req), () => close(false));

  useEffect(() => {
    if (!req) return undefined;
    const t = setTimeout(() => {
      if (req.requireWord) inputRef.current?.focus();
      else cancelBtnRef.current?.focus();
    }, 10);
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
    };
  }, [req, close]);

  if (!req) return null;

  const wordNeeded = Boolean(req.requireWord);
  const wordValid = !wordNeeded || typed.trim().toLowerCase() === req.requireWord.toLowerCase();

  return (
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      onClick={() => close(false)}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-white/15 bg-[#0e1118] text-white shadow-2xl p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${req.destructive ? "bg-red-500/15 text-red-400" : "bg-blue-500/15 text-blue-400"}`}>
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
            </div>
            <h2 id="confirm-dialog-title" className="text-base font-bold text-white leading-snug">
              {req.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => close(false)}
            aria-label="Close dialog"
            className="min-w-9 min-h-9 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 flex items-center justify-center transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm text-gray-300 leading-relaxed whitespace-pre-line">
          {req.message}
        </p>

        {wordNeeded && (
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-gray-400">
              Type <span className="text-white font-mono">"{req.requireWord}"</span> to confirm
            </label>
            <input
              ref={inputRef}
              type="text"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && wordValid) close(true);
              }}
              placeholder={req.requireWord}
              className="w-full rounded-xl bg-black/50 border border-white/15 px-3.5 py-2.5 text-sm text-white outline-none focus:border-blue-500"
            />
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            ref={cancelBtnRef}
            type="button"
            onClick={() => close(false)}
            className="min-h-11 px-4 rounded-xl bg-white/10 hover:bg-white/15 text-sm font-semibold text-gray-200 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
          >
            {req.cancelLabel}
          </button>
          <button
            type="button"
            disabled={!wordValid}
            onClick={() => close(true)}
            className={`min-h-11 px-5 rounded-xl text-sm font-bold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:opacity-40 disabled:pointer-events-none ${
              req.destructive
                ? "bg-red-600 hover:bg-red-500 text-white"
                : "bg-blue-600 hover:bg-blue-500 text-white"
            }`}
          >
            {req.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
