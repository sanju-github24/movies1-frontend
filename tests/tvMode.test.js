import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getTvModeOverride,
  isTvDevice,
  setTvMode,
  toggleTvMode,
  TV_MODE_STORAGE_KEY,
} from '../src/utils/tvMode.js';

function withMockBrowser({ ua = '', initialStorage = {} } = {}, fn) {
  const prevNav = globalThis.navigator;
  const prevStorage = globalThis.localStorage;
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;

  const store = new Map(Object.entries(initialStorage));
  const mockStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { userAgent: ua },
  });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: mockStorage,
  });

  try {
    return fn({ store });
  } finally {
    if (prevNav === undefined) delete globalThis.navigator;
    else Object.defineProperty(globalThis, 'navigator', { configurable: true, value: prevNav });

    if (prevStorage === undefined) delete globalThis.localStorage;
    else Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: prevStorage });

    if (prevDoc === undefined) delete globalThis.document;
    else Object.defineProperty(globalThis, 'document', { configurable: true, value: prevDoc });

    if (prevWin === undefined) delete globalThis.window;
    else Object.defineProperty(globalThis, 'window', { configurable: true, value: prevWin });
  }
}

test('isTvDevice detects Android TV, Google TV, Fire TV, and Smart TV user agents while ignoring phones', () => {
  withMockBrowser(
    { ua: 'Mozilla/5.0 (Linux; Android 13; Shield Android TV) Chrome/126.0.0.0 AndroidTV SmartTV AnchorMoviesApp/1.0' },
    () => {
      assert.equal(isTvDevice(), true);
    },
  );
  withMockBrowser(
    { ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36 AnchorMoviesApp/1.0' },
    () => {
      assert.equal(isTvDevice(), false);
    },
  );
});

test('setTvMode and toggleTvMode allow instant TV browser override regardless of User-Agent', () => {
  withMockBrowser(
    { ua: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36' },
    ({ store }) => {
      assert.equal(getTvModeOverride(), null);
      assert.equal(isTvDevice(), false);

      assert.equal(toggleTvMode(), true);
      assert.equal(store.get(TV_MODE_STORAGE_KEY), 'on');
      assert.equal(isTvDevice(), true);

      assert.equal(setTvMode(false), false);
      assert.equal(store.get(TV_MODE_STORAGE_KEY), 'off');
      assert.equal(isTvDevice(), false);

      assert.equal(setTvMode(null), false);
      assert.equal(getTvModeOverride(), null);
    },
  );
});
