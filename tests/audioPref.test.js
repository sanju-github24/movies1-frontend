import assert from "node:assert/strict";
import test from "node:test";
import {
  canonicalLang,
  audioTrackMatchesLang,
  resolveSmartAudioIndex,
  shouldUpdateGlobalAudioPref,
} from "../src/utils/audioPref.js";

test("audioTrackMatchesLang handles ISO-2, ISO-3, native scripts, and track suffixes", () => {
  assert.equal(canonicalLang("ja"), "japanese");
  assert.equal(canonicalLang("jpn"), "japanese");
  assert.equal(audioTrackMatchesLang({ lang: "", name: "Telugu (5.1)" }, "te"), true);
  assert.equal(audioTrackMatchesLang({ lang: "tam", name: "தமிழ்" }, "Tamil"), true);
  assert.equal(audioTrackMatchesLang({ lang: "jpn", name: "Japanese" }, "ja"), true);
  assert.equal(audioTrackMatchesLang({ lang: "hin", name: "हिंदी" }, "hi"), true);
});

test("profile_langs beats sticky savedAudioLang so clicking Hindi once never hijacks future movies", () => {
  const tracks = [
    { lang: "hin", name: "Hindi" },
    { lang: "tel", name: "Telugu" },
    { lang: "eng", name: "English" },
  ];
  const res = resolveSmartAudioIndex(tracks, {
    profileLangs: ["Telugu", "English"],
    savedAudioLang: "hin",
    originalLanguage: "en",
  });
  assert.equal(res.index, 1);
  assert.equal(res.reason, "profile");
});

test("when movie lacks user's default language, falls back to movie's original language instead of Hindi track 0", () => {
  const tracks = [
    { lang: "hin", name: "Hindi" },
    { lang: "tam", name: "Tamil" },
    { lang: "eng", name: "English" },
  ];
  const tamilMovie = resolveSmartAudioIndex(tracks, {
    profileLangs: ["Kannada"],
    savedAudioLang: "hin",
    originalLanguage: "ta",
  });
  assert.equal(tamilMovie.index, 1);
  assert.equal(tamilMovie.reason, "original");

  const englishMovie = resolveSmartAudioIndex(tracks, {
    profileLangs: ["Kannada"],
    savedAudioLang: "hin",
    originalLanguage: "en",
  });
  assert.equal(englishMovie.index, 2);
  assert.equal(englishMovie.reason, "original");
});

test("checks secondary profile languages before falling back to original language", () => {
  const tracks = [
    { lang: "hin", name: "Hindi" },
    { lang: "eng", name: "English" },
    { lang: "kor", name: "Korean" },
  ];
  const res = resolveSmartAudioIndex(tracks, {
    profileLangs: ["Kannada", "English"],
    originalLanguage: "ko",
  });
  assert.equal(res.index, 1);
  assert.equal(res.reason, "profile");
});

test("uses English fallback rather than arbitrary Hindi track 0 when non-Hindi original is unavailable", () => {
  const tracks = [
    { lang: "hin", name: "Hindi" },
    { lang: "eng", name: "English" },
  ];
  const res = resolveSmartAudioIndex(tracks, {
    profileLangs: ["Telugu"],
    originalLanguage: "ko",
  });
  assert.equal(res.index, 1);
  assert.equal(res.reason, "english_fallback");
});

test("respects Continue Watching resumeAudioLang for this exact title above profile defaults", () => {
  const tracks = [
    { lang: "hin", name: "Hindi" },
    { lang: "tel", name: "Telugu" },
  ];
  const res = resolveSmartAudioIndex(tracks, {
    resumeAudioLang: "hin",
    profileLangs: ["Telugu"],
    originalLanguage: "te",
  });
  assert.equal(res.index, 0);
  assert.equal(res.reason, "resume");
});

test("shouldUpdateGlobalAudioPref preserves profile_langs when configured", () => {
  assert.equal(shouldUpdateGlobalAudioPref(["Telugu"]), false);
  assert.equal(shouldUpdateGlobalAudioPref([]), true);
});
