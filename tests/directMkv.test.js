import test from "node:test";
import assert from "node:assert/strict";
import {
  isDirectMediaUrl,
  isRedirectorDirectUrl,
  isCorsMediaHost,
  canRelayProbeMkv,
} from "../src/utils/directMkv.js";

test("isDirectMediaUrl recognizes raw .mkv, .mp4, .m3u8, and 1anchormovies URLs", () => {
  const sample = "https://dl.1anchormovies.buzz/d/eyJwIjoidGVzdCJ9.sig/Movie%20(2026)%20720p.mkv";
  assert.equal(isDirectMediaUrl(sample), true);
  assert.equal(isDirectMediaUrl("https://cdn.example.com/file.mp4?token=1"), true);
  assert.equal(isDirectMediaUrl("https://cdn.example.com/master.m3u8"), true);
  assert.equal(isDirectMediaUrl("movies/slug/master.m3u8"), false);
  assert.equal(isDirectMediaUrl(""), false);
});

test("isRedirectorDirectUrl matches dl.1anchormovies /d/, timed stream.1anchormovies Drive/download links, and permanent routes", () => {
  assert.equal(
    isRedirectorDirectUrl("https://dl.1anchormovies.buzz/d/abc/Movie.mkv"),
    true
  );
  assert.equal(
    isRedirectorDirectUrl("https://dl.1anchormovies.live/d/abc/Movie.mkv"),
    true
  );
  assert.equal(
    isRedirectorDirectUrl("https://stream.1anchormovies.buzz/drive/123/Movie.mkv?t=1.2"),
    true
  );
  assert.equal(
    isRedirectorDirectUrl("https://api.1anchormovies.buzz/api/permanent/drive/123/Movie.mkv"),
    true
  );
  assert.equal(
    isRedirectorDirectUrl("https://cdn.example.com/movie.mkv"),
    false
  );
});

test("isCorsMediaHost recognizes Cloudflare direct delivery hosts", () => {
  assert.equal(
    isCorsMediaHost("https://stream.1anchormovies.buzz/drive/123/Movie.mkv?t=1.2"),
    true
  );
  assert.equal(isCorsMediaHost("https://pub-abc.r2.dev/movies/x/master.m3u8"), true);
  assert.equal(isCorsMediaHost("https://dl.1anchormovies.buzz/d/abc/Movie.mkv"), false);
});

test("canRelayProbeMkv skips 1anchormovies hosts so raw Drive MKVs start immediately without relay stalls", () => {
  assert.equal(
    canRelayProbeMkv("https://dl.1anchormovies.buzz/d/abc/Movie.mkv"),
    false
  );
  assert.equal(
    canRelayProbeMkv("https://stream.1anchormovies.buzz/drive/123/Movie.mkv?t=1.2"),
    false
  );
  assert.equal(canRelayProbeMkv("https://pixeldrain.dev/api/file/123/test.mkv"), true);
});
