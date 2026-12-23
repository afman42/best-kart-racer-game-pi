// Turbo Tumble Kart Clash — renderer.
//
// Draws the whole scene with a deliberately tiny ctx subset so the exact
// same code renders in the browser and in the Node software rasterizer
// (tools/shots.mjs): fillStyle (hex/rgba), globalAlpha, fillRect, and path
// fills (beginPath/moveTo/lineTo/closePath/fill, arc+fill). No gradients,
// no strokes, no fillText (bitmap font), no transforms, no images.
//
// State shape (shared by main.mjs and tools/shots.mjs):
//   {
//     mode: 'menu'|'countdown'|'race'|'pause'|'finish',
//     track, karts: [{name,color,dark,helmet,suit,x,z,speed,lap,total,
//                     isPlayer,finished,finishMs,heldItem,boost,shield,
//                     spin,drift,index}],
//     playerIndex, timeMs, countdown (seconds left, float), message,
//     hazards: [{z,x}], particles: [{x,y,vx,vy,life,maxLife,color,size,shape}],
//     skyOffset, tick (seconds, for animation), results: [kart,...]|null,
//     muted, bestLapMs
//   }

import { drawText, drawTextShadow, textWidth } from './font.mjs';
import {
  SEG_LEN, ROAD_W, DRAW_DIST, CAM_HEIGHT, CAM_DEPTH, PLAYER_Z,
  TOTAL_LAPS, MAX_SPEED, clamp, lerp, formatTime, itemById, computePlaces,
} from './track.mjs';

export const VIEW_W = 1280;
export const VIEW_H = 480;
// Menu START button in design coordinates (main.mjs hit-tests clicks).
export const START_BTN = { x: 490, y: 356, w: 300, h: 56 };

const SKY = ['#2b6cb8', '#3578c4', '#4185cf', '#4f93da', '#62a3e4', '#79b3ec', '#93c4f2', '#b3d7f8'];
const GRASS = ['#3fae4a', '#359c40'];
const ROAD = ['#5a5f6e', '#545866'];
const RUMBLE = ['#e63b2e', '#f4f1e8'];
const LANE = '#f7e9a0';

function poly(ctx, x1, y1, x2, y2, x3, y3, x4, y4, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x3, y3);
  ctx.lineTo(x4, y4);
  ctx.closePath();
  ctx.fill();
}

function tri(ctx, x1, y1, x2, y2, x3, y3, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.lineTo(x3, y3);
  ctx.closePath();
  ctx.fill();
}

function circle(ctx, x, y, r, color) {
  if (r <= 0) return;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

function rect(ctx, x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function panel(ctx, x, y, w, h, fill = '#12142e', border = '#ffd23e') {
  rect(ctx, x - 3, y - 3, w + 6, h + 6, border);
  rect(ctx, x, y, w, h, fill);
}

// ---------------------------------------------------------------- skyline
function drawSky(ctx, W, H, state) {
  const horizon = H * 0.52;
  const bandH = horizon / SKY.length;
  for (let i = 0; i < SKY.length; i++) rect(ctx, 0, i * bandH, W, bandH + 1, SKY[i]);

  // Sun with soft halo.
  const sunX = W * 0.82 - (state.skyOffset * 14) % (W * 0.4);
  const sunY = H * 0.16;
  ctx.globalAlpha = 0.22;
  circle(ctx, sunX, sunY, H * 0.17, '#fff3b0');
  ctx.globalAlpha = 0.35;
  circle(ctx, sunX, sunY, H * 0.115, '#ffe98a');
  ctx.globalAlpha = 1;
  circle(ctx, sunX, sunY, H * 0.075, '#fff7cc');

  // Clouds drifting with parallax.
  ctx.globalAlpha = 0.92;
  for (let i = 0; i < 9; i++) {
    const speed = 6 + i * 2.2;
    let cx = ((i * 317 + state.tick * speed - state.skyOffset * (18 + i * 5)) % (W + 340)) - 170;
    if (cx < -170) cx += W + 340;
    const cy = H * (0.07 + (i % 4) * 0.055);
    const s = 0.7 + (i % 3) * 0.35;
    circle(ctx, cx, cy, 26 * s, '#ffffff');
    circle(ctx, cx + 34 * s, cy + 5 * s, 20 * s, '#ffffff');
    circle(ctx, cx - 36 * s, cy + 7 * s, 18 * s, '#eef6ff');
    rect(ctx, cx - 52 * s, cy, 104 * s, 15 * s, '#ffffff');
  }
  ctx.globalAlpha = 1;

  // Mountain range (far parallax) with snow caps.
  const mOff = -((state.skyOffset * 46) % 360);
  ctx.fillStyle = '#5b7fb8';
  ctx.beginPath();
  ctx.moveTo(-360, horizon);
  for (let x = -360; x <= W + 360; x += 90) {
    const peak = horizon - H * (0.16 + 0.1 * Math.abs(Math.sin((x + mOff) * 0.011)));
    ctx.lineTo(x + mOff + 45, peak);
    ctx.lineTo(x + mOff + 90, horizon - H * 0.045);
  }
  ctx.lineTo(W + 360, horizon);
  ctx.closePath();
  ctx.fill();
  for (let x = -360; x <= W + 360; x += 90) {
    const px = x + mOff + 45;
    const peak = horizon - H * (0.16 + 0.1 * Math.abs(Math.sin((x + mOff) * 0.011)));
    tri(ctx, px - 13, peak + H * 0.045, px + 13, peak + H * 0.045, px, peak, '#ffffff');
  }

  // Rolling hills (near parallax).
  const hOff = -((state.skyOffset * 110) % 520);
  ctx.fillStyle = '#2e8f57';
  ctx.beginPath();
  ctx.moveTo(-520, horizon + 2);
  for (let x = -520; x <= W + 520; x += 130) {
    ctx.lineTo(x + hOff + 65, horizon - H * (0.05 + 0.035 * Math.sin((x + hOff) * 0.017)));
    ctx.lineTo(x + hOff + 130, horizon - H * 0.018);
  }
  ctx.lineTo(W + 520, horizon + 2);
  ctx.closePath();
  ctx.fill();
  rect(ctx, 0, horizon, W, H - horizon, GRASS[1]);
}

// ---------------------------------------------------------------- sprites
function drawPine(ctx, x, baseY, h, variant) {
  const greens = ['#14663c', '#1a7a45', '#0f5132', '#1f8a4c'];
  const g = greens[variant % 4];
  const w = h * 0.52;
  rect(ctx, x - h * 0.035, baseY - h * 0.16, h * 0.07, h * 0.16, '#6f4e2e');
  for (let i = 0; i < 3; i++) {
    const ty = baseY - h * (0.12 + i * 0.27);
    const tw = w * (1 - i * 0.26);
    tri(ctx, x - tw / 2, ty, x + tw / 2, ty, x, ty - h * 0.42, i % 2 ? g : '#1f8a4c');
  }
}

function drawGrandstand(ctx, x, baseY, w, seedI) {
  const h = w * 0.52;
  const top = baseY - h;
  rect(ctx, x - w / 2, top + h * 0.22, w, h * 0.78, '#d8dce8');           // stand body
  rect(ctx, x - w / 2, top + h * 0.22, w, h * 0.1, '#b9c0d4');
  // Crowd dots (deterministic per stand).
  const crowd = ['#e63b2e', '#ffd23e', '#3e9be6', '#ff7ab8', '#37c978', '#ffffff', '#ffb02e'];
  const cols = Math.max(4, Math.floor(w / 14));
  const rows = 5;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const n = Math.sin(seedI * 91.7 + r * 37.3 + c * 17.9) * 43758.5;
      const col = crowd[Math.floor(Math.abs(n % 1) * crowd.length)];
      const dx = x - w / 2 + (c + 0.5) * (w / cols);
      const dy = top + h * (0.4 + r * 0.115);
      rect(ctx, dx - w * 0.012, dy, Math.max(2, w * 0.024), Math.max(2, h * 0.07), col);
    }
  }
  poly(ctx, x - w * 0.58, top + h * 0.24, x + w * 0.58, top + h * 0.24,
       x + w * 0.46, top, x - w * 0.46, top, '#e63b2e');                 // roof
  rect(ctx, x - w * 0.58, top + h * 0.24, w * 1.16, h * 0.045, '#ffffff');
  rect(ctx, x - w / 2, baseY - h * 0.06, w, h * 0.06, '#8a93ad');
}

