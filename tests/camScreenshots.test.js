import test from "node:test";
import assert from "node:assert/strict";
import { bundleCamScreenshots, isCamPrintLabel, shotProxyUrl } from "../src/utils/camScreenshots.js";

test("isCamPrintLabel matches PreDVD/HDCAM/HDTC/CAM prints cleanly", () => {
  assert.equal(isCamPrintLabel("Movie (2026) HQ PreDVD 1080p"), true);
  assert.equal(isCamPrintLabel("Movie (2026) HDCAM x264"), true);
  assert.equal(isCamPrintLabel("Movie (2026) HDTC"), true);
  assert.equal(isCamPrintLabel("Movie (2026) S-Print"), true);
  assert.equal(isCamPrintLabel("Movie (2026) TRUE WEB-DL 1080p"), false);
  assert.equal(isCamPrintLabel("Movie (2026) BluRay 4K"), false);
});

test("bundleCamScreenshots merges, deduplicates, and attaches fallback proxy URLs", () => {
  const bundle = bundleCamScreenshots({
    tmv: {
      loading: false,
      screenshots: [
        { url: "https://lookimg.com/images/2026/01/shot1.jpg", source: "1TamilMV", print: "PreDVD" },
        { url: "https://lookimg.com/images/2026/01/shot2.jpg", source: "1TamilMV", print: "PreDVD" },
      ],
    },
    hdhub: {
      loading: false,
      screenshots: [
        // Duplicate URL across two sources should only appear once
        { url: "https://lookimg.com/images/2026/01/shot1.jpg", source: "HDHub4u", print: "HDCAM" },
        { url: "https://catbox.moe/abc123.png", source: "HDHub4u", print: "HDCAM" },
      ],
    },
    i4m: { loading: true, screenshots: [] },
    bolly: { loading: false, screenshots: [{ url: "javascript:alert(1)", source: "bad" }] },
    backendUrl: "https://api.example.com/",
  });

  assert.equal(bundle.count, 3);
  assert.equal(bundle.loading, true);
  assert.deepEqual(bundle.sources, ["1TamilMV", "HDHub4u"]);
  assert.deepEqual(bundle.prints, ["PreDVD", "HDCAM"]);
  assert.equal(
    bundle.screenshots[0].proxyUrl,
    shotProxyUrl("https://api.example.com", "https://lookimg.com/images/2026/01/shot1.jpg"),
  );
});
