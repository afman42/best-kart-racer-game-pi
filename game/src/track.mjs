// Turbo Tumble Kart Clash — deterministic track model.
//
// The circuit is a closed loop of fixed-length segments. Each segment has a
// curve (lateral bend), a hill profile (world Y at both ends), roadside
// scenery sprites and optional item-box lanes. Everything is derived from a
// seed with a tiny LCG so the browser game, the screenshot renderer and the
// tests all see the exact same circuit.

export const SEG_LEN = 200;          // world units per segment
export const ROAD_W = 2200;          // half road width in world units
export const RUMBLE = 3;             // segments per colour band
export const DRAW_DIST = 110;        // segments drawn ahead of the camera
export const CAM_HEIGHT = 1150;
export const CAM_DEPTH = 0.84;
export const PLAYER_Z = CAM_HEIGHT * CAM_DEPTH;
export const TOTAL_LAPS = 3;
export const MAX_SPEED = SEG_LEN * 62;       // world units / second
export const OFFROAD_LIMIT = MAX_SPEED * 0.32;

export const ITEMS = [
  { id: 'turbo',  name: 'TURBO STAR',    color: '#ffd23e', dark: '#c78f00' },
  { id: 'oil',    name: 'OIL SLICK',     color: '#3a3f5c', dark: '#171a2b' },
  { id: 'shield', name: 'BUBBLE SHIELD', color: '#57c8ff', dark: '#1d7fb8' },
  { id: 'magnet', name: 'MAGNET PULL',   color: '#ff5d5d', dark: '#b81d1d' },
];

export const RACERS = [
  { name: 'YOU',    color: '#e63b2e', dark: '#8f1d12', helmet: '#ffd23e', suit: '#2456c8' },
  { name: 'PIPPA',  color: '#ff7ab8', dark: '#b83a76', helmet: '#ffffff', suit: '#7a2ea0' },
  { name: 'BORIS',  color: '#3e9be6', dark: '#1d5c8f', helmet: '#e63b2e', suit: '#173a5c' },
  { name: 'ZELDA',  color: '#37c978', dark: '#1a7a45', helmet: '#ff7ab8', suit: '#0f5132' },
  { name: 'MARCO',  color: '#ffb02e', dark: '#b87200', helmet: '#2456c8', suit: '#8f1d12' },
  { name: 'NOVA',   color: '#8a5cff', dark: '#4c2bb8', helmet: '#57c8ff', suit: '#2a1660' },
  { name: 'TILLY',  color: '#2ec4b6', dark: '#147a70', helmet: '#ffb02e', suit: '#0b4f4a' },
  { name: 'RUSTY',  color: '#b08968', dark: '#6f4e2e', helmet: '#37c978', suit: '#4a3220' },
];

