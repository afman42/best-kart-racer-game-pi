// Turbo Tumble Kart Clash — playable game.
//
// Pseudo-3D kart racer: 8 karts, 3 laps, item boxes (Turbo Star, Oil Slick,
// Bubble Shield, Magnet Pull), drift-boost, rubber-banding AI, synth audio.
// Fully offline: static files only, no network requests.
//
// Controls: Arrows/WASD drive, Shift drift, Space use item, P pause,
// M mute, Enter start/restart. Mouse: click START, hold left/right half of
// the track to steer, click the item panel to use the held item.
// Verification: ?shot=start|play|end renders that exact scene once.

import { drawScene, START_BTN, VIEW_W, VIEW_H } from './render.mjs';
import {
  buildTrack, makeKarts, segmentAt, computePlaces, makeRng, clamp, lerp,
  SEG_LEN, TOTAL_LAPS, MAX_SPEED, OFFROAD_LIMIT, ITEMS,
} from './track.mjs';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

function fitCanvas() {
  const scale = Math.min(window.innerWidth / VIEW_W, (window.innerHeight - 64) / VIEW_H);
  canvas.width = VIEW_W;
  canvas.height = VIEW_H;
  canvas.style.width = `${Math.floor(VIEW_W * Math.max(0.4, scale))}px`;
  canvas.style.height = `${Math.floor(VIEW_H * Math.max(0.4, scale))}px`;
}
window.addEventListener('resize', fitCanvas);
fitCanvas();

// ------------------------------------------------------------------ audio
const AudioSys = {
  ctx: null, master: null, engineOsc: null, engineGain: null, muted: false,
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5;
    this.master.connect(this.ctx.destination);
    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 60;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 700;
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc.connect(filter).connect(this.engineGain).connect(this.master);
    this.engineOsc.start();
  },
  beep(freq, dur = 0.14, type = 'square', vol = 0.16, when = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  },
  sweep(from, to, dur = 0.35, type = 'sawtooth', vol = 0.14) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, to), t + dur);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  },
  pickup() { this.beep(880, 0.09, 'square', 0.14); this.beep(1320, 0.14, 'square', 0.14, 0.08); },
  boost() { this.sweep(220, 990, 0.45, 'sawtooth', 0.16); },
  bump() { this.sweep(160, 60, 0.18, 'triangle', 0.22); },
  spin() { this.sweep(700, 140, 0.6, 'square', 0.13); },
  count(final) { this.beep(final ? 1046 : 523, final ? 0.5 : 0.18, 'square', 0.18); },
  fanfare() {
    [523, 659, 784, 1046, 784, 1046].forEach((f, i) => this.beep(f, 0.24, 'square', 0.15, i * 0.16));
  },
  setEngine(speedFrac, racing) {
    if (!this.ctx || !this.engineOsc) return;
    const t = this.ctx.currentTime;
    this.engineOsc.frequency.setTargetAtTime(55 + speedFrac * 165, t, 0.06);
    this.engineGain.gain.setTargetAtTime(racing ? 0.035 + speedFrac * 0.03 : 0, t, 0.1);
  },
  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  },
};

// ------------------------------------------------------------------ state
const rng = makeRng(987654321);
let state;

function newRace(mode = 'menu') {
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
    messageUntil: 0,
    hazards: [],
    particles: [],
    skyOffset: 0,
    tick: 0,
    results: null,
    muted: AudioSys.muted,
    lastCount: 4,
    itemCooldown: new Map(),
  };
}
state = newRace('menu');

function showMessage(text, seconds = 2.2) {
  state.message = text;
  state.messageUntil = state.tick + seconds;
}

function spawnParticles(x, y, count, colors, speed = 160, size = 7, shape = 'circle') {
  for (let i = 0; i < count; i++) {
    const a = rng() * Math.PI * 2;
    const v = speed * (0.3 + rng() * 0.9);
    state.particles.push({
      x, y,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v - 90,
      life: 0.55 + rng() * 0.6,
      maxLife: 1.1,
      color: colors[Math.floor(rng() * colors.length)],
      size: size * (0.6 + rng() * 0.9),
      shape,
    });
  }
  if (state.particles.length > 420) state.particles.splice(0, state.particles.length - 420);
}

