import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeQualityPref,
  pickPreferredLevelIndex,
  pickPreferredStreamVersion,
  pickAudioSwitchRecoveryTime,
} from '../src/utils/playerQuality.js';

const LEVELS = [
  { height: 360, bitrate: 600_000 },
  { height: 720, bitrate: 2_200_000 },
  { height: 1080, bitrate: 4_800_000 },
  { height: 1080, bitrate: 6_500_000 },
];

test('normalizeQualityPref defaults to highest and handles auto/numeric heights', () => {
  assert.equal(normalizeQualityPref(undefined), 'highest');
  assert.equal(normalizeQualityPref('auto'), 'auto');
  assert.equal(normalizeQualityPref('1080p'), 1080);
  assert.equal(normalizeQualityPref(720), 720);
  assert.equal(normalizeQualityPref('invalid'), 'highest');
});

test('pickPreferredLevelIndex picks highest quality by default and carries numeric user picks across manifests', () => {
  // Default highest picks 1080p highest bitrate (index 3)
  assert.equal(pickPreferredLevelIndex(LEVELS, 'highest'), 3);
  // Save-data caps default highest cleanly to <= 720p
  assert.equal(pickPreferredLevelIndex(LEVELS, 'highest', { saveData: true }), 1);
  // Auto returns -1 so ABR runs dynamically
  assert.equal(pickPreferredLevelIndex(LEVELS, 'auto'), -1);
  // User explicitly saved 720p -> picks 720p
  assert.equal(pickPreferredLevelIndex(LEVELS, 720), 1);
  // User saved 1080p, next episode only offers 720p & 480p -> carries closest best <= 1080 (720p)
  const limited = [{ height: 480, bitrate: 1_000_000 }, { height: 720, bitrate: 2_500_000 }];
  assert.equal(pickPreferredLevelIndex(limited, 1080), 1);
});

test('pickPreferredStreamVersion picks matching or highest quality stream cleanly', () => {
  const streams = [
    { height: 480, url: 'https://cdn/480.mp4' },
    { height: 720, url: 'https://cdn/720.mp4' },
    { height: 1080, url: 'https://cdn/1080.mp4' },
  ];
  assert.equal(pickPreferredStreamVersion(streams, 'highest').url, 'https://cdn/1080.mp4');
  assert.equal(pickPreferredStreamVersion(streams, 720).url, 'https://cdn/720.mp4');
  assert.equal(pickPreferredStreamVersion(streams, 2160).url, 'https://cdn/1080.mp4');
});

test('pickAudioSwitchRecoveryTime bridges post-switch DTS gaps without false nudges', () => {
  assert.equal(pickAudioSwitchRecoveryTime([[0, 30]], 12), null);
  assert.equal(pickAudioSwitchRecoveryTime([[0, 12], [12.32, 24]], 12.05), 12.37);
  assert.equal(pickAudioSwitchRecoveryTime([[0, 12], [20, 30]], 12.05), null);
});

test('pickPreferredLevelIndex skips unsupported HEVC videoCodec when avc1 alternative exists', () => {
  const mixed = [
    { height: 1080, bitrate: 1_900_000, videoCodec: 'hvc1.1.6.L120.B0' },
    { height: 720, bitrate: 1_270_000, videoCodec: 'avc1.640028' },
    { height: 360, bitrate: 613_000, videoCodec: 'avc1.64001f' },
  ];
  const avcOnly = (mime) => !mime.includes('hvc1');
  assert.equal(pickPreferredLevelIndex(mixed, 'highest', { isTypeSupported: avcOnly }), 1);
});