function drawBanner(ctx, cx, baseY, roadW, tick) {
  const poleH = roadW * 1.05;
  const px = roadW * 1.32;
  rect(ctx, cx - px - roadW * 0.03, baseY - poleH, roadW * 0.06, poleH, '#39415e');
  rect(ctx, cx + px - roadW * 0.03, baseY - poleH, roadW * 0.06, poleH, '#39415e');
  circle(ctx, cx - px, baseY - poleH, roadW * 0.055, '#ffd23e');
  circle(ctx, cx + px, baseY - poleH, roadW * 0.055, '#ffd23e');
  const bw = px * 2;
  const bh = roadW * 0.34;
  const by = baseY - poleH + roadW * 0.04;
  rect(ctx, cx - bw / 2, by, bw, bh, '#2456c8');
  rect(ctx, cx - bw / 2, by, bw, bh * 0.16, '#ffd23e');
  rect(ctx, cx - bw / 2, by + bh * 0.84, bw, bh * 0.16, '#e63b2e');
  // Checker trim.
  const sq = bw / 24;
  for (let i = 0; i < 24; i++) {
    if (i % 2 === 0) rect(ctx, cx - bw / 2 + i * sq, by + bh * 0.16, sq, bh * 0.1, '#14121f');
    else rect(ctx, cx - bw / 2 + i * sq, by + bh * 0.16, sq, bh * 0.1, '#ffffff');
  }
  if (bw > 190) {
    const scale = Math.max(1, Math.floor(bh * 0.52 / 7));
    drawTextShadow(ctx, 'TURBO TUMBLE', cx, by + bh * 0.34, scale, '#ffffff', 'center');
  }
  // Pennant flags fluttering on the poles.
  const flut = Math.sin(tick * 6) * roadW * 0.02;
  tri(ctx, cx - px, baseY - poleH, cx - px + roadW * 0.3, baseY - poleH + roadW * 0.07 + flut,
      cx - px, baseY - poleH + roadW * 0.15, '#ff7ab8');
  tri(ctx, cx + px, baseY - poleH, cx + px - roadW * 0.3, baseY - poleH + roadW * 0.07 - flut,
      cx + px, baseY - poleH + roadW * 0.15, '#37c978');
}

function drawSign(ctx, x, baseY, h, variant) {
  const boards = [
    ['#2456c8', 'GO!'], ['#e63b2e', 'LAP'], ['#1a7a45', 'ITEMS'], ['#b87200', 'DRIFT'],
  ];
  const [bg, label] = boards[variant % 4];
  rect(ctx, x - h * 0.03, baseY - h * 0.55, h * 0.06, h * 0.55, '#5c4632');
  const bw = h * 0.95;
  const bh = h * 0.42;
  rect(ctx, x - bw / 2 - 3, baseY - h - 3, bw + 6, bh + 6, '#ffffff');
  rect(ctx, x - bw / 2, baseY - h, bw, bh, bg);
  if (bw > 64) {
    const scale = Math.max(1, Math.floor(bh * 0.55 / 7));
    drawText(ctx, label, x, baseY - h + bh * 0.24, scale, '#ffffff', 'center');
  }
}

