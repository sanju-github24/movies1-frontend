import test from 'node:test';
import assert from 'node:assert/strict';
import { pickAudioGapNudge, collectWarmableLangUrls } from '../src/utils/langSwitch.js';

function fakeBuffered(ranges) {
  return {
    length: ranges.length,
    start: (i) => ranges[i][0],
    end: (i) => ranges[i][1],
  };
}

test('pickAudioGapNudge returns next close buffer start when audio switch creates a DTS gap', () => {
  assert.equal(pickAudioGapNudge(fakeBuffered([[10, 40]]), 20), null);
  assert.equal(pickAudioGapNudge(fakeBuffered([[0, 19.5], [20.4, 38]]), 20), 20.44);
  assert.equal(pickAudioGapNudge(fakeBuffered([[0, 19], [28, 40]]), 20), null);
});

test('collectWarmableLangUrls picks alternative HLS manifests only and skips binaries', () => {
  const picked = collectWarmableLangUrls([
    { url: 'https://cdn.example/en/master.m3u8' },
    { url: 'https://cdn.example/ta/master.m3u8' },
    { url: 'https://api.1anchormovies.buzz/api/hdplay4u/proxy?url=abc' },
    { url: 'https://relay.example/?u=movie.mkv&play=1&a=2' },
    { url: 'https://cdn.example/te/master.m3u8' },
  ], 'https://cdn.example/en/master.m3u8', 4);
  assert.deepEqual(picked, [
    'https://cdn.example/ta/master.m3u8',
    'https://api.1anchormovies.buzz/api/hdplay4u/proxy?url=abc',
    'https://cdn.example/te/master.m3u8',
  ]);
});
