import React, { useContext, useState, useEffect, lazy, Suspense } from 'react';
import { Routes, Route, useLocation, useNavigate, useSearchParams, Navigate } from 'react-router-dom';
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import { supabase } from "./utils/supabaseClient";

// Helper for dynamic imports that auto-reloads ONCE if a new deployment changed chunk hashes
/* A chunk that will not load means this tab is running a build that no longer
   exists: the deploy replaced index.html, and the hashed file it used to point
   at is gone. Reloading fixes it — but only if the reload actually fetches the
   new document, and a plain reload is free to answer from cache with the same
   stale one, which is how this ends up showing an error instead of recovering.
   So the recovery navigates with a cache-busting parameter, which the next
   load strips back out of the address bar. */
const safeLazy = (importFn) =>
  lazy(() =>
    importFn().catch((err) => {
      console.warn("Dynamic import failed:", err);
      const lastReload = sessionStorage.getItem('last_chunk_reload');
      const now = Date.now();
      // Only reload if we haven't reloaded in the last 10 seconds, to prevent loops
      if (!lastReload || now - parseInt(lastReload, 10) > 10000) {
        sessionStorage.setItem('last_chunk_reload', now.toString());
        try {
          const u = new URL(window.location.href);
          u.searchParams.set('_r', String(now));
          window.location.replace(u.toString());
        } catch {
          window.location.reload();
        }
        return new Promise(() => { });
      }
      throw err;
    })
  );

/* The recovery parameter has done its job by the time anything here runs. */
if (typeof window !== "undefined" && window.location.search.includes("_r=")) {
  try {
    const u = new URL(window.location.href);
    u.searchParams.delete('_r');
    window.history.replaceState({}, "", u.pathname + (u.search || "") + u.hash);
  } catch { /* an address bar left slightly untidy is not worth throwing over */ }
}