function drawSprite(ctx, sprite, x, baseY, scale, W, tick, segIndex) {
  const unit = scale * W / 2; // pixels per world unit at this depth
  switch (sprite.type) {
    case 'pine': drawPine(ctx, x, baseY, 1150 * unit, sprite.variant || 0); break;
    case 'grandstand': drawGrandstand(ctx, x, baseY, 2600 * unit, segIndex); break;
    case 'banner': drawBanner(ctx, x, baseY, ROAD_W * unit, tick); break;
    case 'sign': drawSign(ctx, x, baseY, 780 * unit, sprite.variant || 0); break;
    case 'cone': {
      const h = 300 * unit;
      tri(ctx, x - h * 0.42, baseY, x + h * 0.42, baseY, x, baseY - h, '#ff7a1a');
      rect(ctx, x - h * 0.26, baseY - h * 0.52, h * 0.52, h * 0.2, '#ffffff');
      rect(ctx, x - h * 0.5, baseY - h * 0.06, h, h * 0.06, '#d85d00');
      break;
    }
    case 'flag': {
      const h = 950 * unit;
      rect(ctx, x - 2, baseY - h, Math.max(2, h * 0.035), h, '#e8e8f0');
      const cols = ['#e63b2e', '#ffd23e', '#3e9be6', '#37c978'];
      const flut = Math.sin(tick * 7 + segIndex) * h * 0.03;
      poly(ctx, x, baseY - h, x + h * 0.52, baseY - h * 0.9 + flut,
           x + h * 0.52, baseY - h * 0.68 + flut, x, baseY - h * 0.76,
           cols[(sprite.variant || 0) % 4]);
      break;
    }
    case 'rock': {
      const w = 620 * unit;
      poly(ctx, x - w / 2, baseY, x + w / 2, baseY, x + w * 0.28, baseY - w * 0.42,
           x - w * 0.3, baseY - w * 0.5, '#8a93ad');
      poly(ctx, x - w * 0.3, baseY - w * 0.5, x + w * 0.28, baseY - w * 0.42,
           x, baseY - w * 0.62, x - w * 0.18, baseY - w * 0.58, '#aab3c8');
      break;
    }
    case 'flower': {
      const h = 260 * unit;
      const cols = ['#ff7ab8', '#ffd23e', '#ffffff', '#ff5d5d'];
      for (let i = -1; i <= 1; i++) {
        const fx = x + i * h * 0.55;
        rect(ctx, fx - 1, baseY - h * 0.6, Math.max(1.5, h * 0.05), h * 0.6, '#1a7a45');
        circle(ctx, fx, baseY - h * 0.72, h * 0.2, cols[((sprite.variant || 0) + i + 4) % 4]);
        circle(ctx, fx, baseY - h * 0.72, h * 0.08, '#fff3b0');
      }
      break;
    }
    case 'balloon': {
      const cols = ['#e63b2e', '#3e9be6', '#ffb02e', '#8a5cff'];
      const r = 330 * unit;
      const by = baseY - 3100 * unit + Math.sin(tick * 0.9 + segIndex) * 60 * unit;
      circle(ctx, x, by, r, cols[(sprite.variant || 0) % 4]);
      circle(ctx, x - r * 0.32, by - r * 0.3, r * 0.34, 'rgba(255,255,255,0.55)');
      poly(ctx, x - r * 0.3, by + r * 0.85, x + r * 0.3, by + r * 0.85,
           x + r * 0.16, by + r * 1.45, x - r * 0.16, by + r * 1.45, '#8a5a2e');
      break;
    }
    default: break;
  }
}

function drawItemBox(ctx, x, baseY, scale, W, tick, phase) {
  const unit = scale * W / 2;
  const s = 460 * unit;
  if (s < 3) return;
  const bob = Math.sin(tick * 3.2 + phase) * s * 0.14;
  const cy = baseY - s * 1.15 + bob;
  ctx.globalAlpha = 0.3;
  circle(ctx, x, cy, s * 0.95, '#ffe98a');
  ctx.globalAlpha = 1;
  // Cube: top, left, right faces.
  poly(ctx, x - s / 2, cy - s / 4, x, cy - s / 2, x + s / 2, cy - s / 4, x, cy, '#ffd23e');
  poly(ctx, x - s / 2, cy - s / 4, x, cy, x, cy + s / 2, x - s / 2, cy + s / 4, '#f2a81d');
  poly(ctx, x + s / 2, cy - s / 4, x, cy, x, cy + s / 2, x + s / 2, cy + s / 4, '#ff8a1a');
  if (s > 26) {
    const fscale = Math.max(1, Math.floor(s * 0.42 / 7));
    drawTextShadow(ctx, '?', x, cy - s * 0.05, fscale, '#ffffff', 'center');
  }
}

