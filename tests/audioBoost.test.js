import assert from "node:assert/strict";
import test from "node:test";
import {
  clampAudioBoost,
  nextAudioBoostLevel,
  formatAudioBoostLabel,
  canUseWebAudioDirectly,
} from "../src/utils/audioBoost.js";

test("clampAudioBoost normalizes invalid, low, high, and preset values", () => {
  assert.equal(clampAudioBoost(undefined), 1);
  assert.equal(clampAudioBoost(0.4), 1);
  assert.equal(clampAudioBoost(1), 1);
  assert.equal(clampAudioBoost(1.5), 1.5);
  assert.equal(clampAudioBoost(2.4), 2.5);
  assert.equal(clampAudioBoost(5), 3);
});

test("nextAudioBoostLevel cycles Off -> 150% -> 200% -> 300% -> Off", () => {
  assert.equal(nextAudioBoostLevel(1), 1.5);
  assert.equal(nextAudioBoostLevel(1.5), 2);
  assert.equal(nextAudioBoostLevel(2), 3);
  assert.equal(nextAudioBoostLevel(2.5), 3);
  assert.equal(nextAudioBoostLevel(3), 1);
});

test("formatAudioBoostLabel renders compact and menu labels cleanly", () => {
  assert.equal(formatAudioBoostLabel(1), "100%");
  assert.equal(formatAudioBoostLabel(1, { short: true }), "Boost");
  assert.equal(formatAudioBoostLabel(2), "200%");
  assert.equal(formatAudioBoostLabel(2.5, { short: true }), "250%");
});

test("canUseWebAudioDirectly allows blob MSE and same-origin streams while rejecting cross-origin direct URLs", () => {
  assert.equal(canUseWebAudioDirectly("blob:https://1anchormovies.buzz/abc", "https://1anchormovies.buzz"), true);
  assert.equal(canUseWebAudioDirectly("https://1anchormovies.buzz/video.mp4", "https://1anchormovies.buzz"), true);
  assert.equal(canUseWebAudioDirectly("https://cdn.other.com/movie.mkv", "https://1anchormovies.buzz"), false);
  assert.equal(canUseWebAudioDirectly("", "https://1anchormovies.buzz"), false);
});
