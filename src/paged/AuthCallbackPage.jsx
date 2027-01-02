import React, { useContext, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { AppContext } from "../context/AppContext";
import { backendUrl } from "../utils/api";
import { consumePartyReturnPath } from "../utils/partyAuth";
import { supabase } from "../utils/supabaseClient";
import { isAdminEmail } from "../utils/adminAuth";

const safeNext = (n) => (typeof n === "string" && /^\/(?!\/|\\)/.test(n) ? n : "/");

export default function AuthCallbackPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { login } = useContext(AppContext);
  const startedRef = useRef(false);
  const [statusText, setStatusText] = useState("Completing Google sign-in…");

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    const err = params.get("error");
    const code = params.get("code");
    const rawReturnTo = params.get("returnTo");

    if (err || !code) {
      navigate("/auth?error=google_failed", { replace: true });
      return;
    }

    (async () => {
      try {
        const apiBase = String(backendUrl || "").replace(/\/+$/, "");
        const res = await fetch(`${apiBase}/api/auth/google/exchange`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ code }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.success || !data?.token || !data?.user) {
          throw new Error(data?.message || "google_failed");
        }

        // If this verified email already had a Supabase Auth account, restore that exact session too
        if (data.supabaseTokenHash) {
          await supabase.auth.verifyOtp({
            token_hash: data.supabaseTokenHash,
            type: "magiclink",
          }).catch(() => {});
        }

        if (isAdminEmail(data.user?.email) || data.user?.isAdmin) {
          try { localStorage.removeItem("admin_lockout"); } catch { /* ignore private mode */ }
        }

        login(data.user, data.token);
        setStatusText("Signed in — redirecting…");

        const partyFallback = consumePartyReturnPath();
        const dest = rawReturnTo && safeNext(rawReturnTo) !== "/"
          ? safeNext(rawReturnTo)
          : (partyFallback || safeNext(rawReturnTo));
        navigate(dest, { replace: true });
      } catch {
        navigate("/auth?error=google_failed", { replace: true });
      }
    })();
  }, [params, navigate, login]);

  return (
    <div className="min-h-dvh bg-black text-white flex flex-col items-center justify-center gap-4 px-6 text-center">
      <Loader2 className="w-9 h-9 animate-spin text-white/80" aria-hidden="true" />
      <p className="text-sm sm:text-base text-white/70 font-medium">{statusText}</p>
    </div>
  );
}