// Deterministic RNG (LCG) — same sequence on every platform.
export function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return function rng() {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export { clamp };
export const lerp = (a, b, t) => a + (b - a) * t;
export const overlap = (x1, w1, x2, w2, pct = 1) => {
  const half = pct / 2;
  return !(x1 + w1 * half < x2 - w2 * half || x1 - w1 * half > x2 + w2 * half);
};

// Piecewise circuit layout: [enter, hold, leave, curve, hillHeight]
const PIECES = [
  [25, 25, 25, 0, 0],      // start straight (grid + banner)
  [30, 30, 30, 2, 18],     // gentle right over a rise
  [25, 25, 25, -3, -12],   // left sweeper down
  [20, 20, 20, 0, 26],     // hill crest
  [35, 35, 35, 4, -20],    // long right, falling
  [18, 18, 18, -2, 8],
  [28, 28, 28, -5, 14],    // tight left climb
  [22, 22, 22, 0, -30],    // drop
  [30, 30, 30, 3, 10],
  [16, 16, 16, -4, -6],    // chicane-ish
  [16, 16, 16, 4, 6],
  [34, 34, 34, -2, 22],    // final climb
  [26, 26, 26, 1, -22],    // run to the line
];

export function buildTrack(seed = 20261223) {
  const rng = makeRng(seed);
  const segments = [];
  let lastY = 0;

  const addSegment = (curve, y) => {
    const n = segments.length;
    segments.push({
      index: n,
      curve,
      y1: lastY,
      y2: y,
      sprites: [],
      items: [],
      band: Math.floor(n / RUMBLE) % 2,
    });
    lastY = y;
  };

  const addRoad = (enter, hold, leave, curve, hill) => {
    const startY = lastY;
    const endY = startY + hill * SEG_LEN;
    const total = enter + hold + leave;
    for (let n = 0; n < enter; n++) {
      addSegment(curve * (n / enter), lerp(startY, endY, n / total));
    }
    for (let n = 0; n < hold; n++) {
      addSegment(curve, lerp(startY, endY, (enter + n) / total));
    }
    for (let n = 0; n < leave; n++) {
      addSegment(curve * (1 - n / leave), lerp(startY, endY, (enter + hold + n) / total));
    }
  };

  for (const [enter, hold, leave, curve, hill] of PIECES) {
    addRoad(enter, hold, leave, curve, hill);
  }
  // Flatten back to the start height so the loop closes smoothly.
  const tail = segments.slice(-30);
  tail.forEach((seg, i) => {
    const t = (i + 1) / tail.length;
    seg.y2 = lerp(seg.y2, 0, t * t);
    if (i > 0) seg.y1 = tail[i - 1].y2;
  });
  segments[segments.length - 1].y2 = 0;

  const count = segments.length;
  const length = count * SEG_LEN;

  // Roadside scenery, placed deterministically.
  const kinds = ['pine', 'pine', 'pine', 'sign', 'cone', 'flag', 'rock', 'flower'];
  for (let i = 8; i < count; i++) {
    const seg = segments[i];
    const r = rng();
    if (i % 47 === 0) {
      seg.sprites.push({ type: 'grandstand', offset: -3.4 });
      seg.sprites.push({ type: 'grandstand', offset: 3.4 });
    } else if (i % 61 === 0) {
      seg.sprites.push({ type: 'banner', offset: 0, text: 'TURBO TUMBLE' });
    } else if (r < 0.72) {
      const side = rng() < 0.5 ? -1 : 1;
      seg.sprites.push({
        type: kinds[Math.floor(rng() * kinds.length)],
        offset: side * (1.7 + rng() * 2.6),
        variant: Math.floor(rng() * 4),
      });
      if (rng() < 0.4) {
        seg.sprites.push({
          type: kinds[Math.floor(rng() * kinds.length)],
          offset: -side * (1.8 + rng() * 2.4),
          variant: Math.floor(rng() * 4),
        });
      }
    }
    if (i % 53 === 20) seg.sprites.push({ type: 'balloon', offset: (rng() - 0.5) * 7, variant: Math.floor(rng() * 4) });
  }

  // Item boxes: rows of three lanes at regular intervals.
  const itemRows = [];
  for (let i = 40; i < count; i += 64) {
    segments[i].items = [-0.55, 0, 0.55];
    itemRows.push(i);
  }

  return { segments, count, length, itemRows, seed };
}

export function segmentAt(track, z) {
  const wrapped = ((z % track.length) + track.length) % track.length;
  return track.segments[Math.floor(wrapped / SEG_LEN) % track.count];
}

// Starting grid: two columns behind the line, player last (8th) for drama.
export function gridSlots() {
  const slots = [];
  for (let i = 0; i < 8; i++) {
    const row = Math.floor(i / 2);
    slots.push({ x: i % 2 === 0 ? -0.42 : 0.42, z: 3600 - i * 430 });
  }
  return slots;
}

export function makeKarts(track) {
  const slots = gridSlots();
  // Grid order: rivals first, player in slot 7 (back of the grid).
  const order = [1, 2, 3, 4, 5, 6, 7, 0];
  return RACERS.map((r, i) => {
    const slot = slots[order.indexOf(i)];
    return {
      ...r,
      index: i,
      isPlayer: i === 0,
      x: slot.x,
      z: slot.z,
      speed: 0,
      lap: 1,
      total: slot.z - track.length, // negative until first crossing
      crossed: false,
      finished: false,
      finishMs: 0,
      heldItem: null,
      boost: 0,          // seconds of boost remaining
      shield: 0,         // seconds of shield remaining
      spin: 0,           // seconds of spin-out remaining
      drift: 0,          // -1..1 drift direction/charge sign
      driftCharge: 0,
      skill: 0.86 + (i % 7) * 0.022,
      lane: slot.x,
      wobble: i * 1.7,
    };
  });
}

// Rank karts by race progress (total distance). Returns map index -> place.
export function computePlaces(karts) {
  const sorted = [...karts].sort((a, b) => {
    if (a.finished && b.finished) return a.finishMs - b.finishMs;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.total - a.total;
  });
  const places = new Map();
  sorted.forEach((k, i) => places.set(k.index, i + 1));
  return { sorted, places };
}

export function formatTime(ms) {
  if (!ms || ms < 0) ms = 0;
  const totalSec = ms / 1000;
  const m = Math.floor(totalSec / 60);
  const s = Math.floor(totalSec % 60);
  const cs = Math.floor((ms % 1000) / 10);
  return `${m}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function itemById(id) {
  return ITEMS.find((it) => it.id === id) || null;
}