// ------------------------------------------------------------------- kart
// Rear-view kart centred at (cx, baseY), total width w.
export function drawKart(ctx, kart, cx, baseY, w, tick, showName = true) {
  if (w < 6) return;
  const h = w * 0.62;
  const lean = (kart.drift || 0) * w * 0.06;
  const spinShake = kart.spin > 0 ? Math.sin(tick * 40) * w * 0.05 : 0;
  cx += lean + spinShake;

  // Shadow.
  ctx.globalAlpha = 0.32;
  poly(ctx, cx - w * 0.52, baseY, cx + w * 0.52, baseY,
       cx + w * 0.42, baseY - h * 0.07, cx - w * 0.42, baseY - h * 0.07, '#0d2b12');
  ctx.globalAlpha = 1;

  // Boost flames.
  if (kart.boost > 0) {
    const flick = 0.75 + 0.45 * Math.abs(Math.sin(tick * 26 + kart.index * 2));
    for (const side of [-1, 1]) {
      const ex = cx + side * w * 0.3;
      const ey = baseY - h * 0.16;
      tri(ctx, ex - w * 0.075, ey, ex + w * 0.075, ey, ex, ey + h * 0.42 * flick, '#ff7a1a');
      tri(ctx, ex - w * 0.045, ey, ex + w * 0.045, ey, ex, ey + h * 0.3 * flick, '#ffd23e');
      tri(ctx, ex - w * 0.02, ey, ex + w * 0.02, ey, ex, ey + h * 0.18 * flick, '#ffffff');
    }
  }

  // Rear wheels (big) + front wheels peeking out.
  const wheel = (wx, wy, ww, wh) => {
    rect(ctx, wx - ww / 2, wy - wh, ww, wh, '#17181f');
    rect(ctx, wx - ww / 2, wy - wh, ww, wh * 0.16, '#2e303c');
    circle(ctx, wx, wy - wh / 2, ww * 0.3, '#c8ccd8');
    circle(ctx, wx, wy - wh / 2, ww * 0.15, kart.dark);
  };
  wheel(cx - w * 0.44, baseY - h * 0.02, w * 0.17, h * 0.34);
  wheel(cx + w * 0.44, baseY - h * 0.02, w * 0.17, h * 0.34);
  wheel(cx - w * 0.34, baseY - h * 0.3, w * 0.11, h * 0.2);
  wheel(cx + w * 0.34, baseY - h * 0.3, w * 0.11, h * 0.2);

  // Chassis / body with shading and stripe.
  poly(ctx, cx - w * 0.42, baseY - h * 0.1, cx + w * 0.42, baseY - h * 0.1,
       cx + w * 0.3, baseY - h * 0.52, cx - w * 0.3, baseY - h * 0.52, kart.color);
  poly(ctx, cx - w * 0.42, baseY - h * 0.1, cx - w * 0.12, baseY - h * 0.1,
       cx - w * 0.14, baseY - h * 0.52, cx - w * 0.3, baseY - h * 0.52, kart.dark);
  poly(ctx, cx - w * 0.07, baseY - h * 0.1, cx + w * 0.07, baseY - h * 0.1,
       cx + w * 0.05, baseY - h * 0.52, cx - w * 0.05, baseY - h * 0.52, '#ffffff');
  // Side pods.
  poly(ctx, cx - w * 0.5, baseY - h * 0.14, cx - w * 0.34, baseY - h * 0.14,
       cx - w * 0.36, baseY - h * 0.36, cx - w * 0.47, baseY - h * 0.36, kart.dark);
  poly(ctx, cx + w * 0.5, baseY - h * 0.14, cx + w * 0.34, baseY - h * 0.14,
       cx + w * 0.36, baseY - h * 0.36, cx + w * 0.47, baseY - h * 0.36, kart.dark);
  // Exhaust pipes.
  rect(ctx, cx - w * 0.36, baseY - h * 0.22, w * 0.12, h * 0.09, '#9aa2b5');
  rect(ctx, cx + w * 0.24, baseY - h * 0.22, w * 0.12, h * 0.09, '#9aa2b5');
  circle(ctx, cx - w * 0.3, baseY - h * 0.175, w * 0.032, '#39415e');
  circle(ctx, cx + w * 0.3, baseY - h * 0.175, w * 0.032, '#39415e');
  // Number plate.
  if (w > 70) {
    rect(ctx, cx - w * 0.11, baseY - h * 0.42, w * 0.22, h * 0.2, '#ffffff');
    const ns = Math.max(1, Math.floor(h * 0.16 / 7));
    drawText(ctx, String(kart.index + 1), cx, baseY - h * 0.4, ns, '#14121f', 'center');
  }

  // Seat + driver torso/arms.
  poly(ctx, cx - w * 0.2, baseY - h * 0.46, cx + w * 0.2, baseY - h * 0.46,
       cx + w * 0.16, baseY - h * 0.72, cx - w * 0.16, baseY - h * 0.72, '#23263a');
  poly(ctx, cx - w * 0.17, baseY - h * 0.5, cx + w * 0.17, baseY - h * 0.5,
       cx + w * 0.13, baseY - h * 0.78, cx - w * 0.13, baseY - h * 0.78, kart.suit);
  poly(ctx, cx - w * 0.17, baseY - h * 0.52, cx - w * 0.3, baseY - h * 0.66,
       cx - w * 0.24, baseY - h * 0.74, cx - w * 0.12, baseY - h * 0.66, kart.suit);
  poly(ctx, cx + w * 0.17, baseY - h * 0.52, cx + w * 0.3, baseY - h * 0.66,
       cx + w * 0.24, baseY - h * 0.74, cx + w * 0.12, baseY - h * 0.66, kart.suit);
  circle(ctx, cx - w * 0.27, baseY - h * 0.7, w * 0.045, '#ffffff'); // gloves
  circle(ctx, cx + w * 0.27, baseY - h * 0.7, w * 0.045, '#ffffff');
  // Steering wheel rim hint.
  poly(ctx, cx - w * 0.16, baseY - h * 0.7, cx + w * 0.16, baseY - h * 0.7,
       cx + w * 0.13, baseY - h * 0.78, cx - w * 0.13, baseY - h * 0.78, '#17181f');

  // Spoiler on struts.
  rect(ctx, cx - w * 0.3, baseY - h * 0.86, w * 0.05, h * 0.3, '#23263a');
  rect(ctx, cx + w * 0.25, baseY - h * 0.86, w * 0.05, h * 0.3, '#23263a');
  poly(ctx, cx - w * 0.46, baseY - h * 0.84, cx + w * 0.46, baseY - h * 0.84,
       cx + w * 0.42, baseY - h * 0.97, cx - w * 0.42, baseY - h * 0.97, kart.dark);
  poly(ctx, cx - w * 0.46, baseY - h * 0.84, cx + w * 0.46, baseY - h * 0.84,
       cx + w * 0.445, baseY - h * 0.885, cx - w * 0.445, baseY - h * 0.885, kart.color);
  rect(ctx, cx - w * 0.48, baseY - h * 0.99, w * 0.045, h * 0.17, kart.color);
  rect(ctx, cx + w * 0.435, baseY - h * 0.99, w * 0.045, h * 0.17, kart.color);

  // Helmet with stripe + visor shadow (rear view).
  const hr = w * 0.13;
  const hy = baseY - h * 0.86;
  circle(ctx, cx, hy, hr, kart.helmet);
  poly(ctx, cx - hr * 0.32, hy - hr * 0.95, cx + hr * 0.32, hy - hr * 0.95,
       cx + hr * 0.26, hy + hr * 0.4, cx - hr * 0.26, hy + hr * 0.4, kart.color);
  circle(ctx, cx - hr * 0.42, hy - hr * 0.42, hr * 0.3, 'rgba(255,255,255,0.65)');
  rect(ctx, cx - hr * 0.9, hy + hr * 0.55, hr * 1.8, hr * 0.28, 'rgba(20,18,31,0.35)');

  // Bubble shield.
  if (kart.shield > 0) {
    ctx.globalAlpha = 0.16 + 0.06 * Math.sin(tick * 5 + kart.index);
    circle(ctx, cx, baseY - h * 0.5, w * 0.5, '#57c8ff');
    ctx.globalAlpha = 0.5;
    circle(ctx, cx - w * 0.2, baseY - h * 0.78, w * 0.13, '#d8f4ff');
    ctx.globalAlpha = 1;
  }
  // Spin stars.
  if (kart.spin > 0 && w > 60) {
    for (let i = 0; i < 3; i++) {
      const a = tick * 7 + i * 2.1 + kart.index;
      const sx = cx + Math.cos(a) * w * 0.24;
      const sy = hy - hr * 1.25 + Math.sin(a) * h * 0.05;
      drawText(ctx, '*', sx, sy, Math.max(1, Math.floor(w / 60)), '#ffd23e', 'center');
    }
  }

  if (showName && w > 84 && w < 200) {
    const ns = Math.max(1, Math.floor(w / 95));
    const label = kart.isPlayer ? 'YOU' : kart.name;
    const tw = textWidth(label, ns);
    const ny = baseY - h * 1.13 - 7 * ns;
    ctx.globalAlpha = 0.72;
    rect(ctx, cx - tw / 2 - 6, ny - 4, tw + 12, 7 * ns + 8, '#14121f');
    ctx.globalAlpha = 1;
    drawText(ctx, label, cx, ny, ns, kart.isPlayer ? '#ffd23e' : '#ffffff', 'center');
    tri(ctx, cx - 6, ny + 7 * ns + 4, cx + 6, ny + 7 * ns + 4, cx, ny + 7 * ns + 12, '#14121f');
  }
}

