import { drawScene, VIEW_W, VIEW_H } from '../game/src/render.mjs';
import { buildTrack, makeKarts, makeRng, computePlaces, SEG_LEN, PLAYER_Z, MAX_SPEED, RACERS } from '../game/src/track.mjs';
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

function parseColor(value) {
  const s = String(value).trim();
  if (/^#[0-9a-f]{6}$/i.test(s)) return [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16), 255];
  const match = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(s);
  if (!match) throw new TypeError(`Unsupported fillStyle: ${s}`);
  return [1, 2, 3].map(i => Math.max(0, Math.min(255, Math.round(Number(match[i]))))).concat(Math.round(Math.max(0, Math.min(1, Number(match[4] ?? 1))) * 255));
}
export class SoftwareCanvas {
  constructor(width = VIEW_W, height = VIEW_H) {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width * height > 16777216) throw new RangeError('Invalid canvas size');
    this.width = width;
    this.height = height;
    this.data = new Uint8ClampedArray(width * height * 4);
    this.pixels = this.data;
    const canvas = this;
    let color = [0, 0, 0, 255], style = '#000000', alpha = 1;
    let polygons = [], current = [], circle = null;
    function pixel(x, y) {
      const index = (y * width + x) * 4;
      const sa = color[3] / 255 * alpha;
      if (sa <= 0) return;
      if (sa >= 1) {
        canvas.data[index] = color[0]; canvas.data[index + 1] = color[1]; canvas.data[index + 2] = color[2]; canvas.data[index + 3] = 255;
        return;
      }
      const da = canvas.data[index + 3] / 255;
      const out = sa + da * (1 - sa);
      for (let channel = 0; channel < 3; channel++) canvas.data[index + channel] = (color[channel] * sa + canvas.data[index + channel] * da * (1 - sa)) / out;
      canvas.data[index + 3] = out * 255;
    }
    function span(y, left, right) {
      left = Math.max(0, Math.ceil(left - 0.5));
      right = Math.min(width, Math.ceil(right - 0.5));
      for (let x = left; x < right; x++) pixel(x, y);
    }
    this.ctx = {
      canvas,
      get fillStyle() { return style; },
      set fillStyle(value) { color = parseColor(value); style = value; },
      get globalAlpha() { return alpha; },
      set globalAlpha(value) { if (Number.isFinite(value) && value >= 0 && value <= 1) alpha = value; },
      fillRect(x, y, w, h) {
        if (![x, y, w, h].every(Number.isFinite)) return;
        const x0 = Math.min(x, x + w), x1 = Math.max(x, x + w);
        const y0 = Math.max(0, Math.ceil(Math.min(y, y + h) - 0.5));
        const y1 = Math.min(height, Math.ceil(Math.max(y, y + h) - 0.5));
        for (let row = y0; row < y1; row++) span(row, x0, x1);
      },
      beginPath() { polygons = []; current = []; circle = null; },
      moveTo(x, y) { if (current.length) polygons.push(current); current = [[x, y]]; },
      lineTo(x, y) { current.push([x, y]); },
      closePath() { if (current.length) { polygons.push(current); current = []; } },
      arc(x, y, radius, start, end) {
        if (radius < 0) throw new RangeError('Negative circle radius');
        if (![x, y, radius, start, end].every(Number.isFinite)) return;
        if (Math.abs(end - start) >= Math.PI * 2 - 1e-8) circle = { x, y, radius };
        else {
          const steps = Math.max(8, Math.ceil(Math.abs(end - start) * radius / 3));
          for (let i = 0; i <= steps; i++) {
            const a = start + (end - start) * i / steps;
            current.push([x + Math.cos(a) * radius, y + Math.sin(a) * radius]);
          }
        }
      },
      fill() {
        if (circle) {
          const { x, y, radius } = circle;
          for (let row = Math.max(0, Math.ceil(y - radius - 0.5)); row < Math.min(height, Math.ceil(y + radius - 0.5)); row++) {
            const dy = row + 0.5 - y;
            const dx = Math.sqrt(Math.max(0, radius * radius - dy * dy));
            span(row, x - dx, x + dx);
          }
        }
        const shapes = current.length ? [...polygons, current] : polygons;
        if (!shapes.length) return;
        const points = shapes.flat();
        if (!points.length || !points.every(p => p.every(Number.isFinite))) return;
        const first = Math.max(0, Math.ceil(Math.min(...points.map(p => p[1])) - 0.5));
        const last = Math.min(height, Math.ceil(Math.max(...points.map(p => p[1])) - 0.5));
        for (let row = first; row < last; row++) {
          const sy = row + 0.5, edges = [];
          for (const points of shapes) for (let i = 0; i < points.length; i++) {
            const a = points[i], b = points[(i + 1) % points.length];
            if ((a[1] <= sy && b[1] > sy) || (b[1] <= sy && a[1] > sy)) edges.push(a[0] + (sy - a[1]) * (b[0] - a[0]) / (b[1] - a[1]));
          }
          edges.sort((a, b) => a - b);
          for (let i = 0; i + 1 < edges.length; i += 2) span(row, edges[i], edges[i + 1]);
        }
      },
    };
  }
  getContext(type = '2d') { return type === '2d' ? this.ctx : null; }
}
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function chunk(type, data) {
  const name = Buffer.from(type);
  const out = Buffer.alloc(data.length + 12);
  out.writeUInt32BE(data.length, 0); name.copy(out, 4); data.copy(out, 8);
  let crc = 0xffffffff;
  for (const byte of Buffer.concat([name, data])) crc = CRC_TABLE[(crc ^ byte) & 255] ^ (crc >>> 8);
  out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, out.length - 4);
  return out;
}
export function encodePng(canvas) {
  const { width, height, data } = canvas;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 6;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  const source = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  for (let y = 0; y < height; y++) source.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
function baseScene() {
  const track = buildTrack();
  const karts = makeKarts(track);
  computePlaces(karts);
  return { mode: 'countdown', track, karts, playerIndex: 0, lap: 1, position: 8, timeMs: 0, heldItem: null, message: 'CLOVER COAST / TURBO CUP', countdown: 3, results: null, particles: [], camZ: karts[0].z - PLAYER_Z, tick: 60 };
}
export function sceneStart() {
  return baseScene();
}
export function scenePlay() {
  const s = baseScene();
  s.mode = 'race'; s.lap = 2; s.position = 3; s.timeMs = 74632;
  s.heldItem = 'turbo'; s.message = 'TURBO STAR! CHASE THE LEAD'; s.countdown = null; s.tick = 216;
  const player = s.karts[0];
  player.z = 53 * SEG_LEN + 90; player.x = -0.23; player.speed = MAX_SPEED * 1.13; player.boosting = true; player.drifting = true; player.lap = 1;
  s.camZ = player.z - PLAYER_Z;
  s.karts.slice(1).forEach((k, i) => {
    const offsets = [980, 1870, -1200, -2300, -3400, -4300, -5300];
    k.z = player.z + offsets[i]; k.x = [-0.35, 0.46, 0.5, -0.5, 0.2, -0.3, 0.4][i];
    k.lap = 1; k.speed = MAX_SPEED * 0.85; k.boosting = i === 1;
    k.progress = s.track.length + k.z;
  });
  player.progress = s.track.length + player.z; computePlaces(s.karts);
  const item = s.track.segments[60]; item.itemBox = true; item.itemOffset = 0.38;
  const rng = makeRng(83);
  s.particles = Array.from({ length: 38 }, () => ({ x: 560 + rng() * 260, y: 365 + rng() * 92, size: 2 + rng() * 3, color: rng() > 0.5 ? '#fff2a4' : '#73efff' }));
  return s;
}
export function sceneEnd() {
  const s = baseScene();
  s.mode = 'finish'; s.lap = 3; s.position = 1; s.timeMs = 112408; s.tick = 360;
  s.countdown = null; s.message = 'CHECKERED FLAG / YOU WIN!';
  const player = s.karts[0]; player.z = 280; player.x = -0.46; player.lap = 3; player.finished = true; player.finishMs = s.timeMs; player.speed = MAX_SPEED * 0.4;
  s.camZ = s.track.length + player.z - PLAYER_Z;
  s.karts.slice(1).forEach((k, i) => { k.z = s.track.length - 450 - i * 430; k.x = i % 2 ? -0.3 : 0.45; k.lap = 2; k.finished = true; k.finishMs = s.timeMs + (i + 1) * 734; });
  s.results = RACERS.map((r, i) => ({ name: r.name, color: r.color, timeMs: s.timeMs + i * 734, isPlayer: i === 0 }));
  const rng = makeRng(2026);
  s.particles = Array.from({ length: 125 }, () => ({ kind: 'confetti', x: rng() * VIEW_W, y: 88 + rng() * 340, size: 3 + rng() * 5, color: ['#ffce74', '#ff8f9e', '#90ebd8', '#fff1da', '#aeb9ff'][Math.floor(rng() * 5)] }));
  return s;
}
export function renderShot(state) {
  const canvas = new SoftwareCanvas(VIEW_W, VIEW_H);
  drawScene(canvas.getContext('2d'), VIEW_W, VIEW_H, state);
  return encodePng(canvas);
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const out = join(root, 'screenshots');
  mkdirSync(out, { recursive: true });
  for (const [name, scene] of [['1-start.png', sceneStart], ['2-play.png', scenePlay], ['3-end.png', sceneEnd]]) {
    const png = renderShot(scene());
    if (png.length >= 262144) throw new Error(`${name} exceeds screenshot cap: ${png.length}`);
    writeFileSync(join(out, name), png);
    console.log(`${name}: ${png.length} bytes (${VIEW_W}x${VIEW_H})`);
  }
}
