import React, { useContext, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import {
  User, HelpCircle, ChevronRight, ArrowLeft, Laptop, Smartphone, Loader2, Check, ShieldCheck, ShieldAlert, Send, MessageSquarePlus,
} from "lucide-react";
import { supabase } from "../utils/supabaseClient";
import { AppContext } from "../context/AppContext";
import { backendUrl } from "../utils/api";

/* Help & Settings: what the account is and how to reach us. A menu on the
   left and the chosen section on the right; on a phone the menu comes first
   and a section opens over it. */

const LANGUAGES = ["Hindi", "English", "Kannada", "Tamil", "Telugu", "Malayalam"];

const SECTIONS = [
  { id: "account", label: "Account & Devices", hint: "Manage Account & Devices", Icon: User },
  { id: "help", label: "Help & Support", hint: "Help Centre", Icon: HelpCircle },
];

// "Chrome on macOS" — enough to recognise the device, read off the browser.
function thisDevice() {
  const ua = navigator.userAgent || "";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox"
    : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /iPhone|iPad|iPod/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS"
    : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "this device";
  return { label: `${browser} on ${os}`, mobile: /iPhone|iPad|iPod|Android/.test(ua) };
}

const Row = ({ children, className = "" }) => (
  <div className={`flex items-center justify-between gap-4 ${className}`}>{children}</div>
);
const Button = ({ children, className = "", ...rest }) => (
  <button type="button" {...rest}
    className={`rounded-xl bg-white/[0.07] hover:bg-white/[0.13] border border-white/[0.06] px-6 py-3 text-sm sm:text-base font-semibold transition disabled:opacity-40 ${className}`}>
    {children}
  </button>
);

function Account({ user, onLogout, onUserUpdated }) {
  const meta = user.user_metadata || {};
  const [name, setName] = useState(meta.full_name || user.name || (user.email || "").split("@")[0]);
  const [langs, setLangs] = useState(Array.isArray(meta.languages) ? meta.languages : (() => {
    try { const l = JSON.parse(localStorage.getItem("profile_langs") || "[]"); return Array.isArray(l) ? l : []; } catch { return []; }
  })());
  const [initial, setInitial] = useState({ name, langs });
  const [saving, setSaving] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const device = useMemo(thisDevice, []);
  const dirty = name.trim() !== initial.name || langs.length !== initial.langs.length || langs.some((l) => !initial.langs.includes(l));
  const since = user.created_at || user.createdAt ? new Date(user.created_at || user.createdAt).toLocaleDateString(undefined, { month: "long", year: "numeric" }) : "";
  const isVerified = Boolean(user.email_confirmed_at || user.isAccountVerified);

  const save = async () => {
    if (!name.trim()) return toast.error("Name cannot be empty");
    setSaving(true);
    try {
      if (user.isBackendAccount) {
        const token = localStorage.getItem("token");
        const apiBase = String(backendUrl || "").replace(/\/+$/, "");
        if (name.trim() !== initial.name) {
          const res = await fetch(`${apiBase}/api/user/update-name`, {
            method: "PUT",
            headers: {
              "Content-Type": "application/json",
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            credentials: "include",
            body: JSON.stringify({ newName: name.trim() }),
          });
          const data = await res.json().catch(() => null);
          if (!res.ok || !data?.success) throw new Error(data?.message || "Could not update name");
          onUserUpdated?.({ ...user, name: name.trim() });
        }
        try { localStorage.setItem("profile_langs", JSON.stringify(langs)); } catch { /* ignore */ }
      } else {
        const { error } = await supabase.auth.updateUser({ data: { full_name: name.trim(), languages: langs } });
        if (error) throw error;
      }
      // The player picks the audio track by this.
      if (langs[0]) try { localStorage.setItem("preferred_audio_lang", langs[0]); } catch { /* private mode */ }
      setInitial({ name: name.trim(), langs });
      toast.success("Saved");
    } catch (e) { toast.error(e.message || "Could not save"); }
    finally { setSaving(false); }
  };

  const connectGoogle = async () => {
    if (googleBusy) return;
    setGoogleBusy(true);
    try {
      const token = localStorage.getItem("token");
      const apiBase = String(backendUrl || "").replace(/\/+$/, "");
      const res = await fetch(`${apiBase}/api/auth/google/link-ticket`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: "include",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success || !data?.ticket) {
        throw new Error(data?.message || "Unable to start Google connection");
      }
      window.location.assign(
        `${apiBase}/api/auth/google?link=${encodeURIComponent(data.ticket)}&returnTo=${encodeURIComponent("/profile/settings?s=account")}`
      );
    } catch (e) {
      toast.error(e.message || "Could not start Google connection");
      setGoogleBusy(false);
    }
  };

  const disconnectGoogle = async () => {
    if (googleBusy) return;
    setGoogleBusy(true);
    try {
      const token = localStorage.getItem("token");
      const apiBase = String(backendUrl || "").replace(/\/+$/, "");
      const res = await fetch(`${apiBase}/api/auth/google/unlink`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: "include",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.message || "Could not disconnect Google");
      }
      onUserUpdated?.({ ...user, hasGoogle: false });
      toast.success("Google account disconnected");
    } catch (e) {
      toast.error(e.message || "Could not disconnect Google");
    } finally {
      setGoogleBusy(false);
    }
  };

  return (
    <div className="space-y-10">
      <div>
        <p className="text-sm text-gray-500">Registered Email</p>
        <p className="mt-1 text-lg sm:text-xl font-semibold break-all">{user.email}</p>
        <p className={`mt-2 inline-flex items-center gap-1.5 text-xs font-semibold ${isVerified ? "text-emerald-400" : "text-amber-400"}`}>
          {isVerified ? <ShieldCheck className="w-3.5 h-3.5" /> : <ShieldAlert className="w-3.5 h-3.5" />}
          {isVerified ? "Verified" : "Not verified"}{since && <span className="text-gray-500 font-normal"> · Member since {since}</span>}
        </p>
      </div>

      {(user.isBackendAccount || user.canManageGoogle) && (
        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-5">
          <Row>
            <div className="min-w-0">
              <p className="font-semibold text-base sm:text-lg">Google Account</p>
              <p className="text-sm text-gray-400 mt-0.5">
                {user.hasGoogle
                  ? "Connected to Google for one-tap sign-in."
                  : "Connect your Google account to sign in quickly."}
              </p>
            </div>
            {user.hasGoogle ? (
              <Button onClick={disconnectGoogle} disabled={googleBusy} className="shrink-0 min-h-[44px]">
                {googleBusy ? "Disconnecting…" : "Disconnect Google"}
              </Button>
            ) : (
              <Button onClick={connectGoogle} disabled={googleBusy} className="shrink-0 min-h-[44px] bg-white text-black hover:bg-gray-200 border-white">
                {googleBusy ? "Opening…" : "Connect Google"}
              </Button>
            )}
          </Row>
        </div>
      )}

      <div>
        <h3 className="text-lg sm:text-xl font-semibold mb-4">Your details</h3>
        <label className="block max-w-md">
          <span className="block text-sm text-gray-500 mb-2">Display name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40}
            className="w-full rounded-lg bg-white/[0.04] border border-white/10 focus:border-white/40 px-4 py-3 outline-none" />
        </label>
        <p className="text-sm text-gray-500 mt-6 mb-2">Preferred audio languages <span className="text-gray-600">— the first one plays when a title has several</span></p>
        <div className="flex flex-wrap gap-2">
          {LANGUAGES.map((l) => {
            const on = langs.includes(l);
            return (
              <button key={l} type="button" aria-pressed={on}
                onClick={() => setLangs((p) => (p.includes(l) ? p.filter((x) => x !== l) : [...p, l]))}
                className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold border transition
                  ${on ? "bg-white text-black border-white" : "bg-white/[0.04] text-gray-300 border-white/10 hover:bg-white/10"}`}>
                {on && <Check className="w-3.5 h-3.5" />}{l}
              </button>
            );
          })}
        </div>
        <Button onClick={save} disabled={!dirty || saving} className="mt-6 bg-white text-black hover:bg-gray-200 border-white">
          {saving ? "Saving…" : dirty ? "Save changes" : "Saved"}
        </Button>
      </div>

      <div>
        <h3 className="text-lg sm:text-xl font-semibold mb-5">This Device</h3>
        <Row>
          <span className="flex items-center gap-4 min-w-0">
            {device.mobile ? <Smartphone className="w-6 h-6 text-gray-300 shrink-0" /> : <Laptop className="w-6 h-6 text-gray-300 shrink-0" />}
            <span>
              <span className="block font-semibold">{device.label}</span>
              <span className="block text-sm text-gray-500">Last used : just now</span>
            </span>
          </span>
          <Button onClick={onLogout}>Log Out</Button>
        </Row>
      </div>
    </div>
  );
}

function Help() {
  return (
    <div className="space-y-6">
      <p className="text-sm font-bold tracking-[0.15em] text-gray-300">HELP &amp; SUPPORT</p>
      <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-5 space-y-3 text-sm text-gray-400 leading-relaxed">
        <p className="font-semibold text-gray-200">Quick fixes</p>
        <p>• A stream won't start? Try another server from the list under the player — AnchorHD first.</p>
        <p>• Stuck on a black screen? Turn off the ad blocker for this site, or try Chrome.</p>
        <p>• Audio in the wrong language? Set your languages under Account &amp; Devices.</p>
      </div>
    </div>
  );
}

export default function ProfileSettings() {
  const navigate = useNavigate();
  const { isLoggedIn, userData, setUserData, setIsLoggedIn } = useContext(AppContext);
  const [params, setParams] = useSearchParams();
  const section = params.get("s");                 // null on a phone = the menu
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!alive) return;

      const token = localStorage.getItem("token");
      let backendInfo = isLoggedIn ? userData || null : null;
      if (isLoggedIn && token) {
        try {
          const apiBase = String(backendUrl || "").replace(/\/+$/, "");
          const res = await fetch(`${apiBase}/api/user/data`, {
            headers: { Authorization: `Bearer ${token}` },
            credentials: "include",
          });
          const data = await res.json().catch(() => null);
          if (res.ok && data?.success && data.userData) backendInfo = data.userData;
        } catch { /* fallback to local userData */ }
      }
      if (!alive) return;

      if (session?.user) {
        setUser({
          ...session.user,
          ...(backendInfo ? { canManageGoogle: true, hasGoogle: Boolean(backendInfo.hasGoogle), hasPassword: Boolean(backendInfo.hasPassword) } : {}),
        });
        setReady(true);
        return;
      }

      if (backendInfo?.email || backendInfo?.name) {
        setUser({ ...backendInfo, isBackendAccount: true });
      }
      if (alive) setReady(true);
    })();
    return () => { alive = false; };
  }, [isLoggedIn, userData]);

  const open = (id) => setParams({ s: id });
  const shown = section || "account";              // desktop always shows one

  const logout = async () => {
    try {
      const apiBase = String(backendUrl || "").replace(/\/+$/, "");
      await fetch(`${apiBase}/api/auth/logout`, { method: "POST", credentials: "include" }).catch(() => {});
      await supabase.auth.signOut();
      localStorage.clear();
      setIsLoggedIn(false); setUserData(null);
      toast.success("Signed out");
      navigate("/auth");
    } catch { toast.error("Sign out failed"); }
  };

  if (!ready) return <div className="min-h-dvh bg-black flex items-center justify-center"><Loader2 className="w-9 h-9 animate-spin text-blue-500" /></div>;
  if (!user) return (
    <div className="min-h-dvh bg-black text-white flex flex-col items-center justify-center gap-5">
      <p className="text-gray-300">You are not signed in</p>
      <Link to="/auth" className="bg-white text-black px-7 py-3 rounded-lg font-bold text-sm">Sign in</Link>
    </div>
  );

  return (
    <div className="min-h-dvh bg-black text-white">
      <div className="max-w-[1500px] mx-auto px-5 sm:px-10 lg:px-16 py-8 sm:py-14 lg:grid lg:grid-cols-[minmax(300px,420px)_1fr] lg:gap-14">
        {/* Menu — always on a desktop; on a phone only until a section is open. */}
        <aside className={`${section ? "hidden lg:block" : "block"} lg:border-r lg:border-white/[0.06] lg:pr-14`}>
          <button type="button" onClick={() => navigate("/profile")} className="mb-4 inline-flex items-center gap-2 text-sm text-gray-400 hover:text-white">
            <ArrowLeft className="w-4 h-4" /> Profile
          </button>
          <h1 className="text-2xl sm:text-[32px] font-bold tracking-tight mb-8">Help &amp; Settings</h1>
          <nav className="space-y-2">
            {SECTIONS.map((item) => {
              // A local, not a destructured parameter: lint only exempts capitalised variables.
              const Icon = item.Icon;
              const { id, label, hint } = item;
              const on = shown === id;
              return (
                <button key={id} type="button" onClick={() => open(id)} aria-current={on ? "page" : undefined}
                  className={`w-full flex items-center gap-4 rounded-2xl px-5 py-5 text-left transition border
                    ${on ? "lg:bg-white/[0.04] lg:border-white/[0.12] border-transparent" : "border-transparent hover:bg-white/[0.03]"}`}>
                  <Icon className="w-5 h-5 text-gray-300 shrink-0" />
                  <span className="flex-1 min-w-0">
                    <span className="block text-base sm:text-lg font-semibold">{label}</span>
                    <span className="block text-sm text-gray-500">{hint}</span>
                  </span>
                  <ChevronRight className={`w-5 h-5 ${on ? "text-white" : "text-gray-600"}`} />
                </button>
              );
            })}
          </nav>
          <Button onClick={logout} className="mt-10">Log Out</Button>
        </aside>

        {/* Section */}
        <main className={`${section ? "block" : "hidden lg:block"} pt-2`}>
          <button type="button" onClick={() => setParams({})} className="lg:hidden mb-6 inline-flex items-center gap-2 text-sm text-gray-400 hover:text-white">
            <ArrowLeft className="w-4 h-4" /> Help &amp; Settings
          </button>
          {shown === "help" ? <Help /> : (
            <Account
              user={user}
              onLogout={logout}
              onUserUpdated={(next) => {
                setUser(next);
                if (next?.isBackendAccount) {
                  setUserData(next);
                  try { localStorage.setItem("userData", JSON.stringify(next)); } catch { /* ignore */ }
                }
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
}