function confettiBurst() {
  const cols = ['#e63b2e', '#ffd23e', '#3e9be6', '#37c978', '#ff7ab8', '#ffffff'];
  for (let i = 0; i < 160; i++) {
    state.particles.push({
      x: rng() * VIEW_W,
      y: -20 - rng() * 180,
      vx: (rng() - 0.5) * 70,
      vy: 90 + rng() * 150,
      life: 2.6 + rng() * 1.6,
      maxLife: 4.2,
      color: cols[i % cols.length],
      size: 6 + rng() * 8,
      shape: i % 3 === 0 ? 'circle' : 'rect',
    });
  }
}

// ------------------------------------------------------------------ input
const keys = {};
let mouseSteer = 0;
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys[e.code] = true;
  AudioSys.init();
  if (e.code === 'Enter') {
    if (state.mode === 'menu' || state.mode === 'finish') startCountdown();
    else if (state.mode === 'pause') startCountdown();
  }
  if (e.code === 'Space' && state.mode === 'race') useItem(state.karts[0]);
  if (e.code === 'KeyP') {
    if (state.mode === 'race') state.mode = 'pause';
    else if (state.mode === 'pause') state.mode = 'race';
  }
  if (e.code === 'KeyM') state.muted = AudioSys.toggleMute();
});
window.addEventListener('keyup', (e) => { keys[e.code] = false; });

function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return {
    x: (e.clientX - r.left) / r.width * VIEW_W,
    y: (e.clientY - r.top) / r.height * VIEW_H,
  };
}
canvas.addEventListener('pointerdown', (e) => {
  AudioSys.init();
  const p = canvasPos(e);
  if (state.mode === 'menu') {
    const b = START_BTN;
    if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) startCountdown();
    return;
  }
  if (state.mode === 'finish') { startCountdown(); return; }
  if (state.mode === 'race') {
    // Item panel (bottom-right) uses the item; elsewhere hold to steer.
    if (p.x > VIEW_W - 214 && p.y > VIEW_H - 146) { useItem(state.karts[0]); return; }
    mouseSteer = p.x < VIEW_W / 2 ? -1 : 1;
  }
});
window.addEventListener('pointerup', () => { mouseSteer = 0; });
canvas.addEventListener('pointerleave', () => { mouseSteer = 0; });

function startCountdown() {
  const keepTick = state.tick;
  state = newRace('countdown');
  state.tick = keepTick;
  state.countdown = 3.6;
  state.lastCount = 4;
}

// ------------------------------------------------------------------ items
function giveItem(kart) {
  if (kart.heldItem) return;
  const { places } = computePlaces(state.karts);
  const place = places.get(kart.index) || 8;
  // Weighted by position: leaders get defence, trailers get speed.
  const pool = place <= 2
    ? ['shield', 'oil', 'shield', 'turbo']
    : place >= 6
      ? ['turbo', 'magnet', 'turbo', 'shield']
      : ['turbo', 'oil', 'shield', 'magnet'];
  kart.heldItem = pool[Math.floor(rng() * pool.length)];
  if (kart.isPlayer) {
    AudioSys.pickup();
    showMessage(ITEMS.find((i) => i.id === kart.heldItem).name + '!', 1.4);
    spawnParticles(VIEW_W / 2, VIEW_H - 150, 18, ['#ffd23e', '#ffffff', '#ff8a1a'], 200, 7);
  }
}

function useItem(kart) {
  if (!kart.heldItem || kart.finished) return;
  const item = kart.heldItem;
  kart.heldItem = null;
  if (item === 'turbo') {
    kart.boost = Math.max(kart.boost, 2.4);
    if (kart.isPlayer) { AudioSys.boost(); showMessage('TURBO STAR!', 1.2); }
  } else if (item === 'shield') {
    kart.shield = 6;
    if (kart.isPlayer) { AudioSys.beep(660, 0.2, 'sine', 0.16); showMessage('BUBBLE SHIELD!', 1.2); }
  } else if (item === 'oil') {
    state.hazards.push({ z: kart.z - SEG_LEN * 1.2, x: kart.x, owner: kart.index, age: 0 });
    if (state.hazards.length > 24) state.hazards.shift();
    if (kart.isPlayer) { AudioSys.beep(300, 0.16, 'triangle', 0.15); showMessage('OIL SLICK DROPPED!', 1.2); }
  } else if (item === 'magnet') {
    // Pull toward the kart ahead + a speed surge.
    const { sorted } = computePlaces(state.karts);
    const myPlace = sorted.findIndex((k) => k.index === kart.index);
    const target = sorted[Math.max(0, myPlace - 1)];
    if (target && target.index !== kart.index) {
      kart.x = lerp(kart.x, target.x, 0.65);
    }
    kart.boost = Math.max(kart.boost, 1.7);
    if (kart.isPlayer) { AudioSys.sweep(400, 1200, 0.4, 'sine', 0.15); showMessage('MAGNET PULL!', 1.2); }
  }
}

