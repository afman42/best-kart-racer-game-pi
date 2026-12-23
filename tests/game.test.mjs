// Turbo Tumble Kart Clash — unit tests (node --test tests/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTrack, makeKarts, computePlaces, formatTime, segmentAt,
  ITEMS, itemById, SEG_LEN, TOTAL_LAPS,
} from '../game/src/track.mjs';
import { textWidth, hasGlyph, drawText } from '../game/src/font.mjs';
import { SoftwareCanvas, encodePng, sceneStart, scenePlay, sceneEnd } from '../tools/shots.mjs';
import { drawScene } from '../game/src/render.mjs';

test('track builds deterministically and closes the loop', () => {
  const a = buildTrack();
  const b = buildTrack();
  assert.equal(a.count, b.count);
  assert.equal(a.length, a.count * SEG_LEN);
  assert.ok(a.count > 600, 'circuit is substantial');
  assert.deepEqual(
    a.segments.map((s) => [s.curve, s.y1, s.y2]),
    b.segments.map((s) => [s.curve, s.y1, s.y2]),
  );
  assert.equal(a.segments[a.count - 1].y2, 0, 'loop closes at start height');
  assert.ok(a.itemRows.length >= 8, 'item rows placed');
  for (const row of a.itemRows) assert.equal(a.segments[row].items.length, 3);
});

test('segmentAt wraps around the loop', () => {
  const track = buildTrack();
  assert.equal(segmentAt(track, 0).index, 0);
  assert.equal(segmentAt(track, track.length + 10).index, 0);
  assert.equal(segmentAt(track, -10).index, track.count - 1);
});

test('grid has 8 karts, player last, places compute', () => {
  const track = buildTrack();
  const karts = makeKarts(track);
  assert.equal(karts.length, 8);
  assert.equal(karts.filter((k) => k.isPlayer).length, 1);
  const { places, sorted } = computePlaces(karts);
  assert.equal(places.get(0), 8, 'player starts 8th');
  assert.equal(sorted.length, 8);
  karts[0].total = track.length * TOTAL_LAPS;
  assert.equal(computePlaces(karts).places.get(0), 1);
});

test('items table is complete', () => {
  assert.deepEqual(ITEMS.map((i) => i.id), ['turbo', 'oil', 'shield', 'magnet']);
  assert.equal(itemById('turbo').name, 'TURBO STAR');
  assert.equal(itemById('nope'), null);
});

test('formatTime renders race times', () => {
  assert.equal(formatTime(0), '0:00.00');
  assert.equal(formatTime(96420), '1:36.42');
  assert.equal(formatTime(187340), '3:07.34');
});

test('bitmap font measures and draws with fillRect only', () => {
  assert.ok(hasGlyph('A') && hasGlyph('7') && hasGlyph('?'));
  assert.equal(textWidth('ABC', 2), 3 * 6 * 2 - 2);
  let rects = 0;
  const ctx = { fillStyle: '', fillRect() { rects += 1; } };
  const w = drawText(ctx, 'GO!', 0, 0, 2, '#ffffff');
  assert.ok(w > 0 && rects > 10);
});

test('all three screenshot scenes render to valid PNGs under the cap', () => {
  for (const scene of [sceneStart, scenePlay, sceneEnd]) {
    const canvas = new SoftwareCanvas(1280, 480);
    drawScene(canvas, 1280, 480, scene());
    const png = encodePng(canvas);
    assert.deepEqual([...png.slice(0, 4)], [137, 80, 78, 71]);
    assert.ok(png.length < 262144, `png ${png.length} under 256 KiB`);
    // Scene is not blank: many distinct colours.
    const colours = new Set();
    for (let i = 0; i < canvas.data.length; i += 4 * 977) {
      colours.add((canvas.data[i] << 16) | (canvas.data[i + 1] << 8) | canvas.data[i + 2]);
    }
    assert.ok(colours.size > 25, `rich scene (${colours.size} sampled colours)`);
  }
});

test('play scene puts the player 3rd on lap 2', () => {
  const state = scenePlay();
  assert.equal(state.karts[0].lap, 2);
  assert.equal(computePlaces(state.karts).places.get(0), 3);
});