// --- Components & Pages Imports ---
import Navbar from './components/Navbar';
import TopLoader from './components/TopLoader';
import CategoryBar from './components/CategoryBar';
import SiteFooter from './components/SiteFooter';
import BackBar from './components/BackBar';
import ScrollMemory from './components/ScrollMemory';
import './utils/mobileBackStack';
import { loadLiveNow } from './utils/liveConfig';
import { consumePartyReturnPath } from './utils/partyAuth';
import usePartyInvites from './hooks/usePartyInvites';
import PartyInviteBanner from './components/party/PartyInviteBanner';
import AdminLiveNow from './paged/AdminLiveNow';
import AdminSourceDomains from './paged/AdminSourceDomains';
import AdminAnchorServers from './paged/AdminAnchorServers';
import AdminProviderMappings from './paged/AdminProviderMappings';
import AdminAnalytics from './paged/AdminAnalytics';
import { trackPage } from './utils/analytics';
import Home from './paged/Home';
import Login from './paged/Login';
import EmailVerify from './paged/EmailVerify';
import ResetPassword from './paged/ResetPassword';
const MovieDetail = safeLazy(() => import('./paged/MovieDetail'));
const CollectionPage = safeLazy(() => import('./paged/CollectionPage'));
const StudioPage = safeLazy(() => import('./paged/StudioPage'));
const PersonPage = safeLazy(() => import('./paged/PersonPage'));
const CategoriesPage = safeLazy(() => import('./paged/CategoriesPage'));
const SearchResults = safeLazy(() => import('./paged/SearchResults'));
const SearchPage = safeLazy(() => import('./paged/SearchPage'));
import CategoryPage from './components/CategoryPage';
import LatestUploads from './components/LatestUploads';
import { isAdminEmail, isAdminAccess } from './utils/adminAuth';
import { AppContext } from './context/AppContext';
const AdminUpload = safeLazy(() => import('./context/AdminUpload'));
const BlogEditor = safeLazy(() => import('./components/BlogEditor'));
const BlogList = safeLazy(() => import('./components/BlogList'));
const BlogViewer = safeLazy(() => import('./components/BlogViewer'));
const AdminDashboard = safeLazy(() => import('./paged/AdminDashboard'));
const AdminStories = safeLazy(() => import('./paged/AdminStories'));
import AdScriptLoader from './components/AdScriptLoader';
import AdPopup from './components/AdPopup';
import AppDownloadPrompt from './components/AppDownloadPrompt';
import AppUpdatePrompt from './components/AppUpdatePrompt';
import { syncTvDocumentClass } from './utils/tvMode';
import { ConfirmDialogHost } from './components/ConfirmDialog';
import PopAdsScript from './components/PopAdsScript';
import MbidadmBanner from './components/MbidadmBanner';
const Profile = safeLazy(() => import('./paged/Profile'));
const ProfileSettings = safeLazy(() => import('./paged/ProfileSettings'));
const UploadWatchHtml = safeLazy(() => import('./paged/UploadWatchHtml'));
const WatchPage = safeLazy(() => import('./paged/WatchPage'));
const AdminMembers = safeLazy(() => import('./paged/AdminMembers'));
const WatchListPage = safeLazy(() => import('./paged/WatchListPage'));
const PartyJoinPage = safeLazy(() => import('./paged/PartyJoinPage'));
const LivePartyLauncher = safeLazy(() => import('./components/LivePartyLauncher'));
const MXWatch = safeLazy(() => import('./paged/MXWatch'));
const HlsWatch = safeLazy(() => import('./paged/HlsWatch'));
const AdminUp4streamFiles = safeLazy(() => import('./components/AdminUp4streamFiles'));
const VideoPlayerPage = safeLazy(() => import('./paged/VideoPlayerPage'));
const LiveCricket = safeLazy(() => import('./paged/LiveCricket'));
const AdminLiveMatchUpload = safeLazy(() => import('./paged/AdminLiveMatchUpload'));
const LiveStreamPlayer = safeLazy(() => import('./paged/LiveStreamPlayer'));
const SeriesView = safeLazy(() => import('./paged/SeriesView'));
const AuthPage = safeLazy(() => import('./paged/AuthPage'));
const AuthCallbackPage = safeLazy(() => import('./paged/AuthCallbackPage'));
const QrApprove = safeLazy(() => import('./paged/QrApprove'));   // a signed-in phone approves a QR sign-in
const UpdatePassword = safeLazy(() => import('./paged/UpdatePassword'));
const TorrentSearch = safeLazy(() => import('./paged/Torrentsearch'));
const LiveCricketTV = safeLazy(() => import('./paged/LiveCricketTV'));
const Homeies = safeLazy(() => import('./paged/Homeies'));
const TournamentPage = safeLazy(() => import('./paged/Homeies').then((m) => ({ default: m.TournamentPage })));
const NotFoundPage = safeLazy(() => import('./paged/NotFoundPage'));
const LiveChannelsUpload = safeLazy(() => import('./paged/LiveChannelsUpload'));
const LiveChannelsPage = safeLazy(() => import('./paged/LiveChannelsPage'));
const MatchCenter = safeLazy(() => import('./paged/MatchCenter'));
const NewsViewer = safeLazy(() => import('./components/NewsReader'));
// --- Music Feature Imports ---
const HomeLandingPage = safeLazy(() => import('./paged/HomeLandingPage'));
const SearchResultsPage = safeLazy(() => import('./paged/SearchResultsPage'));
const TrackDetailPage = safeLazy(() => import('./paged/TrackDetailPage'));
const MusicExplorePage = safeLazy(() => import('./paged/MusicExplorePage'));
const ArtistPage = safeLazy(() => import('./paged/ArtistPage'));
const MusicLibraryPage = safeLazy(() => import('./paged/MusicLibraryPage'));
const RadioPage = safeLazy(() => import('./paged/RadioPage'));
const PlaylistPage = safeLazy(() => import('./paged/PlaylistPage'));
import { MusicPlayerProvider } from './context/MusicPlayerContext';
import PersistentMiniPlayer from './components/PersistentMiniPlayer';

