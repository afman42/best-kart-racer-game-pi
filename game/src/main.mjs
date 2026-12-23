import { drawScene, START_BTN, VIEW_W, VIEW_H } from './render.mjs';
import * as T from './track.mjs';

if (typeof document !== 'undefined') {
  const canvas = document.getElementById('game');
  if (!canvas) throw new Error('Canvas #game missing');
  canvas.width = VIEW_W; canvas.height = VIEW_H;
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', 'Turbo Tumble Kart Clash. Enter starts. Arrows or WASD drive, Shift drifts, Space uses item, P pauses, M mutes.');
  canvas.style.touchAction = 'none';
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');
  const keys = new Set();
  let pointer = null, state, rng, countdownMs = 0, messageMs = 0;
  let muted = false, audio = null, engine = null, engineGain = null;
  let hazards = [], pickupCooldown = 0, lastBeep = 4, accumulator = 0;
  const DT = 1 / 60;
  function soundStart() {
    try {
      if (!audio) {
        const Audio = window.AudioContext || window.webkitAudioContext;
        if (!Audio) return;
        audio = new Audio();
        engine = audio.createOscillator(); engine.type = 'sawtooth';
        engineGain = audio.createGain(); engineGain.gain.value = 0;
        engine.connect(engineGain); engineGain.connect(audio.destination); engine.start();
      }
      if (audio.state === 'suspended') void audio.resume().catch(() => {});
    } catch { audio = null; engine = null; engineGain = null; }
  }
  function tone(frequency, duration = 0.12, volume = 0.07, delay = 0) {
    if (!audio || muted) return;
    const oscillator = audio.createOscillator(), gain = audio.createGain();
    const start = audio.currentTime + delay;
    oscillator.type = 'square'; oscillator.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
    oscillator.connect(gain); gain.connect(audio.destination);
    oscillator.start(start); oscillator.stop(start + duration + 0.02);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  }
  function notify(text, duration = 1800) { state.message = text; messageMs = duration; }
  function reset(mode = 'menu') {
    const track = T.buildTrack();
    const karts = T.makeKarts(track);
    rng = T.makeRng(20261223);
    state = { mode, track, karts, playerIndex: 0, lap: 1, position: 8, timeMs: 0, heldItem: null, message: 'CLOVER COAST / TURBO CUP', countdown: mode === 'countdown' ? 3 : null, results: null, particles: [], camZ: karts[0].z - T.PLAYER_Z, tick: 0 };
    karts.forEach((k, i) => {
      k.progress = k.z; k.boostMs = 0; k.shieldMs = 0; k.driftCharge = 0; k.bumpMs = 0;
      k.skill = 0.82 + i * 0.013; k.aiItemMs = 4500 + i * 1100;
    });
    hazards = []; countdownMs = 3100; lastBeep = 4; pickupCooldown = 0; messageMs = 2500;
    T.computePlaces(karts);
  }
  function start() { soundStart(); reset('countdown'); canvas.focus(); }
  function useItem() {
    if (state.mode !== 'race' || !state.heldItem) return;
    const p = state.karts[0];
    const id = state.heldItem; state.heldItem = null;
    if (id === 'turbo') { p.boostMs = Math.max(p.boostMs, 2100); notify('TURBO STAR! FULL THROTTLE'); tone(660, 0.22); tone(990, 0.25, 0.06, 0.12); }
    if (id === 'oil') {
      hazards.push({ z: (p.z - 220 + state.track.length) % state.track.length, x: p.x, life: 6500, owner: p });
      notify('OIL SLICK! WATCH YOUR MIRRORS'); tone(180, 0.18);
    }
    if (id === 'shield') { p.shieldMs = 5500; notify('BUBBLE SHIELD! BUMP PROOF'); tone(880, 0.3); }
    if (id === 'magnet') {
      const ahead = state.karts.filter(k => k !== p && k.progress > p.progress && !k.finished).sort((a, b) => a.progress - b.progress)[0];
      p.magnetTarget = ahead ?? null; p.magnetMs = 2300; p.boostMs = 2300;
      notify('MAGNET PULL! CLOSE THE GAP'); tone(440, 0.15); tone(880, 0.2, 0.06, 0.12);
    }
  }
  function finishRace() {
    const sorted = [...state.karts].sort((a, b) => a.finishMs - b.finishMs);
    sorted.forEach((k, i) => { k.place = i + 1; });
    state.position = state.karts[0].place;
    state.results = sorted.map(k => ({ name: k.name, color: k.color, timeMs: k.finishMs, isPlayer: k.isPlayer }));
    state.mode = 'finish';
    notify(state.position === 1 ? 'CHECKERED FLAG / YOU WIN!' : `CHECKERED FLAG / PLACE ${state.position}`, Infinity);
    [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.3, 0.06, i * 0.15));
    state.particles = Array.from({ length: 120 }, () => ({ kind: 'confetti', x: rng() * VIEW_W, y: rng() * VIEW_H, size: 3 + rng() * 5, vy: 20 + rng() * 50, color: ['#ffce74', '#ff8f9e', '#90ebd8', '#fff1da', '#aeb9ff'][Math.floor(rng() * 5)] }));
  }
  function update(dt) {
    const ms = dt * 1000;
    if (state.mode === 'pause') return;
    state.tick++;
    if (state.mode === 'finish') {
      for (const p of state.particles) p.y = (p.y + (p.vy ?? 40) * dt) % VIEW_H;
      return;
    }
    if (state.mode === 'menu') return;
    if (state.mode === 'countdown') {
      countdownMs -= ms;
      state.countdown = Math.max(0, Math.ceil((countdownMs - 100) / 1000));
      if (state.countdown !== lastBeep) { tone(state.countdown ? 440 : 880, 0.17); lastBeep = state.countdown; }
      if (countdownMs < -650) { state.mode = 'race'; state.countdown = null; notify('GO! CHASE THE CHECKERED FLAG'); }
      return;
    }
    state.timeMs += ms;
    messageMs -= ms;
    if (messageMs <= 0) state.message = '';
    pickupCooldown = Math.max(0, pickupCooldown - ms);
    const player = state.karts[0];
    const track = state.track;
    const steer = Number(keys.has('ArrowRight') || keys.has('KeyD') || pointer === 1) - Number(keys.has('ArrowLeft') || keys.has('KeyA') || pointer === -1);
    const brake = keys.has('ArrowDown') || keys.has('KeyS');
    const accelerate = keys.has('ArrowUp') || keys.has('KeyW') || pointer !== null;
    for (let i = 0; i < state.karts.length; i++) {
      const k = state.karts[i];
      if (k.finished) continue;
      const oldZ = k.z;
      const oldProgress = k.progress;
      const seg = T.segmentAt(track, k.z);
      k.boostMs = Math.max(0, k.boostMs - ms); k.shieldMs = Math.max(0, k.shieldMs - ms); k.bumpMs = Math.max(0, k.bumpMs - ms);
      if (k.isPlayer) {
        const wasDrifting = k.drifting;
        k.drifting = (keys.has('ShiftLeft') || keys.has('ShiftRight')) && !!steer && k.speed > T.MAX_SPEED * 0.3;
        if (k.drifting) k.driftCharge = Math.min(1600, k.driftCharge + ms);
        if (wasDrifting && !k.drifting) {
          if (k.driftCharge > 420) { k.boostMs = Math.max(k.boostMs, k.driftCharge); tone(720, 0.15); notify('DRIFT BOOST!'); }
          k.driftCharge = 0;
        }
        const target = brake ? 0 : accelerate ? T.MAX_SPEED : T.MAX_SPEED * 0.66;
        const acceleration = brake ? -T.MAX_SPEED * 1.65 : k.speed < target ? T.MAX_SPEED * 0.52 : -T.MAX_SPEED * 0.3;
        k.speed = Math.max(0, k.speed + acceleration * dt);
        k.x += steer * dt * (0.55 + k.speed / T.MAX_SPEED * 1.2) * (k.drifting ? 1.35 : 1);
        k.x -= seg.curve * dt * 0.24 * (k.speed / T.MAX_SPEED) ** 2;
        if (k.magnetMs > 0) {
          k.magnetMs -= ms;
          if (k.magnetTarget && !steer) k.x = T.lerp(k.x, k.magnetTarget.x, dt * 2);
        }
        if (Math.abs(k.x) > 1.02 && k.speed > T.OFFROAD_LIMIT) k.speed = Math.max(T.OFFROAD_LIMIT, k.speed - T.MAX_SPEED * dt * 1.25);
      } else {
        const gap = player.progress - k.progress;
        const rubber = T.clamp(gap / 24000, -0.075, 0.09);
        const target = T.MAX_SPEED * (k.skill + rubber - Math.abs(seg.curve) * 0.012);
        k.speed += T.clamp(target - k.speed, -T.MAX_SPEED * dt * 0.7, T.MAX_SPEED * dt * 0.43);
        const line = -seg.curve * 0.11 + (i % 2 ? -0.25 : 0.25) + Math.sin(state.tick * 0.009 + i) * 0.11;
        k.x = T.lerp(k.x, line, dt * 1.7);
        k.aiItemMs -= ms;
        if (k.aiItemMs < 0) {
          k.aiItemMs = 6500 + rng() * 7000;
          if (rng() < 0.72) k.boostMs = 700;
          else hazards.push({ z: (k.z - 240 + track.length) % track.length, x: k.x, life: 5000, owner: k });
        }
      }
      k.x = T.clamp(k.x, -1.8, 1.8);
      k.boosting = k.boostMs > 0;
      if (k.boosting && Math.abs(k.x) <= 1.02) k.speed = Math.min(T.MAX_SPEED * 1.28, k.speed + T.MAX_SPEED * dt * 1.7);
      else k.speed = Math.min(T.MAX_SPEED, k.speed);
      const distance = k.speed * dt;
      const remaining = track.length * T.TOTAL_LAPS - oldProgress;
      k.progress += distance;
      k.z += distance;
      while (k.z >= track.length) { k.z -= track.length; k.lap++; if (k.isPlayer && k.lap < T.TOTAL_LAPS) notify(`LAP ${k.lap + 1} / 3${k.lap === 2 ? ' / FINAL LAP!' : ''}`, 2500); }
      if (k.lap >= T.TOTAL_LAPS) {
        k.finished = true;
        k.finishMs = state.timeMs - ms + Math.max(0, remaining) / Math.max(1, k.speed) * 1000;
        k.progress = track.length * T.TOTAL_LAPS;
        if (k.isPlayer) notify('FINISHED! WAITING FOR THE FIELD', Infinity);
      }
      if (k.isPlayer && !state.heldItem && pickupCooldown <= 0) {
        const first = Math.floor(oldZ / T.SEG_LEN), passed = Math.ceil(distance / T.SEG_LEN) + 1;
        for (let j = 0; j <= passed; j++) {
          const itemSeg = track.segments[(first + j) % track.segCount];
          const depth = ((itemSeg.index * T.SEG_LEN - oldZ) % track.length + track.length) % track.length;
          if (itemSeg.itemBox && depth <= distance + 90 && Math.abs(k.x - itemSeg.itemOffset) < 0.37) {
            const roll = rng();
            state.heldItem = state.position > 4 ? (roll < 0.48 ? 'turbo' : roll < 0.76 ? 'magnet' : 'shield') : (roll < 0.35 ? 'oil' : roll < 0.62 ? 'shield' : roll < 0.88 ? 'turbo' : 'magnet');
            pickupCooldown = 1800; notify(`${T.itemById(state.heldItem).name.toUpperCase()} / SPACE TO USE`); tone(990, 0.12); break;
          }
        }
      }
    }
    for (const h of hazards) {
      h.life -= ms;
      for (const k of state.karts) {
        if (k === h.owner || k.finished || k.shieldMs > 0 || k.bumpMs > 0) continue;
        const gap = Math.abs(((k.z - h.z + track.length / 2) % track.length + track.length) % track.length - track.length / 2);
        if (gap < 190 && Math.abs(k.x - h.x) < 0.24) { k.speed *= 0.48; k.bumpMs = 900; h.life = 0; if (k.isPlayer) { notify('OIL SLICK! GET BACK ON LINE'); tone(95, 0.18); } }
      }
    }
    hazards = hazards.filter(h => h.life > 0);
    if (!player.finished && player.bumpMs <= 0) for (const other of state.karts.slice(1)) {
      if (other.finished) continue;
      const gap = Math.abs(((other.z - player.z + track.length / 2) % track.length + track.length) % track.length - track.length / 2);
      if (gap < 170 && T.overlap(player.x, 0.22, other.x, 0.22)) {
        if (player.shieldMs <= 0) { player.speed *= 0.76; player.x += player.x > other.x ? 0.12 : -0.12; tone(110, 0.1); }
        other.speed *= player.shieldMs > 0 ? 0.65 : 0.92; player.bumpMs = 600; break;
      }
    }
    const sorted = T.computePlaces(state.karts);
    const finishers = sorted.filter(k => k.finished).sort((a, b) => a.finishMs - b.finishMs);
    const ordered = [...finishers, ...sorted.filter(k => !k.finished)];
    ordered.forEach((k, i) => { k.place = i + 1; });
    state.position = player.place; state.lap = Math.min(3, player.lap + 1);
    state.camZ = player.z - T.PLAYER_Z;
    state.particles = state.particles.filter(p => (p.life -= ms) > 0);
    for (const p of state.particles) { p.y += dt * 200; p.x += (p.vx ?? 0) * dt; }
    if (player.boosting || player.drifting) for (let i = 0; i < 2; i++) state.particles.push({ x: VIEW_W / 2 + player.x * 460 + (rng() - 0.5) * 120, y: 409, size: 2 + rng() * 3, life: 340, vx: (rng() - 0.5) * 120, color: player.boosting ? '#ffdd7d' : '#9af3ff' });
    if (state.karts.every(k => k.finished)) finishRace();
  }
  function pointerPoint(event) {
    const r = canvas.getBoundingClientRect();
    return { x: (event.clientX - r.left) * VIEW_W / r.width, y: (event.clientY - r.top) * VIEW_H / r.height };
  }
  function keyDown(e) {
    const managed = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Enter', 'ShiftLeft', 'ShiftRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyP', 'KeyM'];
    if (!managed.includes(e.code)) return;
    e.preventDefault(); soundStart(); keys.add(e.code);
    if (e.repeat) return;
    if (e.code === 'Enter' && ['menu', 'finish'].includes(state.mode)) start();
    if (e.code === 'Space') useItem();
    if (e.code === 'KeyP' && ['race', 'pause'].includes(state.mode)) { state.mode = state.mode === 'race' ? 'pause' : 'race'; accumulator = 0; }
    if (e.code === 'KeyM') { muted = !muted; if (engineGain) engineGain.gain.value = 0; notify(muted ? 'SOUND OFF' : 'SOUND ON'); }
  }
  window.addEventListener('keydown', keyDown);
  window.addEventListener('keyup', e => keys.delete(e.code));
  const clearInput = () => { keys.clear(); pointer = null; if (state.mode === 'race') state.mode = 'pause'; if (engineGain) engineGain.gain.value = 0; };
  window.addEventListener('blur', clearInput);
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearInput(); });
  canvas.addEventListener('pointerdown', e => {
    e.preventDefault(); soundStart(); canvas.focus();
    const p = pointerPoint(e);
    if (state.mode === 'menu') {
      if (p.x >= START_BTN.x && p.x <= START_BTN.x + START_BTN.w && p.y >= START_BTN.y && p.y <= START_BTN.y + START_BTN.h) start();
    } else if (state.mode === 'finish') start();
    else if (p.x >= 20 && p.x <= 261 && p.y >= VIEW_H - 105 && p.y <= VIEW_H - 33) useItem();
    else { pointer = p.x < VIEW_W / 2 ? -1 : 1; canvas.setPointerCapture(e.pointerId); }
  });
  canvas.addEventListener('pointermove', e => { if (pointer !== null) pointer = pointerPoint(e).x < VIEW_W / 2 ? -1 : 1; });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(name, () => { pointer = null; });
  reset();
  const shot = new URLSearchParams(location.search).get('shot');
  if (['start', 'play', 'end'].includes(shot)) {
    state.mode = shot === 'start' ? 'countdown' : shot === 'play' ? 'race' : 'finish';
    state.tick = shot === 'start' ? 60 : shot === 'play' ? 216 : 360;
    if (shot === 'start') state.countdown = 3;
    if (shot === 'play') {
      state.lap = 2; state.position = 3; state.timeMs = 74632; state.heldItem = 'turbo'; state.message = 'TURBO STAR! CHASE THE LEAD'; state.countdown = null;
      const p = state.karts[0]; p.z = 53 * T.SEG_LEN + 90; p.x = -0.23; p.lap = 1; p.speed = T.MAX_SPEED * 1.13; p.boosting = true; p.drifting = true;
      state.camZ = p.z - T.PLAYER_Z;
      state.karts.slice(1).forEach((k, i) => { k.z = p.z + [980, 1870, -1200, -2300, -3400, -4300, -5300][i]; k.x = [-0.35, 0.46, 0.5, -0.5, 0.2, -0.3, 0.4][i]; k.lap = 1; k.speed = T.MAX_SPEED * 0.85; k.boosting = i === 1; });
      state.track.segments[60].itemBox = true; state.track.segments[60].itemOffset = 0.38;
      const random = T.makeRng(83);
      state.particles = Array.from({ length: 38 }, () => ({ x: 560 + random() * 260, y: 365 + random() * 92, size: 2 + random() * 3, color: random() > 0.5 ? '#fff2a4' : '#73efff' }));
    } else if (shot === 'end') {
      state.lap = 3; state.position = 1; state.timeMs = 112408; state.countdown = null; state.message = 'CHECKERED FLAG / YOU WIN!';
      const p = state.karts[0]; p.z = 280; p.x = -0.46; p.lap = 3; p.finished = true; p.speed = T.MAX_SPEED * 0.4;
      state.camZ = state.track.length + p.z - T.PLAYER_Z;
      state.karts.slice(1).forEach((k, i) => { k.z = state.track.length - 450 - i * 430; k.x = i % 2 ? -0.3 : 0.45; k.lap = 2; });
      state.results = T.RACERS.map((r, i) => ({ name: r.name, color: r.color, timeMs: state.timeMs + i * 734, isPlayer: i === 0 }));
      const random = T.makeRng(2026);
      state.particles = Array.from({ length: 125 }, () => ({ kind: 'confetti', x: random() * VIEW_W, y: 88 + random() * 340, size: 3 + random() * 5, color: ['#ffce74', '#ff8f9e', '#90ebd8', '#fff1da', '#aeb9ff'][Math.floor(random() * 5)] }));
    }
    drawScene(ctx, VIEW_W, VIEW_H, state);
    window.__kartShotReady = true;
  } else {
    let previous = performance.now();
    function frame(now) {
      accumulator += Math.min(0.1, Math.max(0, (now - previous) / 1000)); previous = now;
      while (accumulator >= DT) { update(DT); accumulator -= DT; }
      if (audio && engineGain && engine) {
        const running = state.mode === 'race' && !muted && !state.karts[0].finished;
        engineGain.gain.setTargetAtTime(running ? 0.018 : 0, audio.currentTime, 0.05);
        engine.frequency.setTargetAtTime(42 + state.karts[0].speed / T.MAX_SPEED * 110, audio.currentTime, 0.04);
      }
      drawScene(ctx, VIEW_W, VIEW_H, state);
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }
}
