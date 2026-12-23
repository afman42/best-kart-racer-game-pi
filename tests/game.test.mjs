import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTrack, makeKarts, gridSlots, computePlaces, formatTime, itemById, makeRng, segmentAt, SEG_LEN, TOTAL_LAPS, MAX_SPEED, OFFROAD_LIMIT } from '../game/src/track.mjs';
import { textWidth, hasGlyph, drawText } from '../game/src/font.mjs';
import { SoftwareCanvas, encodePng, sceneStart, scenePlay, sceneEnd } from '../tools/shots.mjs';
import { drawScene, VIEW_W, VIEW_H } from '../game/src/render.mjs';
import { inflateSync } from 'node:zlib';

test('track deterministic, wraps negative z, closes hill circuit', () => {
  const a = buildTrack(), b = buildTrack();
  assert.equal(a.segCount, b.segCount);
  assert.equal(a.segments[62].curve, b.segments[62].curve);
  assert.deepEqual(a, b);
  assert.ok(a.segCount > 300 && a.segCount < 700);
  assert.equal(a.length, a.segCount * SEG_LEN);
  assert.equal(a.segments[0].curve, 0);
  assert.equal(a.segments.at(-1).y, 0);
  assert.equal(segmentAt(a, -1).index, a.segCount - 1);
  assert.equal(segmentAt(a, a.length).index, 0);
  assert.equal(TOTAL_LAPS, 3);
  assert.equal(MAX_SPEED, 12400);
  assert.equal(OFFROAD_LIMIT, MAX_SPEED * 0.32);
  const x = makeRng(42), y = makeRng(42);
  for (let i = 0; i < 100; i++) { const n = x(); assert.equal(n, y()); assert.ok(n >= 0 && n < 1); }
});
test('eight grid slots, player eighth, eight distinct colors', () => {
  const slots = gridSlots(), karts = makeKarts(buildTrack());
  assert.equal(slots.length, 8);
  assert.equal(karts.length, 8);
  assert.equal(karts[0].name, 'YOU');
  assert.equal(karts[0].isPlayer, true);
  assert.equal(karts.filter(k => k.isPlayer).length, 1);
  assert.equal(karts[0].x, slots[7].x);
  assert.equal(karts[0].z, slots[7].z);
  assert.equal(new Set(karts.map(k => k.color)).size, 8);
  assert.equal(computePlaces(karts).at(-1), karts[0]);
});
test('places use unwrapped progress, preserve original array', () => {
  const karts = [{ name: 'A', z: 900, progress: 900 }, { name: 'B', z: 100, progress: 10000 }, { name: 'C', z: 500, progress: 500 }];
  assert.deepEqual(computePlaces(karts).map(k => k.name), ['B', 'A', 'C']);
  assert.deepEqual(karts.map(k => k.place), [2, 1, 3]);
  assert.equal(karts[0].name, 'A');
  assert.equal(computePlaces([{ z: 1 }, { z: 3 }])[0].z, 3);
});
test('time formatting and item registry', () => {
  assert.equal(formatTime(0), '0:00.000');
  assert.equal(formatTime(74632), '1:14.632');
  assert.equal(formatTime(612345), '10:12.345');
  assert.equal(formatTime(-1), '0:00.000');
  assert.equal(itemById('turbo').name, 'Turbo Star');
  for (const id of ['oil', 'shield', 'magnet']) assert.equal(itemById(id).id, id);
  assert.equal(itemById('unknown'), null);
});
test('bitmap font supports HUD text and filled-rectangle drawing', () => {
  assert.equal(textWidth(''), 0);
  assert.equal(textWidth('ABC', 2), 34);
  assert.ok(hasGlyph('a')); assert.ok(hasGlyph('?')); assert.equal(hasGlyph('☃'), false);
  const canvas = new SoftwareCanvas(90, 30);
  assert.equal(drawText(canvas.getContext(), 'KART', 0, 0, 2, '#ffffff'), textWidth('KART', 2));
  assert.ok(canvas.data.some(n => n > 0));
});
test('software canvas pixels, alpha, polygons, circles and valid PNG scanlines', () => {
  const canvas = new SoftwareCanvas(8, 8), c = canvas.getContext();
  c.fillStyle = '#ff0000'; c.fillRect(0, 0, 8, 8);
  assert.deepEqual(Array.from(canvas.data.slice(0, 4)), [255, 0, 0, 255]);
  c.fillStyle = 'rgba(0,0,255,0.5)'; c.fillRect(0, 0, 1, 1);
  assert.ok(Math.abs(canvas.data[0] - 127) <= 1);
  assert.equal(canvas.data[2], 128);
  c.fillStyle = '#00ff00'; c.beginPath(); c.moveTo(2, 2); c.lineTo(6, 2); c.lineTo(6, 6); c.lineTo(2, 6); c.closePath(); c.fill();
  assert.equal(canvas.data[(3 * 8 + 3) * 4 + 1], 255);
  c.fillStyle = '#ffffff'; c.beginPath(); c.arc(4, 4, 1, 0, Math.PI * 2); c.fill();
  assert.equal(canvas.data[(4 * 8 + 4) * 4], 255);
  const png = encodePng(canvas);
  assert.deepEqual(Array.from(png.subarray(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(png.readUInt32BE(16), 8); assert.equal(png.readUInt32BE(20), 8);
  let offset = 8; const idats = [];
  while (offset < png.length) {
    const size = png.readUInt32BE(offset), kind = png.toString('ascii', offset + 4, offset + 8);
    if (kind === 'IDAT') idats.push(png.subarray(offset + 8, offset + 8 + size));
    offset += size + 12;
  }
  const raw = inflateSync(Buffer.concat(idats));
  assert.equal(raw.length, (8 * 4 + 1) * 8);
  assert.equal(raw[0], 0);
  assert.deepEqual(Array.from(raw.subarray(1, 5)), Array.from(canvas.data.subarray(0, 4)));
});
for (const [name, factory] of [['start', sceneStart], ['play', scenePlay], ['end', sceneEnd]]) {
  test(`${name} renders deterministic 1280x480 PNG below screenshot cap`, () => {
    const state = factory(), canvas = new SoftwareCanvas(VIEW_W, VIEW_H);
    drawScene(canvas.getContext(), VIEW_W, VIEW_H, state);
    const png = encodePng(canvas);
    assert.ok(png.length < 262144, `${png.length} exceeds cap`);
    assert.ok(png.length > 10000, 'Scene unexpectedly blank');
    assert.equal(state.karts.length, 8);
    const second = new SoftwareCanvas(VIEW_W, VIEW_H);
    drawScene(second.getContext(), VIEW_W, VIEW_H, factory());
    assert.deepEqual(encodePng(second), png);
    if (name === 'end') { assert.equal(state.results[0].isPlayer, true); assert.equal(state.position, 1); }
    if (name === 'play') { assert.ok(state.karts[0].boosting); assert.equal(state.lap, 2); }
  });
}