// ---------------------------------------------------------------- physics
function updateKart(kart, dt, steer, throttle, brake, drifting) {
  const track = state.track;
  const seg = segmentAt(track, kart.z);
  const speedPct = kart.speed / MAX_SPEED;
  const centrifugal = 0.31;
  const dx = dt * 2.1 * speedPct;

  if (kart.spin > 0) {
    kart.spin -= dt;
    kart.speed = Math.max(0, kart.speed - MAX_SPEED * 1.6 * dt);
    kart.drift = Math.sin(state.tick * 18 + kart.index) * 0.9;
  } else {
    kart.x += dx * steer;
    kart.x -= dx * speedPct * seg.curve * centrifugal;

    // Drift: hold Shift while steering at speed to charge a boost.
    if (drifting && Math.abs(steer) > 0 && speedPct > 0.42) {
      kart.drift = clamp(kart.drift + steer * dt * 5, -1, 1);
      kart.driftCharge = clamp(kart.driftCharge + dt * 0.75, 0, 1.25);
      if (kart.isPlayer && rng() < 0.65) {
        spawnParticles(VIEW_W / 2 - steer * 90, VIEW_H - 46, 2,
          kart.driftCharge >= 1 ? ['#57c8ff', '#ffffff'] : ['#d8dce8', '#aab3c8'], 90, 9);
      }
    } else {
      if (kart.driftCharge >= 1 && kart.isPlayer) {
        kart.boost = Math.max(kart.boost, 1.5);
        AudioSys.boost();
        showMessage('DRIFT BOOST!', 1.1);
      } else if (kart.driftCharge >= 1) {
        kart.boost = Math.max(kart.boost, 1.2);
      }
      kart.driftCharge = 0;
      kart.drift = lerp(kart.drift, steer * 0.35, dt * 7);
    }

    const boosting = kart.boost > 0;
    const topSpeed = MAX_SPEED * (boosting ? 1.34 : kart.isPlayer ? 1 : kart.skill + 0.1);
    if (throttle) {
      kart.speed += MAX_SPEED * (boosting ? 0.85 : 0.42) * dt;
    } else if (brake) {
      kart.speed -= MAX_SPEED * 0.95 * dt;
    } else {
      kart.speed -= MAX_SPEED * 0.16 * dt;
    }
    if (Math.abs(kart.x) > 1 && kart.speed > OFFROAD_LIMIT) {
      kart.speed -= MAX_SPEED * 0.75 * dt;
      if (kart.isPlayer && rng() < 0.5) {
        spawnParticles(VIEW_W / 2 + (rng() - 0.5) * 160, VIEW_H - 40, 2,
          ['#8a5a2e', '#3fae4a', '#6f4e2e'], 130, 8);
      }
    }
    kart.speed = clamp(kart.speed, 0, topSpeed);
    if (boosting && kart.isPlayer && rng() < 0.8) {
      spawnParticles(VIEW_W / 2 + (rng() - 0.5) * 130, VIEW_H - 34, 2,
        ['#ff7a1a', '#ffd23e'], 120, 8);
    }
  }
  if (kart.boost > 0) kart.boost -= dt;
  if (kart.shield > 0) kart.shield -= dt;
  kart.x = clamp(kart.x, -2.1, 2.1);

  const prevZ = kart.z;
  kart.z += kart.speed * dt;
  kart.total += kart.speed * dt;
  if (kart.z >= track.length) {
    kart.z -= track.length;
    if (kart.crossed) {
      kart.lap += 1;
      if (kart.lap > TOTAL_LAPS && !kart.finished) finishKart(kart);
      else if (kart.isPlayer && kart.lap === TOTAL_LAPS) showMessage('FINAL LAP!', 2.4);
      else if (kart.isPlayer && kart.lap <= TOTAL_LAPS) showMessage(`LAP ${kart.lap}!`, 2);
    } else {
      kart.crossed = true;
      kart.lap = 1;
    }
  }
  void prevZ;

  // Item boxes.
  const segNow = segmentAt(track, kart.z);
  if (segNow.items.length && !kart.heldItem) {
    for (const lane of segNow.items) {
      if (Math.abs(kart.x - lane) < 0.34) { giveItem(kart); break; }
    }
  }
  // Oil hazards.
  for (const hz of state.hazards) {
    if (hz.owner === kart.index && hz.age < 1.2) continue;
    let dz = kart.z - hz.z;
    if (dz > track.length / 2) dz -= track.length;
    if (dz < -track.length / 2) dz += track.length;
    if (Math.abs(dz) < SEG_LEN * 0.55 && Math.abs(kart.x - hz.x) < 0.3 && kart.spin <= 0) {
      if (kart.shield > 0) {
        kart.shield = 0;
        hz.age = 999;
        if (kart.isPlayer) { showMessage('SHIELD SAVED YOU!', 1.6); AudioSys.beep(990, 0.2, 'sine', 0.16); }
      } else if (kart.speed > MAX_SPEED * 0.25) {
        kart.spin = 1.25;
        if (kart.isPlayer) { showMessage('OIL SLICK! SPIN OUT!', 1.8); AudioSys.spin(); }
      }
    }
  }
}

