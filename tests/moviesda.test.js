import test from "node:test";
import assert from "node:assert/strict";
import { isTamilOnlyTitle } from "../src/utils/tamilOnly.js";

test("isTamilOnlyTitle enables Moviesda fast-path strictly for Tamil-only titles", () => {
  assert.equal(isTamilOnlyTitle({ original: "ta", languages: [] }), true);
  assert.equal(isTamilOnlyTitle({ original: "ta", languages: ["Tamil"] }), true);
  assert.equal(isTamilOnlyTitle({ original: "", languages: ["Tamil"] }), true);
  assert.equal(isTamilOnlyTitle({ original: "ta", languages: ["Tamil", "Telugu"] }), false);
  assert.equal(isTamilOnlyTitle({ original: "hi", languages: ["Hindi", "Tamil"] }), false);
  assert.equal(isTamilOnlyTitle({ original: "en", languages: [] }), false);
  assert.equal(isTamilOnlyTitle({ original: "", languages: [] }), false);
});
