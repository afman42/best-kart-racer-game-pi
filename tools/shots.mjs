// Turbo Tumble Kart Clash — deterministic screenshot renderer.
//
// Implements exactly the ctx subset render.mjs uses (fillStyle hex/rgba,
// globalAlpha, fillRect, path fills, arc fills) as a small software
// rasterizer, encodes PNGs with node:zlib, and writes the three entry
// screenshots at 1280x480. No randomness, no timestamps: same bytes every run.

import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { drawScene, VIEW_W, VIEW_H } from '../game/src/render.mjs';
import { buildTrack, makeKarts, SEG_LEN, MAX_SPEED, computePlaces } from '../game/src/track.mjs';

// ------------------------------------------------------------ rasterizer
function parseColor(style) {
  if (typeof style !== 'string') return [0, 0, 0, 255];
  if (style.startsWith('#')) {
    const hex = style.slice(1);
    if (hex.length === 3) {
      return [0, 1, 2].map((i) => parseInt(hex[i] + hex[i], 16)).concat(255);
    }
    return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)).concat(255);
  }
  const m = style.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const parts = m[1].split(',').map((s) => parseFloat(s));
    return [parts[0], parts[1], parts[2], Math.round((parts[3] ?? 1) * 255)];
  }
  return [0, 0, 0, 255];
}

export class SoftwareCanvas {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.data = new Uint8ClampedArray(width * height * 4);
    this.fillStyle = '#000000';
    this.globalAlpha = 1;
    this.path = [];
  }

  blend(x, y, rgba) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const a = (rgba[3] / 255) * this.globalAlpha;
    if (a <= 0) return;
    const i = (y * this.width + x) * 4;
    if (a >= 1) {
      this.data[i] = rgba[0];
      this.data[i + 1] = rgba[1];
      this.data[i + 2] = rgba[2];
      this.data[i + 3] = 255;
    } else {
      this.data[i] = rgba[0] * a + this.data[i] * (1 - a);
      this.data[i + 1] = rgba[1] * a + this.data[i + 1] * (1 - a);
      this.data[i + 2] = rgba[2] * a + this.data[i + 2] * (1 - a);
      this.data[i + 3] = 255;
    }
  }

  fillRect(x, y, w, h) {
    const rgba = parseColor(this.fillStyle);
    const x0 = Math.max(0, Math.round(x));
    const y0 = Math.max(0, Math.round(y));
    const x1 = Math.min(this.width, Math.round(x + w));
    const y1 = Math.min(this.height, Math.round(y + h));
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) this.blend(xx, yy, rgba);
    }
  }

  beginPath() { this.path = []; }
  moveTo(x, y) { this.path.push([x, y]); }
  lineTo(x, y) { this.path.push([x, y]); }
  closePath() { /* polygon is implicitly closed */ }

  arc(x, y, r) {
    const rgba = parseColor(this.fillStyle);
    const x0 = Math.max(0, Math.floor(x - r));
    const x1 = Math.min(this.width - 1, Math.ceil(x + r));
    const y0 = Math.max(0, Math.floor(y - r));
    const y1 = Math.min(this.height - 1, Math.ceil(y + r));
    for (let yy = y0; yy <= y1; yy++) {
      for (let xx = x0; xx <= x1; xx++) {
        const dx = xx + 0.5 - x;
        const dy = yy + 0.5 - y;
        if (dx * dx + dy * dy <= r * r) this.blend(xx, yy, rgba);
      }
    }
    this.path = [];
    this._arcFilled = true;
  }

  fill() {
    if (this._arcFilled) { this._arcFilled = false; return; }
    const pts = this.path;
    if (pts.length < 3) return;
    const rgba = parseColor(this.fillStyle);
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [, y] of pts) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    const y0 = Math.max(0, Math.floor(minY));
    const y1 = Math.min(this.height - 1, Math.ceil(maxY));
    for (let yy = y0; yy <= y1; yy++) {
      const yc = yy + 0.5;
      const xs = [];
      for (let i = 0; i < pts.length; i++) {
        const [x1, y1e] = pts[i];
        const [x2, y2e] = pts[(i + 1) % pts.length];
        if ((y1e <= yc && y2e > yc) || (y2e <= yc && y1e > yc)) {
          xs.push(x1 + (yc - y1e) / (y2e - y1e) * (x2 - x1));
        }
      }
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const xa = Math.max(0, Math.round(xs[i]));
        const xb = Math.min(this.width - 1, Math.round(xs[i + 1]));
        for (let xx = xa; xx <= xb; xx++) this.blend(xx, yy, rgba);
      }
    }
    this.path = [];
  }
}

// ------------------------------------------------------------------- PNG
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