function finishKart(kart) {
  kart.finished = true;
  kart.finishMs = state.timeMs;
  if (kart.isPlayer) {
    state.mode = 'finish';
    state.results = computePlaces(state.karts).sorted;
    confettiBurst();
    AudioSys.fanfare();
    AudioSys.setEngine(0, false);
  }
}

function updateAI(kart, dt) {
  const track = state.track;
  const player = state.karts[0];
  const seg = segmentAt(track, kart.z + SEG_LEN * 6);
  // Racing line: aim inside the upcoming curve, wobble a little.
  let targetX = clamp(-seg.curve * 0.16, -0.62, 0.62)
    + Math.sin(state.tick * 0.55 + kart.wobble) * 0.14;
  // Avoid the kart directly ahead.
  for (const other of state.karts) {
    if (other.index === kart.index) continue;
    let dz = other.z - kart.z;
    if (dz > track.length / 2) dz -= track.length;
    if (dz < -track.length / 2) dz += track.length;
    if (dz > 0 && dz < SEG_LEN * 5 && Math.abs(other.x - kart.x) < 0.4) {
      targetX = clamp(kart.x + (kart.x <= other.x ? -0.55 : 0.55), -0.85, 0.85);
    }
  }
  // Rubber-banding keeps the pack honest but beatable.
  const gap = kart.total - player.total;
  const rubber = clamp(-gap / (track.length * 0.55), -0.07, 0.09);
  const steer = clamp((targetX - kart.x) * 2.4, -1, 1);
  const cornerBrake = Math.abs(seg.curve) >= 4 && kart.speed > MAX_SPEED * 0.82;
  const savedSkill = kart.skill;
  kart.skill = clamp(savedSkill + rubber, 0.8, 1.02);
  updateKart(kart, dt, steer, !cornerBrake, cornerBrake, Math.abs(seg.curve) >= 4);
  kart.skill = savedSkill;
  // AI item use.
  if (kart.heldItem && rng() < dt * 0.22) useItem(kart);
}

function updateCollisions() {
  const track = state.track;
  for (let i = 0; i < state.karts.length; i++) {
    for (let j = i + 1; j < state.karts.length; j++) {
      const a = state.karts[i];
      const b = state.karts[j];
      let dz = b.z - a.z;
      if (dz > track.length / 2) dz -= track.length;
      if (dz < -track.length / 2) dz += track.length;
      if (Math.abs(dz) < SEG_LEN * 0.85 && Math.abs(a.x - b.x) < 0.34) {
        const push = (0.34 - Math.abs(a.x - b.x)) * 0.5 * Math.sign(a.x - b.x || 1);
        a.x = clamp(a.x + push, -1.6, 1.6);
        b.x = clamp(b.x - push, -1.6, 1.6);
        const faster = a.speed > b.speed ? a : b;
        const slower = faster === a ? b : a;
        if (faster.speed - slower.speed > MAX_SPEED * 0.12) {
          faster.speed = slower.speed + MAX_SPEED * 0.06;
          if (a.isPlayer || b.isPlayer) {
            AudioSys.bump();
            spawnParticles(VIEW_W / 2, VIEW_H - 130, 12, ['#ffd23e', '#ffffff'], 190, 6);
          }
        }
      }
    }
  }
}