// ── Lockout Overlay ──
const LockoutOverlay = ({ session }) => {
  const { userData, isLoggedIn, isAdmin } = useContext(AppContext);
  const [timeLeft, setTimeLeft] = useState(null);

  const authorizedAdmin = isAdminAccess({ session, userData, isLoggedIn, isAdmin });

  useEffect(() => {
    if (authorizedAdmin) {
      try { localStorage.removeItem('admin_lockout'); } catch { /* ignore storage errors */ }
      setTimeLeft(null);
      return undefined;
    }
    const timer = setInterval(() => {
      const expiry = localStorage.getItem('admin_lockout');
      if (expiry) {
        const remaining = Math.floor((parseInt(expiry) - Date.now()) / 1000);
        if (remaining <= 0) {
          localStorage.removeItem('admin_lockout');
          window.location.reload();
        } else {
          setTimeLeft(remaining);
        }
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [authorizedAdmin]);

  if (authorizedAdmin || !timeLeft || timeLeft <= 0) return null;

  return (
    <div className="fixed inset-0 z-[9999] bg-black flex flex-col items-center justify-center text-center p-6">
      <div className="bg-red-900/20 border border-red-500 p-10 rounded-3xl max-w-md">
        <h1 className="text-4xl font-black text-red-500 mb-4 uppercase italic">Access Denied</h1>
        <p className="text-gray-300 mb-6 font-bold uppercase tracking-widest text-xs">
          Suspicious activity detected. You are blocked from this site for 10 minutes.
        </p>
        <div className="text-6xl font-mono font-black text-white">
          {Math.floor(timeLeft / 60)}:{(timeLeft % 60).toString().padStart(2, '0')}
        </div>
      </div>
    </div>
  );
};

// ── Protected Routes ──
const ProtectedRoute = ({ children, session, isLoggedIn, initialized }) => {
  if (!initialized) return null;
  return (session || isLoggedIn) ? children : <Navigate to="/auth" />;
};

const ProtectedAdminRoute = ({ children, session, initialized }) => {
  const { userData, isLoggedIn, isAdmin } = useContext(AppContext);
  const hasGoogleAdmin = isAdminEmail(userData?.email) || (Boolean(isLoggedIn) && Boolean(isAdmin || userData?.isAdmin));
  if (!initialized && !hasGoogleAdmin) return null;
  const isAuthorized = isAdminAccess({ session, userData, isLoggedIn, isAdmin });
  if (!isAuthorized) {
    const lockoutTime = Date.now() + 10 * 60 * 1000;
    localStorage.setItem('admin_lockout', lockoutTime.toString());
    return <Navigate to="/" replace />;
  }
  try { localStorage.removeItem('admin_lockout'); } catch { /* ignore storage errors */ }
  return children;
};

const AuthRedirect = () => {
  const [p] = useSearchParams();
  const n = p.get("next") || p.get("returnTo");
  const fallback = consumePartyReturnPath();
  const safe = typeof n === "string" && /^\/(?!\/)/.test(n) ? n : fallback;
  return <Navigate to={safe || "/watch"} replace />;
};

const AppContent = () => {
  const { isLoggedIn, userData, isAdmin } = useContext(AppContext);
  const [searchTerm, setSearchTerm] = useState("");
  const [session, setSession] = useState(null);
  const [initialized, setInitialized] = useState(false);

  const location = useLocation();
  const navigate = useNavigate();
  const { invites, dismissInvite } = usePartyInvites(Boolean(session || isLoggedIn));

  // What the admin has on air, and the nightly shows' times — before anything asks "is this live".
  useEffect(() => { syncTvDocumentClass(); loadLiveNow(); }, []);

  // Every page a visitor opens, for Admin → Analytics.
  useEffect(() => { trackPage(); }, [location.pathname, location.search]);

  // ── Anti-Inspect Logic ──
  useEffect(() => {
    const authorizedAdmin = isAdminAccess({ session, userData, isLoggedIn, isAdmin });

    const handleContextMenu = (e) => {
      if (!authorizedAdmin) {
        e.preventDefault();
      }
    };

    const handleKeyDown = (e) => {
      if (authorizedAdmin) return;
      if (
        e.keyCode === 123 ||
        (e.ctrlKey && e.shiftKey && (e.keyCode === 73 || e.keyCode === 74 || e.keyCode === 67)) ||
        (e.ctrlKey && e.keyCode === 85)
      ) {
        e.preventDefault();
        window.location.href = "https://www.google.com";
      }
    };

    document.addEventListener("contextmenu", handleContextMenu);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("contextmenu", handleContextMenu);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [session, userData, isLoggedIn, isAdmin]);

  // ── Auth State ──
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setInitialized(true);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
      setInitialized(true);
    });
    return () => subscription.unsubscribe();
  }, []);

  /* ── Navbar hide logic ──
     The rail is the site's navigation and every page that a visitor can
     navigate to now carries it. Several pages used to be listed here and then
     drew a site navbar of their own instead — two different sets of links, in
     two different styles, depending on where you happened to be.

     What stays without chrome is only what is not a page in that sense: the
     auth screens, the admin studio, and the full-screen players, where a rail
     down the side of a video is just something covering the video. */
  const authPaths = ["/login", "/auth", "/auth/callback", "/qr-approve", "/verify-account", "/reset-password", "/update-password"];

  /* /watch is the watchlist — a browsing page, and a rail destination.
     /watch/:slug is a title's page — details, servers, episodes, with the
     player inside it — and keeps the rail like any other page; only the
     full-screen players below go without. */
  const isPlayerPath = /^\/(player|mx-watch|hls-watch)(\/.*)?$/.test(location.pathname)
    || /^\/live-cricket\/player\/[^/]+$/.test(location.pathname)
    || location.pathname === "/live-cricket-tv";
  const isAdminPath = location.pathname.startsWith("/admin");
  const overHero =
    location.pathname === "/" ||
    /^\/sports\/?$/.test(location.pathname) ||
    (/^\/watch(\/.*)?$/.test(location.pathname) && !/^\/watch\/search(\/|$)/.test(location.pathname)) ||
    /^\/live-stream\/?$/.test(location.pathname) ||
    /^\/movie\/[^/]+/.test(location.pathname) ||
    /^\/collection\/[^/]+/.test(location.pathname) ||
    /^\/live-cricket\/?$/.test(location.pathname);
  // Home (/) already pulls its HeroSpotlight and lower bands flush under the rail via sm:-ml-[72px].
  const flushHero = overHero && location.pathname !== "/";

  const hideNavbar =
    authPaths.includes(location.pathname) ||
    isPlayerPath ||
    isAdminPath;

  const handleNavigate = (name) => {
    navigate(`/category/${encodeURIComponent(name)}`);
  };

  return (
    /* The desktop nav is a fixed 72px rail down the left edge, so every page
       that shows chrome has to start clear of it. Padding on the shell rather
       than a margin on each page: the rail is position:fixed and this element
       creates no containing block, so it stays put while the content moves.

       overflow-x-CLIP, not hidden. `hidden` makes this element a scroll
       container, which silently breaks position:sticky for everything inside
       it — the home page's hero has to stay pinned while the catalogue scrolls
       over it. `clip` stops the same horizontal overflow without creating a
       scrollport. */
    <div className={`bg-black min-h-screen text-white relative overflow-x-clip ${!hideNavbar ? `sm:pl-[72px] ${flushHero ? "sm:pointer-fine:pl-0" : ""}` : ""}`}>
      <TopLoader />
      <ConfirmDialogHost />
      <LockoutOverlay session={session} />
      <ToastContainer position="top-center" autoClose={3000} theme="dark" />
      {!location.pathname.startsWith("/party/") && (
        <PartyInviteBanner invites={invites} onDismiss={dismissInvite} />
      )}

      {/* Back/Forward returns to where the viewer was, on every page. */}
      <ScrollMemory />
      {/* Single Navbar — handles desktop + mobile internally */}
      {!hideNavbar && (
        <>
          <Navbar overHero={overHero} />
          <div className="hidden sm:block">
            <CategoryBar onNavigate={handleNavigate} />
          </div>
          <BackBar />
        </>
      )}



      {/* Every route below is code-split. The app shipped as one 2.4MB script,
          so a visitor landing on the home page downloaded the admin studio, the
          blog editor, the match centre and three video players before seeing
          anything. On a phone on mobile data that is the difference between a
          visit and a bounce. */}
      <Suspense fallback={
        <div className="min-h-screen bg-[#070709] p-4 sm:p-8 space-y-8 animate-pulse">
          <div className="h-[46vh] w-full rounded-2xl bg-white/[0.04]" />
          <div className="space-y-3">
            <div className="h-5 w-44 rounded-lg bg-white/[0.06]" />
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-4">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="aspect-[2/3] rounded-xl bg-white/[0.04]" />
              ))}
            </div>
          </div>
        </div>
      }>
        <Routes>
          <Route path="/" element={<Home searchTerm={searchTerm} />} />
          <Route path="/movie/:code" element={<MovieDetail />} />
          <Route path="/collection/:id" element={<CollectionPage />} />
          <Route path="/studio/:slug" element={<StudioPage />} />
          <Route path="/person/:key" element={<PersonPage />} />
          <Route path="/search" element={<SearchResults searchTerm={searchTerm} />} />
          <Route path="/categories" element={<CategoriesPage />} />
          <Route path="/category/:name" element={<CategoryPage />} />
          <Route path="/genre/:name" element={<CategoryPage kind="genre" />} />
          <Route path="/latest" element={<LatestUploads />} />
          <Route path="/blogs" element={<BlogList />} />
          <Route path="/news" element={<NewsViewer />} />
          <Route path="/blogs/:slug" element={<BlogViewer />} />
          <Route path="/auth" element={(session || isLoggedIn) && !location.search.includes("error=") ? <AuthRedirect /> : <AuthPage />} />
          <Route path="/auth/callback" element={<AuthCallbackPage />} />
          <Route path="/qr-approve" element={<QrApprove />} />
          <Route path="/update-password" element={<UpdatePassword />} />
          <Route path="/watch" element={<WatchListPage />} />
          <Route path="/mx-watch" element={<MXWatch />} />
          <Route path="/hls-watch" element={<HlsWatch />} />
          <Route path="/watch/search" element={<SearchPage />} />
          <Route path="/watch/:slug/*" element={<WatchPage />} />
          <Route path="/party/:code" element={<PartyJoinPage />} />
          <Route path="/player/:slug?" element={<VideoPlayerPage />} />
          <Route path="/live-cricket/player/:slug" element={<LiveStreamPlayer />} />
          <Route path="/live-cricket" element={<LiveCricket />} />
          <Route path="/search-torrent" element={<TorrentSearch />} />
          <Route path="/sports" element={<Homeies />} />        <Route path="/tournament/:slug" element={<TournamentPage />} />
          <Route path="/live-cricket-tv" element={<LiveCricketTV />} />
          {/* Readable, stable match URL — what the sitemap lists and Google indexes. */}
          <Route path="/match/:slug" element={<MatchCenter />} />
          {/* Legacy base64 link, kept so shared URLs still open; it canonicalises
            itself to the /match/:slug version. */}
          <Route path="/match-center/:hash" element={<MatchCenter />}
          />
          <Route path="/live-stream" element={<LiveChannelsPage />} />

          {/* ── Music Feature Routes ── */}
          <Route path="/music" element={<HomeLandingPage />} />
          <Route path="/music/search" element={<SearchResultsPage />} />
          <Route path="/music/explore" element={<MusicExplorePage />} />
          <Route path="/music/artist/:id" element={<ArtistPage />} />
          <Route path="/music/library" element={<MusicLibraryPage />} />
          <Route path="/music/radio" element={<RadioPage />} />
          <Route path="/music/playlist/:id" element={<PlaylistPage />} />
          <Route path="/music/track/:id" element={<TrackDetailPage />} />

          <Route path="/profile" element={
            <ProtectedRoute session={session} isLoggedIn={isLoggedIn} initialized={initialized}>
              <Profile />
            </ProtectedRoute>
          } />
          <Route path="/profile/settings" element={
            <ProtectedRoute session={session} isLoggedIn={isLoggedIn} initialized={initialized}>
              <ProfileSettings />
            </ProtectedRoute>
          } />
          <Route path="/verify-account" element={<EmailVerify />} />

          {!isLoggedIn && (
            <>
              <Route path="/login" element={<Login />} />
              <Route path="/reset-password" element={<ResetPassword />} />
            </>
          )}

          <Route
            path="/admin/*"
            element={
              <ProtectedAdminRoute session={session} initialized={initialized}>
                <Routes>
                  <Route index element={<Navigate to="upload" replace />} />
                  <Route path="upload" element={<AdminUpload />} />
                  <Route path="dashboard" element={<AdminDashboard />} />
                  <Route path="blog-editor" element={<BlogEditor />} />
                  <Route path="stories" element={<AdminStories />} />
                  <Route path="upload-watch-html" element={<UploadWatchHtml />} />
                  <Route path="live-upload" element={<AdminLiveMatchUpload />} />
                  <Route path="members" element={<AdminMembers />} />
                  <Route path="up4stream" element={<AdminUp4streamFiles />} />
                  <Route path="live-channels" element={<LiveChannelsUpload />} />
                  <Route path="live-now" element={<AdminLiveNow />} />
                  <Route path="source-domains" element={<AdminSourceDomains />} />
                  <Route path="anchor-servers" element={<AdminAnchorServers />} />
                  <Route path="source-mappings" element={<AdminProviderMappings />} />
                  <Route path="analytics" element={<AdminAnalytics />} />
                </Routes>
              </ProtectedAdminRoute>
            }
          />

          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>

      {/* Bottom Ad slots and scripts for all pages except admin */}
      {!isAdminPath && (
        <div className={flushHero ? "sm:pointer-fine:pl-[72px]" : undefined}>
          <MbidadmBanner key={`banner-bottom-${location.pathname}`} />
          <AdScriptLoader />
          <PopAdsScript />
          <AdPopup />
        </div>
      )}

      {/* Crawlable links into the catalogue, on every page that has chrome.
          Without this the language collections had nothing pointing at them:
          the navbar's dropdown renders no markup until it is opened. */}
      {!hideNavbar && (
        <div className={flushHero ? "sm:pointer-fine:pl-[72px]" : undefined}>
          <SiteFooter />
        </div>
      )}

      {/* Persistent music mini player — shows on all pages when minimized */}
      <PersistentMiniPlayer />
      {location.search.includes("liveParty=") && (
        <Suspense fallback={null}>
          <LivePartyLauncher />
        </Suspense>
      )}
      {!isAdminPath && <AppDownloadPrompt />}
      {!isAdminPath && <AppUpdatePrompt />}
    </div>
  );
};

const App = () => (
  <MusicPlayerProvider>
    <AppContent />
  </MusicPlayerProvider>
);

export default App;