export function encodePng(canvas) {
  const { width, height, data } = canvas;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter: none
    Buffer.from(data.buffer, y * width * 4, width * 4)
      .copy(raw, y * (width * 4 + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // colour type RGBA
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ----------------------------------------------------------------- scenes
function baseState(mode) {
  const track = buildTrack();
  const karts = makeKarts(track);
  return {
    mode,
    track,
    karts,
    playerIndex: 0,
    timeMs: 0,
    countdown: 0,
    message: '',
    hazards: [],
    particles: [],
    skyOffset: 0,
    tick: 12.5,
    results: null,
    muted: false,
  };
}

function confetti(state, count, seed) {
  const cols = ['#e63b2e', '#ffd23e', '#3e9be6', '#37c978', '#ff7ab8', '#ffffff'];
  let s = seed;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < count; i++) {
    state.particles.push({
      x: rnd() * VIEW_W,
      y: rnd() * VIEW_H * 0.75,
      vx: 0, vy: 0,
      life: 1, maxLife: 1,
      color: cols[i % cols.length],
      size: 7 + rnd() * 8,
      shape: i % 3 === 0 ? 'circle' : 'rect',
    });
  }
}

export function sceneStart() {
  const state = baseState('countdown');
  state.countdown = 2.4; // shows "3" with first light lit... ceil(2.4)=3
  state.skyOffset = 0.4;
  state.karts[0].x = 0.1; // centre-back so both grid columns are visible
  // Player at back of grid; rivals ahead on the grid (makeKarts defaults).
  return state;
}

export function scenePlay() {
  const state = baseState('race');
  const { track, karts } = state;
  const player = karts[0];
  // Mid-race: lap 2, on the long right-hander (segment ~330), boosting.
  const baseSeg = 338;
  player.z = baseSeg * SEG_LEN;
  player.x = -0.18;
  player.lap = 2;
  player.total = track.length + player.z;
  player.speed = MAX_SPEED * 1.12;
  player.boost = 1.4;
  player.heldItem = 'turbo';
  player.drift = 0.55;
  player.driftCharge = 0.7;
  state.timeMs = 96420;
  state.message = 'LAP 2!';
  state.skyOffset = 14.6;
  // Two rivals ahead (POS 3), the rest behind.
  const ahead = [
    { i: 3, dz: 1500, x: 0.34, item: null },
    { i: 1, dz: 2900, x: -0.3, item: null },
  ];
  const behind = [2, 4, 5, 6, 7];
  for (const a of ahead) {
    const k = karts[a.i];
    k.z = player.z + a.dz;
    k.x = a.x;
    k.lap = 2;
    k.total = track.length + k.z;
    k.speed = MAX_SPEED * 0.94;
    k.heldItem = a.item;
  }
  karts[3].shield = 2;
  behind.forEach((idx, j) => {
    const k = karts[idx];
    k.z = player.z - 1800 - j * 2400;
    k.x = [-0.5, 0.45, -0.15, 0.6, -0.65][j];
    k.lap = 2;
    k.total = track.length + k.z;
    k.speed = MAX_SPEED * 0.9;
  });
  // An oil slick further up the road.
  state.hazards.push({ z: player.z + 5200, x: 0.15 });
  // Boost sparks + drift smoke around the player kart.
  const cols = ['#ff7a1a', '#ffd23e', '#ffffff'];
  for (let i = 0; i < 26; i++) {
    const a = i * 2.39996;
    state.particles.push({
      x: VIEW_W / 2 + Math.cos(a) * (70 + (i % 5) * 34),
      y: VIEW_H - 40 - Math.abs(Math.sin(a)) * 46 - (i % 4) * 12,
      vx: 0, vy: 0, life: 0.85, maxLife: 1,
      color: cols[i % 3], size: 5 + (i % 4) * 3, shape: 'circle',
    });
  }
  return state;
}

export function sceneEnd() {
  const state = baseState('finish');
  const { track, karts } = state;
  const player = karts[0];
  // Just crossed the line: checker + banner in view, player 1st.
  player.z = 14 * SEG_LEN;
  player.x = 0.05;
  player.lap = 3;
  player.total = track.length * 3 + player.z;
  player.speed = MAX_SPEED * 0.55;
  player.boost = 0.8;
  player.finished = true;
  player.finishMs = 187340;
  state.timeMs = 187340;
  state.skyOffset = 31.2;
  const times = [0, 189120, 191455, 193208, 196770, 199031, 202664, 206118];
  karts.forEach((k, i) => {
    if (i === 0) return;
    k.z = player.z - 900 - i * 1500;
    k.x = [-0.45, 0.4, -0.2, 0.55, -0.6, 0.15, -0.35][i - 1];
    k.lap = 3;
    k.total = track.length * 3 + k.z;
    k.speed = MAX_SPEED * 0.8;
    k.finished = true;
    k.finishMs = times[i];
  });
  state.results = computePlaces(karts).sorted;
  confetti(state, 130, 424242);
  return state;
}

export function renderShot(state) {
  const canvas = new SoftwareCanvas(VIEW_W, VIEW_H);
  drawScene(canvas, VIEW_W, VIEW_H, state);
  return encodePng(canvas);
}

function main() {
  const here = dirname(fileURLToPath(import.meta.url));
  const outDir = join(here, '..', 'screenshots');
  mkdirSync(outDir, { recursive: true });
  const shots = [
    ['1-start.png', sceneStart()],
    ['2-play.png', scenePlay()],
    ['3-end.png', sceneEnd()],
  ];
  for (const [name, state] of shots) {
    const png = renderShot(state);
    writeFileSync(join(outDir, name), png);
    console.log(name, png.length, 'bytes');
    if (png.length >= 262144) {
      console.error(`FAIL ${name} exceeds 256 KiB`);
      process.exitCode = 1;
    }
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