function update(dt) {
  state.tick += dt;
  // Particles always animate (menu confetti, finish, sparks).
  for (const p of state.particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 260 * dt;
    p.life -= dt;
  }
  state.particles = state.particles.filter((p) => p.life > 0 && p.y < VIEW_H + 40);
  if (state.message && state.tick > state.messageUntil) state.message = '';

  const player = state.karts[0];
  if (state.mode === 'menu') {
    state.skyOffset += dt * 0.35;
    return;
  }
  if (state.mode === 'countdown') {
    state.countdown -= dt;
    const n = Math.ceil(state.countdown);
    if (n !== state.lastCount && n >= 0) {
      state.lastCount = n;
      AudioSys.count(n === 0);
    }
    if (state.countdown <= 0) {
      state.mode = 'race';
      state.timeMs = 0;
      showMessage('GO!', 1.1);
    }
    return;
  }
  if (state.mode === 'pause') return;
  if (state.mode === 'finish') {
    // Victory lap roll-out.
    for (const kart of state.karts) {
      kart.speed = Math.max(MAX_SPEED * 0.3, kart.speed - MAX_SPEED * 0.12 * dt);
      kart.z = (kart.z + kart.speed * dt) % state.track.length;
      if (kart.boost > 0) kart.boost -= dt;
    }
    state.skyOffset += dt * player.speed / MAX_SPEED * 2.2;
    return;
  }

  // Race.
  state.timeMs += dt * 1000;
  for (const hz of state.hazards) hz.age += dt;
  state.hazards = state.hazards.filter((hz) => hz.age < 26);

  const steer = (keys.ArrowLeft || keys.KeyA ? -1 : 0)
    + (keys.ArrowRight || keys.KeyD ? 1 : 0) + mouseSteer;
  const throttle = keys.ArrowUp || keys.KeyW;
  const brake = keys.ArrowDown || keys.KeyS;
  const drifting = keys.ShiftLeft || keys.ShiftRight;
  updateKart(player, dt, clamp(steer, -1, 1), throttle, brake, drifting);
  for (const kart of state.karts) {
    if (!kart.isPlayer && !kart.finished) updateAI(kart, dt);
  }
  updateCollisions();
  const seg = segmentAt(state.track, player.z);
  state.skyOffset += seg.curve * (player.speed / MAX_SPEED) * dt * 1.35;
  AudioSys.setEngine(clamp(player.speed / MAX_SPEED, 0, 1.2), true);
}

// ------------------------------------------------------------- shot mode
const shotParam = new URLSearchParams(window.location.search).get('shot');
if (shotParam === 'start' || shotParam === 'play' || shotParam === 'end') {
  // Verification scenes mirroring tools/shots.mjs.
  if (shotParam === 'start') {
    state = newRace('countdown');
    state.countdown = 2.4;
    state.karts[0].x = 0.1;
  } else if (shotParam === 'play') {
    state = newRace('race');
    const player = state.karts[0];
    player.z = 338 * SEG_LEN;
    player.x = -0.18;
    player.lap = 2;
    player.total = state.track.length + player.z;
    player.speed = MAX_SPEED * 1.12;
    player.boost = 1.4;
    player.heldItem = 'turbo';
    state.timeMs = 96420;
    state.message = 'LAP 2!';
    state.karts[3].z = player.z + 1500;
    state.karts[3].x = 0.34;
    state.karts[3].total = state.track.length + state.karts[3].z;
    state.karts[1].z = player.z + 2900;
    state.karts[1].x = -0.3;
    state.karts[1].total = state.track.length + state.karts[1].z;
  } else {
    state = newRace('finish');
    const player = state.karts[0];
    player.z = 14 * SEG_LEN;
    player.lap = 3;
    player.finished = true;
    player.finishMs = 187340;
    player.total = state.track.length * 3 + player.z;
    state.timeMs = 187340;
    state.karts.forEach((k, i) => {
      if (i === 0) return;
      k.finished = true;
      k.finishMs = 187340 + i * 2400;
      k.total = player.total - i * 1500;
    });
    state.results = computePlaces(state.karts).sorted;
  }
  state.tick = 12.5;
  drawScene(ctx, VIEW_W, VIEW_H, state);
} else {
  let last = performance.now();
  let accumulator = 0;
  const STEP = 1 / 120;
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    accumulator += dt;
    while (accumulator >= STEP) {
      update(STEP);
      accumulator -= STEP;
    }
    drawScene(ctx, VIEW_W, VIEW_H, state);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