// -------------------------------------------------------------------- HUD
function drawItemIcon(ctx, item, cx, cy, s) {
  if (!item) {
    drawText(ctx, '-', cx, cy - 7, 2, '#8a93ad', 'center');
    return;
  }
  if (item.id === 'turbo') {
    // Star.
    ctx.fillStyle = item.color;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5;
      const r = i % 2 === 0 ? s : s * 0.45;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    circle(ctx, cx, cy, s * 0.22, '#fff3b0');
  } else if (item.id === 'oil') {
    poly(ctx, cx - s, cy + s * 0.55, cx + s, cy + s * 0.55, cx + s * 0.55, cy - s * 0.1,
         cx - s * 0.55, cy - s * 0.1, item.color);
    circle(ctx, cx - s * 0.3, cy + s * 0.22, s * 0.2, '#7a86c8');
    circle(ctx, cx + s * 0.35, cy + s * 0.34, s * 0.13, '#aab3e8');
  } else if (item.id === 'shield') {
    ctx.globalAlpha = 0.75;
    circle(ctx, cx, cy, s, item.color);
    ctx.globalAlpha = 1;
    circle(ctx, cx - s * 0.34, cy - s * 0.36, s * 0.3, '#e8f9ff');
  } else if (item.id === 'magnet') {
    poly(ctx, cx - s * 0.8, cy - s, cx - s * 0.25, cy - s, cx - s * 0.25, cy + s * 0.25,
         cx - s * 0.8, cy + s * 0.25, item.color);
    poly(ctx, cx + s * 0.25, cy - s, cx + s * 0.8, cy - s, cx + s * 0.8, cy + s * 0.25,
         cx + s * 0.25, cy + s * 0.25, item.color);
    poly(ctx, cx - s * 0.8, cy + s * 0.25, cx + s * 0.8, cy + s * 0.25,
         cx + s * 0.8, cy + s, cx - s * 0.8, cy + s, item.dark);
    rect(ctx, cx - s * 0.8, cy - s, s * 0.55, s * 0.42, '#e8e8f0');
    rect(ctx, cx + s * 0.25, cy - s, s * 0.55, s * 0.42, '#e8e8f0');
  }
}

