import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldPromptAppUpdate } from '../src/utils/appUpdate.js';

test('shouldPromptAppUpdate prompts only when remote versionCode is newer than installed APK', () => {
  assert.equal(shouldPromptAppUpdate({ versionCode: 1 }, { versionCode: 2 }), true);
  assert.equal(shouldPromptAppUpdate({ versionCode: 2 }, { versionCode: 2 }), false);
  assert.equal(shouldPromptAppUpdate({ versionCode: 3 }, { versionCode: 2 }), false);
  assert.equal(shouldPromptAppUpdate(null, { versionCode: 2 }), false);
  assert.equal(shouldPromptAppUpdate({ versionCode: 1 }, null), false);
});
