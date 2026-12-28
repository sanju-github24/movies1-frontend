import test from "node:test";
import assert from "node:assert/strict";
import { applyApkServerOrder, isApkClient } from "../src/utils/streamOrder.js";

test("isApkClient detects Android Mobile/TV APKs and ignores normal browsers", () => {
  const prevNav = globalThis.navigator;
  const prevWin = globalThis.window;
  try {
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { userAgent: "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 AnchorMoviesApp/1.0 AnchorTV/1.0.4-tv" },
    });
    assert.equal(isApkClient(), true);

    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      value: { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/140.0.0.0 Safari/537.36" },
    });
    assert.equal(isApkClient(), false);
  } finally {
    if (prevNav === undefined) delete globalThis.navigator;
    else Object.defineProperty(globalThis, "navigator", { configurable: true, value: prevNav });
    if (prevWin === undefined) delete globalThis.window;
    else Object.defineProperty(globalThis, "window", { configurable: true, value: prevWin });
  }
});

test("applyApkServerOrder always places hdplay4u -> moviebox -> castle right after primary own", () => {
  const webAdminOrder = ["moviebox", "castle", "languages", "hdplay4u", "bingr"];
  assert.deepEqual(
    applyApkServerOrder(webAdminOrder),
    ["own", "hdplay4u", "moviebox", "castle", "languages", "bingr"],
  );
  assert.deepEqual(
    applyApkServerOrder(["castle", "filmu"]),
    ["own", "hdplay4u", "moviebox", "castle", "filmu"],
  );
});
