import test from "node:test";
import assert from "node:assert/strict";
import {
  registerMobileBackHandler,
  handleMobileBack,
  resetMobileBackStack,
} from "../src/utils/mobileBackStack.js";

test("mobileBackStack pops handlers LIFO and returns false when empty", () => {
  resetMobileBackStack();
  assert.equal(handleMobileBack(), false);

  const calls = [];
  const u1 = registerMobileBackHandler(() => { calls.push("sheet"); return true; });
  const u2 = registerMobileBackHandler(() => { calls.push("menu"); return true; });

  assert.equal(handleMobileBack(), true);
  assert.deepEqual(calls, ["menu"]);
  u2();

  assert.equal(handleMobileBack(), true);
  assert.deepEqual(calls, ["menu", "sheet"]);
  u1();

  assert.equal(handleMobileBack(), false);
});
