import assert from "node:assert/strict";
import test from "node:test";
import {
  computeBufferProfile,
  getBufferAheadSeconds,
  shouldRevivePreload,
  shouldCapAutoQuality720,
} from "../src/utils/streamBuffer.js";

test("computeBufferProfile keeps persistent forward buffer and bounded backBuffer across tiers", () => {
  const proxiedPhone = computeBufferProfile({ proxied: true, smallScreen: true, saveData: false });
  assert.equal(proxiedPhone.tier, "proxied");
  assert.equal(proxiedPhone.backBufferLength, 15);
  assert.ok(proxiedPhone.maxBufLen >= 60);

  const directDesktop = computeBufferProfile({ proxied: false, smallScreen: false, saveData: false });
  assert.equal(directDesktop.tier, "direct");
  assert.equal(directDesktop.backBufferLength, 25);
  assert.ok(directDesktop.maxBufLen >= 180);

  const save = computeBufferProfile({ proxied: false, smallScreen: true, saveData: true });
  assert.equal(save.tier, "saveData");
  assert.equal(save.backBufferLength, 10);
});

test("getBufferAheadSeconds reads contiguous buffered time ahead of current playback", () => {
  const buffered = {
    length: 2,
    start: (i) => (i === 0 ? 0 : 1200),
    end: (i) => (i === 0 ? 300 : 1245),
  };
  assert.equal(getBufferAheadSeconds(buffered, 1210), 35);
  assert.equal(getBufferAheadSeconds(buffered, 500), 0);
});

test("shouldCapAutoQuality720 caps small screens and HDPlay4u streams while allowing desktop direct 1080p", () => {
  assert.equal(shouldCapAutoQuality720({ src: "https://cdn.example/master.m3u8", smallScreen: true }), true);
  assert.equal(shouldCapAutoQuality720({ src: "https://api.1anchormovies.buzz/api/hdplay4u/master.m3u8?url=x", smallScreen: false }), true);
  assert.equal(shouldCapAutoQuality720({ src: "https://api.1anchormovies.buzz/api/mbhls/k/master.m3u8", smallScreen: false }), false);
});

test("shouldRevivePreload detects idle preloading mid-movie and avoids triggering near end or while paused", () => {
  assert.equal(
    shouldRevivePreload({
      paused: false,
      fragInFlight: false,
      currentTime: 1250,
      duration: 7200,
      bufferAhead: 6,
    }),
    true,
  );
  assert.equal(
    shouldRevivePreload({
      paused: true,
      fragInFlight: false,
      currentTime: 1250,
      duration: 7200,
      bufferAhead: 6,
    }),
    false,
  );
  assert.equal(
    shouldRevivePreload({
      paused: false,
      fragInFlight: true,
      currentTime: 1250,
      duration: 7200,
      bufferAhead: 6,
    }),
    false,
  );
  assert.equal(
    shouldRevivePreload({
      paused: false,
      fragInFlight: false,
      currentTime: 7185,
      duration: 7200,
      bufferAhead: 6,
    }),
    false,
  );
});
