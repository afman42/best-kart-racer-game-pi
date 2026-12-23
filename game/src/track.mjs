export const SEG_LEN = 200;
export const ROAD_W = 2200;
export const RUMBLE = 3;
export const DRAW_DIST = 110;
export const CAM_HEIGHT = 1150;
export const CAM_DEPTH = 0.84;
export const PLAYER_Z = CAM_HEIGHT * CAM_DEPTH;
export const TOTAL_LAPS = 3;
export const MAX_SPEED = SEG_LEN * 62;
export const OFFROAD_LIMIT = MAX_SPEED * 0.32;

export const ITEMS = [
  { id: 'turbo', name: 'Turbo Star', desc: 'A blazing burst of speed', color: '#ffd451' },
  { id: 'oil', name: 'Oil Slick', desc: 'Leave slippery trouble behind', color: '#d69cff' },
  { id: 'shield', name: 'Bubble Shield', desc: 'A bubble that blocks trouble', color: '#69edff' },
  { id: 'magnet', name: 'Magnet Pull', desc: 'Catch the racer ahead', color: '#ff8cba' },
];
export const RACERS = [
  { name: 'YOU', color: '#ffb52e', dark: '#a74920' },
  { name: 'Pippa', color: '#ff65a1', dark: '#8b2856' },
  { name: 'Boris', color: '#69dfff', dark: '#235e9e' },
  { name: 'Zelda', color: '#b79aff', dark: '#573a98' },
  { name: 'Marco', color: '#ff7054', dark: '#9f3039' },
  { name: 'Nova', color: '#7cf1be', dark: '#237769' },
  { name: 'Tilly', color: '#e6ef68', dark: '#78852d' },
  { name: 'Rusty', color: '#ffbc87', dark: '#995a42' },
];
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const overlap = (x1, w1, x2, w2, pct = 1) => Math.abs(x1 - x2) < (w1 + w2) * pct / 2;
export function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function buildTrack(seed = 20261223) {
  const rng = makeRng(seed);
  const segments = [];
  let height = 0;
  const section = (count, curve, rise) => {
    const startY = height;
    for (let i = 0; i < count; i++) {
      const t = (i + 1) / count;
      const ease = (1 - Math.cos(t * Math.PI)) / 2;
      const bend = Math.sin(Math.PI * Math.min(1, t * 4) / 2) * Math.sin(Math.PI * Math.min(1, (1 - t) * 4) / 2);
      const index = segments.length;
      segments.push({ index, curve: curve * bend, y: lerp(startY, startY + rise, ease), sprites: [], itemBox: false, itemOffset: 0 });
    }
    height += rise;
  };
  section(45, 0, 0);
  section(60, 1.8, 900);
  section(35, 0, 400);
  section(65, -2.1, -1200);
  section(35, 0.6, 900);
  section(55, 2.5, -600);
  section(35, -1.4, -400);
  section(30, 0, 0);
  const kinds = ['tree', 'tree', 'banner', 'stand', 'sign', 'cone', 'flag'];
  for (const s of segments) {
    if (s.index % 3 === 0) s.sprites.push({ kind: kinds[Math.floor(rng() * kinds.length)], offset: -(1.35 + rng() * 1.6) });
    if (s.index % 4 === 0) s.sprites.push({ kind: kinds[Math.floor(rng() * kinds.length)], offset: 1.35 + rng() * 1.6 });
    if (s.index < 35 && s.index % 8 === 0) {
      s.sprites.push({ kind: 'stand', offset: -1.5 }, { kind: 'flag', offset: 1.4 });
    }
    if (s.index > 30 && s.index % 25 === 10) {
      s.itemBox = true;
      s.itemOffset = ((Math.floor(s.index / 25) % 3) - 1) * 0.52;
    }
  }
  return { segments, length: segments.length * SEG_LEN, segCount: segments.length };
}
export function segmentAt(track, z) {
  return track.segments[Math.floor(((z % track.length) + track.length) % track.length / SEG_LEN)];
}
export function gridSlots() {
  // Starting line is segment 0; every kart starts just beyond it. Player gets slot 8.
  return Array.from({ length: 8 }, (_, i) => ({ x: i % 2 ? 0.36 : -0.36, z: 3800 - Math.floor(i / 2) * 720 - (i % 2) * 110 }));
}
export function makeKarts(track) {
  const slots = gridSlots();
  return RACERS.map((r, i) => {
    const slot = slots[i === 0 ? 7 : i - 1];
    return { ...r, ...slot, speed: 0, isPlayer: i === 0, boosting: false, drifting: false, finished: false, finishMs: null, lap: 0, place: i === 0 ? 8 : i };
  });
}
export function computePlaces(karts) {
  const sorted = [...karts].sort((a, b) => Number(b.progress ?? b.z) - Number(a.progress ?? a.z));
  sorted.forEach((k, i) => { k.place = i + 1; });
  return sorted;
}
export function formatTime(ms) {
  const n = Math.max(0, Math.floor(Number.isFinite(ms) ? ms : 0));
  return `${Math.floor(n / 60000)}:${String(Math.floor(n / 1000) % 60).padStart(2, '0')}.${String(n % 1000).padStart(3, '0')}`;
}
export const itemById = id => ITEMS.find(item => item.id === id) ?? null;
