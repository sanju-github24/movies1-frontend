const CAM_PRINT_RE = /\b(?:hq[\s-]*)?(?:pre[\s-]*dvd|pre[\s-]*hd|hdtc|hdts|hdcam|cam[\s-]*rip|dvdscr|s[\s-]*print|telesync|telecine)\b|\bcam\b/i;

export const isCamPrintLabel = (text) => CAM_PRINT_RE.test(String(text || ""));

export const shotProxyUrl = (apiBase, url) => {
  const base = String(apiBase || "").replace(/\/$/, "");
  if (!base || !url) return "";
  return `${base}/api/fresh/shot?url=${encodeURIComponent(url)}`;
};

/**
 * Bundles preview screenshots uploaded across download sources for CAM / PreDVD releases.
 * Deduplicates by canonical URL and orders cleanly while tracking distinct sources & prints.
 */
export function bundleCamScreenshots({ tmv, i4m, hdhub, bolly, backendUrl = "" } = {}) {
  const raw = [
    ...(Array.isArray(tmv?.screenshots) ? tmv.screenshots : []),
    ...(Array.isArray(i4m?.screenshots) ? i4m.screenshots : []),
    ...(Array.isArray(hdhub?.screenshots) ? hdhub.screenshots : []),
    ...(Array.isArray(bolly?.screenshots) ? bolly.screenshots : []),
  ];

  const seen = new Set();
  const screenshots = [];
  const sources = [];
  const prints = [];
  const seenSources = new Set();
  const seenPrints = new Set();

  for (const entry of raw) {
    const url = String(entry?.url || "").trim();
    if (!url || !/^https?:\/\//i.test(url)) continue;
    const key = url.split("#")[0];
    if (seen.has(key)) continue;
    seen.add(key);

    const source = String(entry?.source || "").trim();
    const print = String(entry?.print || "").trim() || "CAM";
    if (source && !seenSources.has(source)) {
      seenSources.add(source);
      sources.push(source);
    }
    if (print && !seenPrints.has(print)) {
      seenPrints.add(print);
      prints.push(print);
    }

    screenshots.push({
      id: screenshots.length + 1,
      url,
      proxyUrl: shotProxyUrl(backendUrl, url),
      source,
      print,
      title: String(entry?.title || "").trim(),
    });
  }

  return {
    screenshots,
    count: screenshots.length,
    sources,
    prints,
    loading: !!(tmv?.loading || i4m?.loading || hdhub?.loading || bolly?.loading),
  };
}