function drawHud(ctx, W, H, state, player, place) {
  const u = W / VIEW_W;
  // Top-left: lap + time.
  panel(ctx, 18 * u, 16 * u, 252 * u, 86 * u);
  drawText(ctx, 'LAP', 34 * u, 28 * u, Math.max(2, Math.round(3 * u)), '#ffd23e');
  drawTextShadow(ctx, `${Math.min(player.lap, TOTAL_LAPS)}/${TOTAL_LAPS}`,
    118 * u, 22 * u, Math.max(3, Math.round(6 * u)), '#ffffff');
  drawText(ctx, `TIME ${formatTime(state.timeMs)}`, 34 * u, 72 * u,
    Math.max(1, Math.round(2 * u)), '#b3d7f8');

  // Top-right: position + speed.
  panel(ctx, W - 270 * u, 16 * u, 252 * u, 86 * u);
  drawText(ctx, 'POS', W - 254 * u, 28 * u, Math.max(2, Math.round(3 * u)), '#ffd23e');
  drawTextShadow(ctx, `${place}/8`, W - 170 * u, 22 * u,
    Math.max(3, Math.round(6 * u)), place === 1 ? '#ffd23e' : '#ffffff');
  const kmh = Math.round(Math.abs(player.speed) / MAX_SPEED * 168);
  drawText(ctx, `${kmh} KM/H`, W - 254 * u, 72 * u, Math.max(1, Math.round(2 * u)), '#b3d7f8');
  // Speed bar.
  const bw = 118 * u;
  rect(ctx, W - 152 * u, 74 * u, bw, 9 * u, '#23263a');
  rect(ctx, W - 152 * u, 74 * u, bw * clamp(Math.abs(player.speed) / (MAX_SPEED * 1.35), 0, 1),
    9 * u, player.boost > 0 ? '#ff7a1a' : '#37c978');

  // Bottom-right: held item.
  const ix = W - 196 * u;
  const iy = H - 128 * u;
  panel(ctx, ix, iy, 178 * u, 110 * u);
  drawText(ctx, 'ITEM [SPACE]', ix + 89 * u, iy + 10 * u, Math.max(1, Math.round(2 * u)),
    '#ffd23e', 'center');
  const item = itemById(player.heldItem);
  drawItemIcon(ctx, item, ix + 89 * u, iy + 58 * u, 26 * u);
  drawText(ctx, item ? item.name : 'EMPTY', ix + 89 * u, iy + 90 * u,
    Math.max(1, Math.round(2 * u)), item ? '#ffffff' : '#8a93ad', 'center');

  // Bottom-left: race progress bar with kart dots.
  const px = 18 * u;
  const py = H - 64 * u;
  const pw = 330 * u;
  panel(ctx, px, py, pw, 46 * u);
  drawText(ctx, 'RACE', px + 12 * u, py + 8 * u, Math.max(1, Math.round(2 * u)), '#ffd23e');
  const trackTotal = state.track.length * TOTAL_LAPS;
  rect(ctx, px + 12 * u, py + 28 * u, pw - 24 * u, 6 * u, '#39415e');
  for (let lap = 1; lap < TOTAL_LAPS; lap++) {
    rect(ctx, px + 12 * u + (pw - 24 * u) * lap / TOTAL_LAPS, py + 24 * u, 3 * u, 14 * u, '#ffd23e');
  }
  for (const k of state.karts) {
    const frac = clamp((k.total + state.track.length) / (trackTotal + state.track.length), 0, 1);
    const dx = px + 12 * u + (pw - 24 * u) * frac;
    circle(ctx, dx, py + 31 * u, (k.isPlayer ? 8 : 6) * u, k.color);
    circle(ctx, dx, py + 31 * u, (k.isPlayer ? 3.4 : 2.4) * u, '#ffffff');
  }
  if (player.driftCharge > 0.15) {
    drawText(ctx, player.driftCharge >= 1 ? 'DRIFT BOOST READY!' : 'DRIFT CHARGING...',
      px + 12 * u, py - 26 * u, Math.max(1, Math.round(2 * u)),
      player.driftCharge >= 1 ? '#57c8ff' : '#b3d7f8');
  }
  if (state.muted) {
    drawText(ctx, 'MUTED [M]', W / 2, 14 * u, Math.max(1, Math.round(2 * u)), '#ffffff', 'center');
  }
}

// ---------------------------------------------------------------- overlays
function drawMenu(ctx, W, H, state) {
  const u = W / VIEW_W;
  ctx.globalAlpha = 0.42;
  rect(ctx, 0, 0, W, H, '#0d1026');
  ctx.globalAlpha = 1;
  // Title block.
  const tw = 760 * u;
  panel(ctx, W / 2 - tw / 2, 34 * u, tw, 196 * u, 'rgba(13,16,38,0.88)');
  drawTextShadow(ctx, 'TURBO TUMBLE', W / 2, 50 * u, Math.round(8 * u), '#ffd23e', 'center', '#8f1d12');
  drawTextShadow(ctx, 'KART CLASH', W / 2, 118 * u, Math.round(8 * u), '#ffffff', 'center', '#2456c8');
  drawText(ctx, '8 KARTS - ITEMS - DRIFT BOOST - 3 LAPS', W / 2, 190 * u,
    Math.round(2.4 * u), '#93c4f2', 'center');
  // Controls card.
  panel(ctx, W / 2 - 330 * u, 248 * u, 660 * u, 92 * u, 'rgba(13,16,38,0.85)', '#57c8ff');
  const lines = [
    'ARROWS / WASD  DRIVE + STEER      SHIFT  DRIFT',
    'SPACE  USE ITEM      P  PAUSE      M  MUTE',
    'MOUSE: CLICK START, HOLD SIDES TO STEER',
  ];
  lines.forEach((line, i) => {
    drawText(ctx, line, W / 2, (262 + i * 26) * u, Math.round(2.2 * u), '#ffffff', 'center');
  });
  // START button (pulsing).
  const b = START_BTN;
  const pulse = 0.5 + 0.5 * Math.sin(state.tick * 4);
  rect(ctx, (b.x - 4) * u, (b.y - 4) * u, (b.w + 8) * u, (b.h + 8) * u, '#ffffff');
  rect(ctx, b.x * u, b.y * u, b.w * u, b.h * u, pulse > 0.5 ? '#e63b2e' : '#c92f22');
  drawTextShadow(ctx, 'START RACE', W / 2, (b.y + 13) * u, Math.round(4.4 * u), '#ffffff', 'center');
  drawText(ctx, 'PRESS ENTER OR CLICK START', W / 2, (b.y + b.h + 14) * u,
    Math.round(2 * u), '#ffffff', 'center');
}

function drawCountdown(ctx, W, H, state) {
  const u = W / VIEW_W;
  const n = Math.ceil(state.countdown);
  const frac = state.countdown - Math.floor(state.countdown);
  const label = state.countdown <= 0 ? 'GO!' : String(clamp(n, 1, 3));
  const scale = Math.round((10 + (1 - frac) * 5) * u);
  const colors = { 3: '#e63b2e', 2: '#ffb02e', 1: '#ffd23e', 'GO!': '#37c978' };
  // Traffic lights.
  const lx = W / 2;
  const ly = 66 * u;
  panel(ctx, lx - 92 * u, ly - 30 * u, 184 * u, 60 * u, 'rgba(13,16,38,0.9)', '#39415e');
  for (let i = 0; i < 3; i++) {
    const lit = state.countdown <= 0 ? true : (3 - n) >= i;
    circle(ctx, lx + (i - 1) * 56 * u, ly, 19 * u,
      state.countdown <= 0 ? '#37c978' : lit ? '#e63b2e' : '#39415e');
    circle(ctx, lx + (i - 1) * 56 * u - 6 * u, ly - 6 * u, 6 * u, 'rgba(255,255,255,0.5)');
  }
  panel(ctx, W / 2 - 130 * u, H * 0.24 - 14 * u, 260 * u, 9 * scale + 64 * u, 'rgba(13,16,38,0.82)');
  drawTextShadow(ctx, label, W / 2, H * 0.24, scale, colors[label] || '#ffffff', 'center');
  drawText(ctx, 'GET READY...', W / 2, H * 0.24 + 9 * scale, Math.round(3 * u), '#ffffff', 'center');
}

