import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseVttTime,
  parseThumbsVtt,
  findThumbCue,
  spriteBgStyle,
} from '../src/utils/thumbSprites.js';

test('parseVttTime parses HH:MM:SS.mmm, MM:SS,mmm, and seconds', () => {
  assert.equal(parseVttTime('00:00:05.500'), 5.5);
  assert.equal(parseVttTime('01:02:03,250'), 3723.25);
  assert.equal(parseVttTime('12:34.500'), 754.5);
});

test('parseThumbsVtt resolves relative URLs and #xywh variants', () => {
  const sampleVtt = `WEBVTT

1
00:00:00.000 --> 00:00:05.000
https://proxy.example/?url=sprite1.jpg#xywh=0,0,160,90

2
00:00:05.000 --> 00:00:10.000
https://proxy.example/?url=sprite1.jpg#xywh=pixel:160,0,160,90

00:00:10.000 --> 00:00:15.000
sprite2.webp#xywh=320,180,160,90
`;
  const cues = parseThumbsVtt(sampleVtt, 'https://cdn.example/thumbs/storyboard.vtt');
  assert.equal(cues.length, 3);
  assert.deepEqual(cues[0], {
    start: 0, end: 5,
    url: 'https://proxy.example/?url=sprite1.jpg',
    x: 0, y: 0, w: 160, h: 90,
  });
  assert.deepEqual(cues[2], {
    start: 10, end: 15,
    url: 'https://cdn.example/thumbs/sprite2.webp',
    x: 320, y: 180, w: 160, h: 90,
  });

  assert.equal(findThumbCue(cues, 4.99)?.x, 0);
  assert.equal(findThumbCue(cues, 5.0)?.x, 160);
  assert.equal(findThumbCue(cues, 999)?.x, 320);

  const st1 = spriteBgStyle(cues[1], { w: 800, h: 450 });
  assert.equal(st1.backgroundSize, '500% 500%');
  assert.equal(st1.backgroundPosition, '25% 0%');
});
