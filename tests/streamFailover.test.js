import assert from "node:assert/strict";
import test from "node:test";
import {
  canonicalLang,
  classifyProvider,
  itemHasLang,
  pickFailoverCandidate,
  shouldTriggerBufferFailover,
} from "../src/utils/streamFailover.js";

test("canonicalLang normalizes ISO codes, English names, and native scripts", () => {
  assert.equal(canonicalLang("te"), "telugu");
  assert.equal(canonicalLang("tel"), "telugu");
  assert.equal(canonicalLang("తెలుగు"), "telugu");
  assert.equal(canonicalLang("Hindi"), "hindi");
  assert.equal(canonicalLang("हिंदी"), "hindi");
  assert.equal(canonicalLang("ta"), "tamil");
});

test("pickFailoverCandidate shifts HDPlay4u -> MoviBox matching current language first", () => {
  const hd = { name: "HDPlay4u • Hindi, Telugu 1080p", url: "/api/hdplay4u/master.m3u8?url=1" };
  const mbEn = { name: "MoviBox • English 1080p", url: "/api/mbhls/en/master.m3u8", isMoviebox: true };
  const mbTe = { name: "MoviBox • Hindi, Telugu 1080p", url: "/api/mbhls/te/master.m3u8", isMoviebox: true };
  const csTe = { name: "Castle • Telugu 720p", url: "https://castle.cdn/te.m3u8" };

  const picked = pickFailoverCandidate([hd, mbEn, mbTe, csTe], {
    failedItem: hd,
    preferredLang: "తెలుగు",
  });
  assert.equal(picked, mbTe);
});

test("pickFailoverCandidate falls back to MoviBox available language when same language is missing", () => {
  const hd = { name: "HDPlay4u • Telugu 1080p", url: "/api/hdplay4u/master.m3u8?url=1" };
  const mbHi = { name: "MoviBox • Hindi 1080p", url: "/api/mbhls/hi/master.m3u8", isMoviebox: true };
  const csTe = { name: "Castle • Telugu 720p", url: "https://castle.cdn/te.m3u8" };

  const picked = pickFailoverCandidate([hd, mbHi, csTe], {
    failedItem: hd,
    preferredLang: "Telugu",
  });
  assert.equal(picked, mbHi);
});

test("pickFailoverCandidate shifts MoviBox -> Castle with matching language or available language", () => {
  const hd = { name: "HDPlay4u • Hindi 1080p", url: "/api/hdplay4u/master.m3u8?url=1", bad: true };
  const mb = { name: "MoviBox • Hindi 1080p", url: "/api/mbhls/hi/master.m3u8", isMoviebox: true };
  const csEn = { name: "Castle • English 720p", url: "https://castle.cdn/en.m3u8" };
  const csHi = { name: "Castle • Hindi 720p", url: "https://castle.cdn/hi.m3u8" };

  const picked = pickFailoverCandidate([hd, mb, csEn, csHi], {
    failedItem: mb,
    preferredLang: "hin",
  });
  assert.equal(picked, csHi);
});

test("classifyProvider and itemHasLang detect providers and languages accurately", () => {
  assert.equal(classifyProvider({ name: "HDPlay4u • Hindi 4K", url: "https://x/api/hdplay4u/master.m3u8" }), "hdplay4u");
  assert.equal(classifyProvider({ name: "MoviBox • Tamil 1080p", url: "https://x/api/mbhls/a/master.m3u8" }), "moviebox");
  assert.equal(classifyProvider({ name: "Castle • Telugu 720p", url: "https://cdn.example/1.m3u8" }), "castle");
  assert.equal(itemHasLang({ name: "Castle • Hindi 720p" }, "hindi"), true);
  assert.equal(itemHasLang({ name: "Castle • Tamil 720p" }, "hindi"), false);
});

test("shouldTriggerBufferFailover respects 40s threshold and ignores paused/hidden/ended states", () => {
  assert.equal(shouldTriggerBufferFailover({ stalledSinceMs: 1000, nowMs: 40_999 }), false);
  assert.equal(shouldTriggerBufferFailover({ stalledSinceMs: 1000, nowMs: 41_000 }), true);
  assert.equal(shouldTriggerBufferFailover({ stalledSinceMs: 1000, nowMs: 50_000, userPaused: true }), false);
  assert.equal(shouldTriggerBufferFailover({ stalledSinceMs: 1000, nowMs: 50_000, hidden: true }), false);
  assert.equal(shouldTriggerBufferFailover({ stalledSinceMs: 1000, nowMs: 50_000, ended: true }), false);
});
