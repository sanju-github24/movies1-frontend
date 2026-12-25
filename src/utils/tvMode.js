const TV_UA_RE = /AndroidTV|SmartTV|GoogleTV|Google\s?TV|Android\s?TV|BRAVIA|AFT[A-Z0-9]+|Tizen|Web0S|webOS|NetCast|VIERA|Shield|Mi\s?Box|CrKey|AppleTV|Roku/i;

export function isTvDevice() {
  if (typeof navigator === "undefined") return false;
  return TV_UA_RE.test(navigator.userAgent || "");
}

export function syncTvDocumentClass() {
  if (typeof document === "undefined") return false;
  const tv = isTvDevice();
  document.documentElement.classList.toggle("is-tv", tv);
  return tv;
}
