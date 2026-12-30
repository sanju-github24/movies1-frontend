import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  computeLiveState,
  formatLiveDelay,
  LIVE_EDGE_THRESHOLD_SEC,
  MIN_DVR_WINDOW_SEC,
  STALL_AUTO_SWITCH_SEC,
  CATCH_UP_TRIGGER_SEC,
  MANUAL_CHIP_LOCK_SEC,
  LIVE_PAUSE_STOP_LOAD_SEC,
} from "../src/utils/useLiveState.js";
import {
  parseServerMeta,
  pickNextServerIndex,
  computeCatchUpRate,
} from "../src/utils/livePlayerHelpers.js";
import {
  REACTION_CATALOG,
  SPORTS_REACTION_IDS,
  resolveReactionId,
} from "../src/components/party/reactionCatalog.js";
import {
  buildLivePartySlug,
  parseLivePartyMeta,
  buildLivePartyUrl,
  parsePartyCodeInput,
} from "../src/components/party/partyLinkHelpers.js";

test("live thresholds match specification constants", () => {
  assert.equal(LIVE_EDGE_THRESHOLD_SEC, 4);
  assert.equal(MIN_DVR_WINDOW_SEC, 30);
  assert.equal(STALL_AUTO_SWITCH_SEC, 10);
  assert.equal(CATCH_UP_TRIGGER_SEC, 10);
  assert.equal(MANUAL_CHIP_LOCK_SEC, 30);
  assert.equal(LIVE_PAUSE_STOP_LOAD_SEC, 30);
});

test("computeLiveState enforces 30s minimum DVR window and 4s live edge threshold", () => {
  const mockVideo = (start, end, currentTime) => ({
    currentTime,
    duration: Infinity,
    seekable: { length: 1, start: () => start, end: () => end },
  });

  // Window < 30s -> no DVR
  const noDvr = computeLiveState({ video: mockVideo(100, 120, 118), engineIsLive: true });
  assert.equal(noDvr.isLive, true);
  assert.equal(noDvr.hasDvr, false);
  assert.equal(noDvr.atLiveEdge, true);

  // Window >= 30s -> DVR active, 4s at live edge, 15s behind is not at edge
  const atEdge = computeLiveState({ video: mockVideo(100, 400, 396.5), engineIsLive: true });
  assert.equal(atEdge.hasDvr, true);
  assert.equal(atEdge.atLiveEdge, true);
  assert.equal(atEdge.status, "live");

  const behind = computeLiveState({ video: mockVideo(100, 400, 380), engineIsLive: true });
  assert.equal(behind.hasDvr, true);
  assert.equal(behind.atLiveEdge, false);
  assert.equal(behind.behindSeconds, 20);
  assert.equal(formatLiveDelay(behind.behindSeconds), "0:20");

  // Ended & scheduled states
  assert.equal(computeLiveState({ playlistEnded: true }).status, "ended");
  assert.equal(computeLiveState({ scheduled: true }).status, "scheduled");
});

test("pickNextServerIndex skips failed red chips and prefers previously healthy feeds", () => {
  const sources = [
    { label: "WILLOW - ALT", src: "s0" },
    { label: "WILLOW - AQ", src: "s1" },
    { label: "TNT SPORTS - AQ", src: "s2" },
    { label: "FANCODE - AQ", src: "s3" },
  ];
  const health = {
    s0: { status: "red", lastOkAt: 0 },
    s1: { status: "grey", lastOkAt: 0 },
    s2: { status: "green", lastOkAt: 5000 },
    s3: { status: "amber", lastOkAt: 1000 },
  };
  assert.equal(pickNextServerIndex(sources, 0, health), 2);
  assert.equal(
    pickNextServerIndex(sources, 0, {
      s0: { status: "red" },
      s1: { status: "red" },
      s2: { status: "red" },
      s3: { status: "red" },
    }),
    -1,
  );
});

test("computeCatchUpRate accelerates to 1.05x only post-stall until <= 4s and stays 1x for guests or rewinds", () => {
  const now = 1_000_000;
  assert.equal(computeCatchUpRate({ isLive: true, behindSeconds: 12, wasStalled: true, nowMs: now }), 1.05);
  assert.equal(computeCatchUpRate({ isLive: true, behindSeconds: 3.5, wasStalled: true, currentRate: 1.05, nowMs: now }), 1);
  assert.equal(computeCatchUpRate({ isLive: true, behindSeconds: 15, wasStalled: true, paused: true, nowMs: now }), 1);
  assert.equal(computeCatchUpRate({ isLive: true, behindSeconds: 15, wasStalled: true, lastManualSeekAt: now - 5000, nowMs: now }), 1);
  assert.equal(computeCatchUpRate({ isLive: true, behindSeconds: 15, wasStalled: true, isPartyGuest: true, nowMs: now }), 1);
});

test("parseServerMeta and cricket sports reactions stay valid and synced with worker constants", () => {
  const meta = parseServerMeta({ label: "WILLOW - AQ", kind: "dash", drm: { keyId: "a", key: "b" } });
  assert.match(meta.titleAttr, /Auto-quality DASH/);
  assert.match(meta.secondary, /AQ/);

  assert.deepEqual(SPORTS_REACTION_IDS, ["cricket", "clap", "scream", "fire", "mindblown", "heartEyes"]);
  assert.equal(resolveReactionId("cricket"), "cricket");
  assert.equal(resolveReactionId("unknown_future_id"), null);

  const workerConstants = fs.readFileSync(
    new URL("../../party-worker/src/constants.ts", import.meta.url),
    "utf8",
  );
  for (const item of REACTION_CATALOG) {
    assert.match(workerConstants, new RegExp(`id:\\s*"${item.id}"`), `Missing ${item.id} in party-worker constants`);
  }
});

test("live sports Watch Party metadata routes to /sports?liveParty instead of /watch movie page", () => {
  const encodedSlug = buildLivePartySlug("Australia vs New Zealand", "sports");
  assert.equal(encodedSlug, "live:sports:australia-vs-new-zealand");

  // Works both with type: "live" AND backward-compatible legacy type: "movie" + live: slug
  const fromLive = parseLivePartyMeta({ type: "live", slug: encodedSlug, name: "Australia vs New Zealand" });
  const fromCompat = parseLivePartyMeta({ type: "movie", slug: encodedSlug, name: "Australia vs New Zealand" });
  assert.deepEqual(fromLive, { isLive: true, liveKind: "sports", liveSlug: "australia-vs-new-zealand" });
  assert.deepEqual(fromCompat, fromLive);

  assert.equal(parseLivePartyMeta({ type: "movie", slug: "marco-2024", name: "Marco" }), null);

  assert.equal(
    buildLivePartyUrl({ code: "abc2345", liveSlug: "australia-vs-new-zealand", liveKind: "sports" }),
    "/sports?liveParty=ABC2345&live=australia-vs-new-zealand&lt=sports",
  );
  assert.equal(parsePartyCodeInput("https://www.1anchormovies.buzz/party/abc2345"), "ABC2345");
});