function drawFinish(ctx, W, H, state) {
  const u = W / VIEW_W;
  const results = state.results || computePlaces(state.karts).sorted;
  const pw = 560 * u;
  const ph = 378 * u;
  const px = W / 2 - pw / 2;
  const py = 34 * u;
  panel(ctx, px, py, pw, ph, 'rgba(13,16,38,0.92)');
  const playerPlace = results.findIndex((k) => k.isPlayer) + 1;
  drawTextShadow(ctx, playerPlace === 1 ? 'YOU WIN!' : 'FINISH!',
    W / 2, py + 20 * u, Math.round(7 * u), playerPlace === 1 ? '#ffd23e' : '#ffffff', 'center');
  drawText(ctx, `YOU PLACED ${playerPlace} OF 8`, W / 2, py + 78 * u,
    Math.round(2.6 * u), '#93c4f2', 'center');
  const medals = ['#ffd23e', '#d8dce8', '#e09a5a'];
  results.forEach((k, i) => {
    const ry = py + (108 + i * 27) * u;
    if (k.isPlayer) rect(ctx, px + 16 * u, ry - 5 * u, pw - 32 * u, 26 * u, 'rgba(255,210,62,0.22)');
    circle(ctx, px + 44 * u, ry + 7 * u, 11 * u, medals[i] || '#39415e');
    drawText(ctx, String(i + 1), px + 44 * u, ry, Math.round(2 * u), '#14121f', 'center');
    rect(ctx, px + 66 * u, ry - 2 * u, 20 * u, 16 * u, k.color);
    drawText(ctx, k.isPlayer ? 'YOU' : k.name, px + 98 * u, ry, Math.round(2.6 * u),
      k.isPlayer ? '#ffd23e' : '#ffffff');
    drawText(ctx, k.finished ? formatTime(k.finishMs) : 'DNF', px + pw - 30 * u, ry,
      Math.round(2.6 * u), '#b3d7f8', 'right');
  });
  drawText(ctx, 'PRESS ENTER TO RACE AGAIN', W / 2, py + ph - 30 * u,
    Math.round(2.4 * u), '#ffffff', 'center');
}

function drawParticles(ctx, state) {
  for (const p of state.particles) {
    const a = clamp(p.life / p.maxLife, 0, 1);
    ctx.globalAlpha = a;
    if (p.shape === 'circle') circle(ctx, p.x, p.y, p.size * a + 1, p.color);
    else rect(ctx, p.x - p.size / 2, p.y - p.size / 2, p.size, p.size * 0.62, p.color);
  }
  ctx.globalAlpha = 1;
}

