import test from "node:test";
import assert from "node:assert/strict";
import {
  applyApkServerOrder,
  applyBrowserServerOrder,
  filterPinnedKeysForClient,
  isApkClient,
} from "../src/utils/streamOrder.js";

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

test("filterPinnedKeysForClient ignores hdplay4u pins on browsers but keeps them on APKs", () => {
  assert.deepEqual(filterPinnedKeysForClient(["hdplay4u"], { apkClient: false }), []);
  assert.deepEqual(
    filterPinnedKeysForClient(["moviebox", "hdplay4u", "castle"], { apkClient: false }),
    ["moviebox", "castle"],
  );
  assert.deepEqual(
    filterPinnedKeysForClient(["hdplay4u", "moviebox"], { apkClient: true }),
    ["hdplay4u", "moviebox"],
  );
});

test("applyBrowserServerOrder places moviebox and castle ahead of hdplay4u while keeping hdplay4u as fallback", () => {
  assert.deepEqual(
    applyBrowserServerOrder(["own", "hdplay4u", "moviebox", "castle", "languages"]),
    ["own", "moviebox", "castle", "hdplay4u", "languages"],
  );
  assert.deepEqual(
    applyBrowserServerOrder(["hdplay4u", "own", "castle", "moviebox", "filmu"]),
    ["own", "castle", "moviebox", "hdplay4u", "filmu"],
  );
  assert.deepEqual(
    applyBrowserServerOrder(["own", "moviebox", "hdplay4u", "castle", "languages"]),
    ["own", "moviebox", "castle", "hdplay4u", "languages"],
  );
  // Already after moviebox & castle -> preserve exact position
  assert.deepEqual(
    applyBrowserServerOrder(["own", "moviebox", "castle", "languages", "hdplay4u"]),
    ["own", "moviebox", "castle", "languages", "hdplay4u"],
  );
  // Admin explicitly disabled hdplay4u -> stays disabled
  assert.deepEqual(
    applyBrowserServerOrder(["own", "moviebox", "castle", "languages"]),
    ["own", "moviebox", "castle", "languages"],
  );
});
