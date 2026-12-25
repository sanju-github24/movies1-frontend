export const APK_DOWNLOADS = {
  mobile: {
    label: "Android APK",
    subtitle: "Phones & Tablets (Android 6.0+)",
    file: "1AnchorMovies-Mobile.apk",
    path: "/downloads/1AnchorMovies-Mobile.apk",
    shareUrl: "https://www.1anchormovies.buzz/downloads/1AnchorMovies-Mobile.apk",
  },
  tv: {
    label: "Android TV APK",
    subtitle: "Google TV & Android TV (D-Pad Remote)",
    file: "1AnchorMovies-TV.apk",
    path: "/downloads/1AnchorMovies-TV.apk",
    shareUrl: "https://www.1anchormovies.buzz/downloads/1AnchorMovies-TV.apk",
  },
};

export const OPEN_APP_DOWNLOAD_EVENT = "anchor:open-app-download";

export function openAppDownloadModal() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(OPEN_APP_DOWNLOAD_EVENT));
  }
}