// ------------------------------------------------------------------- scene
export function drawScene(ctx, W, H, state) {
  const track = state.track;
  const player = state.karts[state.playerIndex];
  const { places } = computePlaces(state.karts);
  const place = places.get(player.index) || 8;

  drawSky(ctx, W, H, state);

  const camZ = ((player.z - PLAYER_Z) % track.length + track.length) % track.length;
  const baseSeg = track.segments[Math.floor(camZ / SEG_LEN) % track.count];
  const basePct = (camZ % SEG_LEN) / SEG_LEN;
  const playerSeg = track.segments[Math.floor(((player.z % track.length) + track.length) % track.length / SEG_LEN) % track.count];
  const playerPct = (((player.z % SEG_LEN) + SEG_LEN) % SEG_LEN) / SEG_LEN;
  const camY = CAM_HEIGHT + lerp(playerSeg.y1, playerSeg.y2, playerPct);

  const project = (worldX, worldY, worldZ) => {
    const relZ = worldZ - camZ;
    const scale = CAM_DEPTH / Math.max(1, relZ);
    return {
      scale,
      x: W / 2 + scale * (worldX - player.x * ROAD_W) * W / 2,
      y: H / 2 - scale * (worldY - camY) * H / 2,
      w: scale * ROAD_W * W / 2,
      relZ,
    };
  };

  // Road pass (near to far), storing projections for the sprite pass.
  const drawn = [];
  let x = 0;
  let dx = -(baseSeg.curve * basePct);
  let maxY = H;
  for (let n = 0; n < DRAW_DIST; n++) {
    const seg = track.segments[(baseSeg.index + n) % track.count];
    const looped = seg.index < baseSeg.index;
    const zOff = looped ? track.length : 0;
    const p1 = project(x, seg.y1, seg.index * SEG_LEN + zOff);
    const p2 = project(x + dx, seg.y2, (seg.index + 1) * SEG_LEN + zOff);
    x += dx;
    dx += seg.curve;
    seg._p1 = p1;
    seg._p2 = p2;
    seg._clip = maxY;
    if (p1.relZ <= CAM_DEPTH || p2.y >= p1.y || p2.y >= maxY) continue;
    drawn.push(seg);

    const band = seg.band;
    rect(ctx, 0, p2.y, W, p1.y - p2.y, GRASS[band]);
    // Grass mowing stripes near the road.
    poly(ctx, p1.x - p1.w * 2.6, p1.y, p1.x - p1.w * 1.18, p1.y,
         p2.x - p2.w * 1.18, p2.y, p2.x - p2.w * 2.6, p2.y, band ? '#2f9440' : '#379e46');
    poly(ctx, p1.x + p1.w * 1.18, p1.y, p1.x + p1.w * 2.6, p1.y,
         p2.x + p2.w * 2.6, p2.y, p2.x + p2.w * 1.18, p2.y, band ? '#2f9440' : '#379e46');
    const r1 = p1.w * 1.14;
    const r2 = p2.w * 1.14;
    poly(ctx, p1.x - r1, p1.y, p1.x + r1, p1.y, p2.x + r2, p2.y, p2.x - r2, p2.y, RUMBLE[band]);
    poly(ctx, p1.x - p1.w, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x - p2.w, p2.y, ROAD[band]);
    if (band === 0) {
      for (const laneX of [-1 / 3, 1 / 3]) {
        const lw1 = Math.max(1, p1.w * 0.022);
        const lw2 = Math.max(1, p2.w * 0.022);
        poly(ctx, p1.x + laneX * p1.w - lw1, p1.y, p1.x + laneX * p1.w + lw1, p1.y,
             p2.x + laneX * p2.w + lw2, p2.y, p2.x + laneX * p2.w - lw2, p2.y, LANE);
      }
    }
    // Start/finish checker across segment 0.
    if (seg.index === 0) {
      const cols = 10;
      for (let row = 0; row < 2; row++) {
        const t0 = row / 2;
        const t1 = (row + 1) / 2;
        const yA = lerp(p1.y, p2.y, t0);
        const yB = lerp(p1.y, p2.y, t1);
        const xA = lerp(p1.x, p2.x, t0);
        const xB = lerp(p1.x, p2.x, t1);
        const wA = lerp(p1.w, p2.w, t0);
        const wB = lerp(p1.w, p2.w, t1);
        for (let c = 0; c < cols; c++) {
          const f0 = -1 + (c / cols) * 2;
          const f1 = -1 + ((c + 1) / cols) * 2;
          poly(ctx, xA + f0 * wA, yA, xA + f1 * wA, yA, xB + f1 * wB, yB, xB + f0 * wB, yB,
            (c + row) % 2 === 0 ? '#14121f' : '#ffffff');
        }
      }
    }
    maxY = p1.y;
  }

  // Sprite pass (far to near): scenery, item boxes, hazards, rival karts.
  const fogAt = (n) => clamp(1 - Math.pow(n / DRAW_DIST, 2.2), 0, 1);
  for (let n = drawn.length - 1; n >= 0; n--) {
    const seg = drawn[n];
    const p1 = seg._p1;
    // Oil hazards on this segment.
    for (const hz of state.hazards) {
      const hzSeg = Math.floor((((hz.z % track.length) + track.length) % track.length) / SEG_LEN);
      if (hzSeg === seg.index) {
        const hx = p1.x + hz.x * p1.w;
        const hw = p1.w * 0.34;
        poly(ctx, hx - hw, p1.y, hx + hw, p1.y, hx + hw * 0.6, p1.y - p1.w * 0.05,
             hx - hw * 0.6, p1.y - p1.w * 0.05, '#23263a');
        poly(ctx, hx - hw * 0.5, p1.y - p1.w * 0.012, hx + hw * 0.1, p1.y - p1.w * 0.012,
             hx - hw * 0.1, p1.y - p1.w * 0.04, hx - hw * 0.55, p1.y - p1.w * 0.04, '#4c5aa8');
      }
    }
    for (const sprite of seg.sprites) {
      const sx = p1.x + sprite.offset * p1.w;
      drawSprite(ctx, sprite, sx, p1.y, p1.scale, W, state.tick, seg.index);
    }
    for (let i = 0; i < seg.items.length; i++) {
      const ix = p1.x + seg.items[i] * p1.w;
      drawItemBox(ctx, ix, p1.y, p1.scale, W, state.tick, seg.index * 0.7 + i * 2.1);
    }
    // Rival karts whose z falls in this segment.
    for (const kart of state.karts) {
      if (kart.isPlayer) continue;
      const kz = ((kart.z % track.length) + track.length) % track.length;
      if (Math.floor(kz / SEG_LEN) !== seg.index) continue;
      const pct = (kz % SEG_LEN) / SEG_LEN;
      const scale = lerp(seg._p1.scale, seg._p2.scale, pct);
      const kx = lerp(seg._p1.x, seg._p2.x, pct) + kart.x * lerp(seg._p1.w, seg._p2.w, pct);
      const ky = lerp(seg._p1.y, seg._p2.y, pct);
      const kw = scale * 760 * W / 2;
      drawKart(ctx, kart, kx, ky, kw, state.tick);
    }
    // Distance fog.
    const fog = 1 - fogAt(n);
    if (fog > 0.04) {
      ctx.globalAlpha = fog * 0.55;
      rect(ctx, 0, seg._p2.y, W, seg._p1.y - seg._p2.y + 1, '#b3d7f8');
      ctx.globalAlpha = 1;
    }
  }

  // Player kart, centred low with speed bounce.
  const bounce = state.mode === 'race' || state.mode === 'finish'
    ? Math.sin(state.tick * 22) * clamp(player.speed / MAX_SPEED, 0, 1) * 2.2 * (H / VIEW_H)
    : 0;
  const playerW = W * 0.215;
  drawKart(ctx, player, W / 2, H - H * 0.035 + bounce, playerW, state.tick, false);

  drawParticles(ctx, state);

  if (state.mode === 'menu') {
    drawMenu(ctx, W, H, state);
  } else {
    drawHud(ctx, W, H, state, player, place);
    if (state.mode === 'countdown') drawCountdown(ctx, W, H, state);
    if (state.mode === 'pause') {
      const u = W / VIEW_W;
      ctx.globalAlpha = 0.45;
      rect(ctx, 0, 0, W, H, '#0d1026');
      ctx.globalAlpha = 1;
      panel(ctx, W / 2 - 210 * u, H / 2 - 80 * u, 420 * u, 160 * u, 'rgba(13,16,38,0.92)');
      drawTextShadow(ctx, 'PAUSED', W / 2, H / 2 - 52 * u, Math.round(6 * u), '#ffd23e', 'center');
      drawText(ctx, 'P TO RESUME - ENTER TO RESTART', W / 2, H / 2 + 22 * u,
        Math.round(2.2 * u), '#ffffff', 'center');
    }
    if (state.mode === 'finish') drawFinish(ctx, W, H, state);
    if (state.message && state.mode === 'race') {
      const u = W / VIEW_W;
      const scale = Math.round(4.2 * u);
      const tw = textWidth(state.message, scale);
      panel(ctx, W / 2 - tw / 2 - 22 * u, 296 * u, tw + 44 * u, 52 * u, 'rgba(13,16,38,0.85)');
      drawTextShadow(ctx, state.message, W / 2, 308 * u, scale, '#ffd23e', 'center');
    }
  }
}
