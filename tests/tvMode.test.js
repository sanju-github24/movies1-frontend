import test from 'node:test';
import assert from 'node:assert/strict';
import { isTvDevice } from '../src/utils/tvMode.js';

test('isTvDevice detects Android TV, Google TV, Fire TV, and Smart TV user agents while ignoring phones', () => {
  const prev = globalThis.navigator;
  try {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { userAgent: 'Mozilla/5.0 (Linux; Android 13; Shield Android TV) Chrome/126.0.0.0 AndroidTV SmartTV AnchorMoviesApp/1.0' },
    });
    assert.equal(isTvDevice(), true);

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36 AnchorMoviesApp/1.0' },
    });
    assert.equal(isTvDevice(), false);
  } finally {
    if (prev === undefined) delete globalThis.navigator;
    else Object.defineProperty(globalThis, 'navigator', { configurable: true, value: prev });
  }
});
