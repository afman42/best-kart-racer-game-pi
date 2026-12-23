import { drawText, drawTextShadow, textWidth } from './font.mjs';
import { SEG_LEN, ROAD_W, RUMBLE, DRAW_DIST, CAM_HEIGHT, CAM_DEPTH, PLAYER_Z, TOTAL_LAPS, MAX_SPEED, clamp, lerp, segmentAt, formatTime, itemById } from './track.mjs';

export const VIEW_W = 1280;
export const VIEW_H = 480;
export const START_BTN = { x: 490, y: 356, w: 300, h: 56 };
/* Shared contract (world z wraps at track.length; lap on karts is zero based):
state = { mode: 'menu'|'countdown'|'race'|'pause'|'finish', track, karts,
 playerIndex, lap, position, timeMs, heldItem (item id or null), message,
 countdown (number or null), results (array or null), particles, camZ, tick }
kart = { name, color, dark, x (lateral, road half-width = 1), z (world),
 speed, isPlayer, boosting, drifting, finished, finishMs, lap, place }
Optional simulation fields live on karts; renderer never mutates state.
Only filled rectangles, polygons and circles: browser/software render parity.
*/
const rect = (c, x, y, w, h, color) => { c.fillStyle = color; c.fillRect(x, y, w, h); };
function poly(c, color, points) {
  c.fillStyle = color; c.beginPath();
  points.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y));
  c.closePath(); c.fill();
}
function disc(c, x, y, r, color) {
  if (r <= 0) return;
  c.fillStyle = color; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
}
function panel(c, x, y, w, h, accent = '#ffd568') {
  rect(c, x + 4, y + 5, w, h, 'rgba(9,18,37,0.35)');
  rect(c, x, y, w, h, 'rgba(13,25,48,0.94)');
  rect(c, x, y, 4, h, accent);
  rect(c, x + 4, y, w - 4, 2, '#405573');
}
function checker(c, x, y, w, h, cell = 10) {
  for (let j = 0; j < Math.ceil(h / cell); j++) for (let i = 0; i < Math.ceil(w / cell); i++) {
    rect(c, x + i * cell, y + j * cell, Math.min(cell, w - i * cell), Math.min(cell, h - j * cell), (i + j) % 2 ? '#17243a' : '#fff5d9');
  }
}
function star(c, x, y, r, color) {
  poly(c, color, Array.from({ length: 10 }, (_, i) => {
    const a = i * Math.PI / 5 - Math.PI / 2;
    return [x + Math.cos(a) * r * (i % 2 ? 0.45 : 1), y + Math.sin(a) * r * (i % 2 ? 0.45 : 1)];
  }));
}
export function drawKart(c, k, cx, baseY, w, tick, showName = true) {
  w = Math.max(5, w);
  const x = cx - w / 2, y = baseY - w * 0.79;
  const bob = k.speed > 10 ? Math.sin(tick * 0.22 + k.z) * w * 0.012 : 0;
  baseY += bob;
  // Flattened ellipse shadow via polygon, no transforms or strokes.
  poly(c, 'rgba(9,17,35,0.34)', [[x - w * 0.13, baseY - w * 0.03], [cx, baseY - w * 0.13], [x + w * 1.14, baseY - w * 0.03], [cx + w * 0.38, baseY + w * 0.065], [cx - w * 0.38, baseY + w * 0.065]]);
  if (k.shieldMs > 0) {
    disc(c, cx, baseY - w * 0.39, w * 0.68, 'rgba(91,234,255,0.18)');
    disc(c, cx - w * 0.44, baseY - w * 0.62, w * 0.06, '#c7ffff');
  }
  if (k.boosting) {
    for (const side of [-1, 1]) {
      const ex = cx + side * w * 0.24;
      const length = w * (0.46 + 0.12 * Math.sin(tick * 0.9 + side));
      poly(c, '#ff6444', [[ex - w * 0.12, baseY - w * 0.08], [ex, baseY + length], [ex + w * 0.12, baseY - w * 0.08]]);
      poly(c, '#ffe66f', [[ex - w * 0.065, baseY - w * 0.1], [ex, baseY + length * 0.66], [ex + w * 0.065, baseY - w * 0.1]]);
      rect(c, ex - w * 0.025, baseY - w * 0.05, w * 0.05, length * 0.35, '#edffff');
    }
  }
  // Four chunky tires, sidewalls and tread stripes.
  for (const side of [0, 0.79]) {
    rect(c, x + side * w, y + w * 0.32, w * 0.21, w * 0.46, '#111b2b');
    rect(c, x + (side + 0.035) * w, y + w * 0.34, w * 0.14, w * 0.37, '#2f3e50');
    for (let j = 0; j < 4; j++) rect(c, x + (side + 0.02) * w, y + (0.37 + j * 0.09) * w, w * 0.17, w * 0.025, '#0c1424');
    rect(c, x + (side + 0.07) * w, y + w * 0.49, w * 0.07, w * 0.1, '#a9b9ca');
  }
  poly(c, k.dark, [[x + w * 0.13, baseY - w * 0.43], [cx, baseY - w * 0.57], [x + w * 0.87, baseY - w * 0.43], [x + w * 0.84, baseY - w * 0.05], [x + w * 0.16, baseY - w * 0.05]]);
  poly(c, k.color, [[x + w * 0.17, baseY - w * 0.43], [cx, baseY - w * 0.54], [x + w * 0.83, baseY - w * 0.43], [x + w * 0.76, baseY - w * 0.14], [x + w * 0.24, baseY - w * 0.14]]);
  rect(c, cx - w * 0.04, baseY - w * 0.48, w * 0.08, w * 0.32, '#fff0c2');
  // Suit shoulders, helmet rim, shell, highlight and rear vent.
  disc(c, cx, baseY - w * 0.43, w * 0.2, k.dark);
  rect(c, cx - w * 0.18, baseY - w * 0.46, w * 0.36, w * 0.15, k.color);
  disc(c, cx, baseY - w * 0.65, w * 0.2, '#17283c');
  disc(c, cx, baseY - w * 0.675, w * 0.181, k.color);
  poly(c, '#fff2d9', [[cx - w * 0.05, baseY - w * 0.84], [cx + w * 0.04, baseY - w * 0.84], [cx + w * 0.08, baseY - w * 0.58], [cx - w * 0.035, baseY - w * 0.58]]);
  rect(c, cx - w * 0.14, baseY - w * 0.65, w * 0.28, w * 0.065, '#24354c');
  rect(c, cx - w * 0.12, baseY - w * 0.65, w * 0.1, w * 0.02, '#8fa9bf');
  // Spoiler struts and broad rear wing.
  rect(c, x + w * 0.23, baseY - w * 0.3, w * 0.06, w * 0.2, '#192739');
  rect(c, x + w * 0.71, baseY - w * 0.3, w * 0.06, w * 0.2, '#192739');
  rect(c, x + w * 0.08, baseY - w * 0.29, w * 0.84, w * 0.12, k.dark);
  rect(c, x + w * 0.08, baseY - w * 0.32, w * 0.84, w * 0.055, k.color);
  rect(c, x + w * 0.1, baseY - w * 0.32, w * 0.8, w * 0.016, '#fff2d0');
  rect(c, x + w * 0.2, baseY - w * 0.1, w * 0.6, w * 0.06, '#172638');
  for (const side of [-1, 1]) {
    rect(c, cx + side * w * 0.25 - w * 0.04, baseY - w * 0.11, w * 0.08, w * 0.055, '#b7c8d5');
    rect(c, cx + side * w * 0.35 - w * 0.03, baseY - w * 0.2, w * 0.06, w * 0.035, '#ff5d63');
  }
  if (k.drifting) for (let i = 0; i < 6; i++) {
    const side = i % 2 ? 1 : -1;
    rect(c, cx + side * w * (0.42 + (i % 3) * 0.08), baseY + (i % 3) * 4, Math.max(2, w * 0.025), Math.max(3, w * 0.04), i % 2 ? '#9af7ff' : '#ffe06c');
  }
  if (showName && w > 16) {
    const scale = w > 82 ? 2 : 1;
    const label = k.isPlayer ? 'YOU' : k.name;
    const tw = textWidth(label, scale);
    const ly = baseY - w * 0.94 - 14;
    rect(c, cx - tw / 2 - 7, ly - 4, tw + 14, 7 * scale + 8, '#15243b');
    rect(c, cx - tw / 2 - 7, ly - 4, 3, 7 * scale + 8, k.color);
    drawText(c, label, cx, ly, scale, k.isPlayer ? '#ffe071' : '#ffffff', 'center');
  }
}
function backdrop(c, W, H, state) {
  const bands = ['#4086b1', '#559ec0', '#70b8ce', '#94d0db', '#bce7df'];
  bands.forEach((color, i) => rect(c, 0, i * 49, W, 50, color));
  disc(c, W * 0.76, 91, 48, '#f6ddb1');
  disc(c, W * 0.76, 91, 36, '#fff0c0');
  for (let i = 0; i < 7; i++) {
    const x = ((i * 223 + 70 - state.camZ * 0.003) % (W + 180) + W + 180) % (W + 180) - 90;
    const y = 51 + (i % 3) * 31;
    disc(c, x, y, 17, '#c6e6e5'); disc(c, x + 23, y - 9, 24, '#e8f4eb'); disc(c, x + 48, y, 17, '#e8f4eb');
    rect(c, x, y, 53, 12, '#e8f4eb');
  }
  const shift = segmentAt(state.track, state.camZ).curve * 15;
  for (let i = -1; i < 9; i++) {
    const x = i * 190 - shift;
    const peak = 112 + ((i + 10) % 3) * 18;
    poly(c, '#6291a2', [[x - 90, 253], [x + 90, peak], [x + 220, 253]]);
    poly(c, '#8eb9bf', [[x + 90, peak], [x + 56, peak + 43], [x + 91, peak + 31], [x + 115, peak + 43]]);
    poly(c, '#477d8e', [[x + 90, peak], [x + 220, 253], [x + 129, 253]]);
  }
  for (let i = -1; i < 8; i++) {
    const x = i * 220 + shift * 0.5;
    poly(c, '#438d80', [[x - 80, 271], [x + 30, 197 + (i % 2) * 16], [x + 138, 215], [x + 250, 271]]);
    poly(c, '#5fa880', [[x - 80, 271], [x + 30, 206 + (i % 2) * 16], [x + 93, 236], [x + 130, 271]]);
  }
  rect(c, 0, 251, W, H - 251, '#76b95c');
  // Permanent festival grandstands preserve horizon detail even on empty straights.
  for (const x of [18, W - 260]) {
    poly(c, '#526473', [[x, 221], [x + 230, 221], [x + 250, 268], [x - 14, 268]]);
    rect(c, x - 12, 214, 255, 9, '#f9cd76');
    for (let row = 0; row < 4; row++) {
      rect(c, x - row * 3, 228 + row * 10, 240 + row * 6, 3, '#31475a');
      for (let j = 0; j < 33; j++) rect(c, x + j * 7, 224 + row * 10, 3, 5, ['#ffd777', '#f7e8d5', '#ff8e88', '#8ce6db', '#afc1ff'][(j * 7 + row * 3) % 5]);
    }
    for (let j = 0; j < 5; j++) {
      rect(c, x + j * 51, 191, 2, 24, '#345367');
      poly(c, j % 2 ? '#ff8b88' : '#ffd777', [[x + j * 51 + 2, 191], [x + j * 51 + 27, 197], [x + j * 51 + 2, 204]]);
    }
  }
}
function scenery(c, kind, x, y, unit, tick, index) {
  const h = clamp(unit, 2, 480);
  if (kind === 'tree') {
    rect(c, x - h * 0.055, y - h * 0.65, h * 0.11, h * 0.65, '#765b43');
    for (let i = 0; i < 3; i++) poly(c, ['#246950', '#2d8058', '#479764'][i], [[x - h * (0.4 - i * 0.06), y - h * (0.23 + i * 0.23)], [x, y - h * (0.87 + i * 0.2)], [x + h * (0.4 - i * 0.06), y - h * (0.23 + i * 0.23)]]);
    rect(c, x + h * 0.04, y - h * 0.24, h * 0.03, h * 0.24, '#ad8b60');
  } else if (kind === 'stand') {
    poly(c, '#263d54', [[x - h * 0.8, y], [x - h * 0.65, y - h * 0.6], [x + h * 0.65, y - h * 0.6], [x + h * 0.8, y]]);
    for (let r = 0; r < 4; r++) {
      rect(c, x - h * 0.65, y - h * (0.51 - r * 0.12), h * 1.3, h * 0.04, '#657a83');
      for (let j = 0; j < 13; j++) rect(c, x - h * 0.6 + j * h * 0.1, y - h * (0.57 - r * 0.12), h * 0.034, h * 0.055, ['#ffcf79', '#ffa6a0', '#acede7', '#e6e7ff'][(j + r + index) % 4]);
    }
    rect(c, x - h * 0.78, y - h * 0.73, h * 1.56, h * 0.11, '#e56668');
    rect(c, x - h * 0.78, y - h * 0.75, h * 1.56, h * 0.025, '#ffe0a0');
  } else if (kind === 'cone') {
    rect(c, x - h * 0.19, y - 3, h * 0.38, h * 0.06, '#303f4b');
    poly(c, '#ff8a42', [[x - h * 0.15, y], [x, y - h * 0.48], [x + h * 0.15, y]]);
    poly(c, '#fff2d9', [[x - h * 0.10, y - h * 0.15], [x - h * 0.07, y - h * 0.25], [x + h * 0.07, y - h * 0.25], [x + h * 0.10, y - h * 0.15]]);
  } else {
    rect(c, x - h * 0.025, y - h, h * 0.05, h, '#ebdcbb');
    if (kind === 'flag') {
      poly(c, index % 2 ? '#ff7f82' : '#ffda73', [[x, y - h], [x + h * 0.63, y - h * 0.89], [x + h * 0.47, y - h * 0.59], [x, y - h * 0.69]]);
    } else {
      const color = kind === 'banner' ? '#255c79' : '#ffdb7a';
      rect(c, x - h * 0.48, y - h * 0.94, h * 0.96, h * 0.44, '#26364c');
      rect(c, x - h * 0.44, y - h * 0.90, h * 0.88, h * 0.36, color);
      if (h > 45) drawText(c, kind === 'banner' ? 'TURBO' : '>>>', x, y - h * 0.81, Math.max(1, Math.floor(h / 70)), kind === 'banner' ? '#fff5d4' : '#293c54', 'center');
    }
  }
}
function itemBox(c, x, y, size, tick) {
  const bob = Math.sin(tick * 0.065) * size * 0.1;
  y -= bob;
  disc(c, x, y - size * 0.45, size * 1.12, 'rgba(255,220,109,0.10)');
  disc(c, x, y - size * 0.45, size * 0.83, 'rgba(255,231,145,0.22)');
  poly(c, '#aa632e', [[x - size / 2, y - size], [x + size / 2, y - size], [x + size * 0.64, y - size * 0.12], [x - size * 0.38, y]]);
  rect(c, x - size / 2, y - size, size, size * 0.89, '#ffc956');
  rect(c, x - size * 0.42, y - size * 0.92, size * 0.84, size * 0.72, '#fff0a0');
  rect(c, x - size * 0.35, y - size * 0.84, size * 0.7, size * 0.59, '#f9b849');
  if (size > 8) drawTextShadow(c, '?', x, y - size * 0.80, Math.max(1, Math.floor(size / 11)), '#fffbe9', 'center', '#b57032');
  star(c, x + size * 0.7, y - size * 1.1, size * 0.17, '#fff2a8');
}
function hud(c, W, H, s, player) {
  panel(c, 20, 18, 184, 68);
  drawText(c, 'LAP', 36, 31, 2, '#97b1c4');
  drawText(c, `${clamp(s.lap, 1, 3)}/${TOTAL_LAPS}`, 112, 29, 4, '#fff1cc');
  drawText(c, 'CLOVER COAST', 36, 66, 1, '#8edbc8');
  panel(c, 218, 18, 168, 68, '#8fefe2');
  drawText(c, 'POS', 234, 31, 2, '#97b1c4');
  drawText(c, `${s.position}/8`, 300, 29, 4, '#fff1cc');
  drawText(c, 'TURBO CUP / 150CC', 234, 66, 1, '#a9b5cc');
  panel(c, W - 239, 18, 219, 68, '#f4a6bc');
  drawText(c, 'RACE TIME', W - 222, 31, 1, '#a9bed0');
  drawText(c, formatTime(s.timeMs), W - 222, 49, 3, '#fff1cc');
  panel(c, 20, H - 105, 241, 72, itemById(s.heldItem)?.color ?? '#8cabc0');
  rect(c, 32, H - 94, 50, 50, '#31465f');
  const item = itemById(s.heldItem);
  if (item?.id === 'turbo') star(c, 57, H - 69, 21, item.color);
  else if (item?.id === 'shield') { disc(c, 57, H - 69, 19, '#56b6d4'); disc(c, 51, H - 77, 6, '#a5f7ff'); }
  else if (item?.id === 'oil') { disc(c, 57, H - 66, 15, '#c292e4'); rect(c, 48, H - 89, 18, 20, '#c292e4'); }
  else if (item) { drawText(c, 'M', 57, H - 84, 4, item.color, 'center'); }
  else drawText(c, '?', 57, H - 83, 4, '#91aabc', 'center');
  drawText(c, item ? item.name : 'NO ITEM', 96, H - 90, 2, item ? item.color : '#c8d6df');
  drawText(c, item ? 'SPACE / CLICK TO USE' : 'GRAB A GOLDEN BOX', 96, H - 61, 1, '#a4b9cc');
  panel(c, W - 215, H - 115, 195, 82, '#ffb968');
  const kmh = Math.round(player.speed / MAX_SPEED * 210);
  drawText(c, String(kmh).padStart(3, '0'), W - 198, H - 103, 5, player.boosting ? '#ffe071' : '#ffffff');
  drawText(c, 'KM/H', W - 94, H - 81, 2, '#9fb8cb');
  for (let i = 0; i < 21; i++) rect(c, W - 198 + i * 8, H - 54, 5, 9, i < kmh / 10 ? (i > 16 ? '#ff927b' : '#83e4d4') : '#314358');
  rect(c, 284, H - 24, W - 568, 8, '#182e44');
  rect(c, 284, H - 24, (W - 568) * clamp(((s.lap - 1) + player.z / s.track.length) / TOTAL_LAPS, 0, 1), 8, '#f8cf76');
  for (const k of s.karts) disc(c, 284 + (W - 568) * clamp((k.lap + k.z / s.track.length) / TOTAL_LAPS, 0, 1), H - 20, k.isPlayer ? 6 : 3, k.color);
  drawText(c, 'START', 280, H - 38, 1, '#fff1d4');
  drawText(c, 'FINISH', W - 280, H - 38, 1, '#fff1d4', 'right');
  if (s.message) {
    const text = String(s.message).toUpperCase();
    const width = Math.min(W - 460, textWidth(text, 2) + 36);
    panel(c, (W - width) / 2, 101, width, 34, '#ffd36f');
    drawTextShadow(c, text, W / 2, 112, 2, '#ffdf8c', 'center');
  }
}
function overlays(c, W, H, s) {
  if (s.mode === 'menu') {
    rect(c, 0, 0, W, H, 'rgba(7,21,42,0.40)');
    panel(c, 368, 117, 544, 208, '#ffd36f');
    drawTextShadow(c, 'TURBO TUMBLE', W / 2, 140, 6, '#ffda77', 'center');
    drawTextShadow(c, 'KART CLASH', W / 2, 195, 7, '#fff3d5', 'center');
    checker(c, 422, 262, 436, 10, 10);
    drawText(c, '8 RACERS. 3 LAPS. ONE WILD COAST.', W / 2, 289, 2, '#9be7da', 'center');
    rect(c, START_BTN.x + 4, START_BTN.y + 5, START_BTN.w, START_BTN.h, '#704d36');
    rect(c, START_BTN.x, START_BTN.y, START_BTN.w, START_BTN.h, '#ffcf69');
    rect(c, START_BTN.x, START_BTN.y, START_BTN.w, 4, '#fff0b1');
    drawText(c, 'START YOUR ENGINE', W / 2, START_BTN.y + 19, 2, '#233b50', 'center');
    drawTextShadow(c, 'WASD / ARROWS DRIVE   SHIFT DRIFT   SPACE ITEM   P PAUSE   M MUTE', W / 2, 432, 2, '#fff3d4', 'center');
    drawTextShadow(c, 'ENTER TO START / HOLD LEFT OR RIGHT SIDE TO STEER', W / 2, 456, 1, '#d2eee3', 'center');
  } else if (s.mode === 'countdown') {
    const word = s.countdown > 0 ? String(Math.ceil(s.countdown)) : 'GO!';
    disc(c, W / 2, 193, 57, 'rgba(15,35,57,0.76)');
    disc(c, W / 2, 193, 49, '#284961');
    drawTextShadow(c, word, W / 2, 165, 8, '#ffe395', 'center');
    drawTextShadow(c, 'READY FOR THE COAST?', W / 2, 265, 2, '#fff5d7', 'center');
  } else if (s.mode === 'pause') {
    rect(c, 0, 0, W, H, 'rgba(7,20,40,0.58)');
    panel(c, 400, 175, 480, 132, '#9de9da');
    drawTextShadow(c, 'PIT STOP', W / 2, 196, 6, '#ffdf8a', 'center');
    drawText(c, 'PRESS P TO RESUME', W / 2, 267, 2, '#e1f5ee', 'center');
  } else if (s.mode === 'finish') {
    panel(c, W - 470, 100, 446, 337, '#ffcf6c');
    checker(c, W - 470, 100, 446, 12, 12);
    drawTextShadow(c, s.position === 1 ? 'COAST CHAMPION!' : 'RACE COMPLETE!', W - 247, 126, 3, '#ffdb7d', 'center');
    drawText(c, 'FINAL CLASSIFICATION', W - 247, 161, 1, '#9ab7ca', 'center');
    const results = s.results ?? [];
    results.slice(0, 8).forEach((r, i) => {
      const y = 184 + i * 25;
      if (r.isPlayer) rect(c, W - 452, y - 5, 410, 24, '#36576a');
      drawText(c, String(i + 1).padStart(2, '0'), W - 440, y, 2, i === 0 ? '#ffe293' : '#9db5c7');
      rect(c, W - 400, y, 7, 14, r.color);
      drawText(c, r.name, W - 381, y, 2, r.isPlayer ? '#ffdf82' : '#e9efeb');
      drawText(c, formatTime(r.timeMs), W - 53, y + 3, 1, '#e0e6e3', 'right');
    });
    rect(c, W - 452, 393, 410, 29, '#ffcf6c');
    drawText(c, 'ENTER / CLICK TO RACE AGAIN', W - 247, 402, 2, '#24394d', 'center');
    star(c, 239, 192, 66, '#ffe395');
    star(c, 239, 192, 43, '#f4b94e');
    drawTextShadow(c, `${s.position}${s.position === 1 ? 'ST' : s.position === 2 ? 'ND' : s.position === 3 ? 'RD' : 'TH'}`, 239, 178, 4, '#fff6da', 'center');
    drawTextShadow(c, s.position === 1 ? 'FINISH CROSSED FIRST' : 'ANOTHER LAP OF GLORY?', 246, 281, 2, '#fff3cf', 'center');
  }
}
export function drawScene(c, W, H, s) {
  const track = s.track;
  const player = s.karts[s.playerIndex] ?? s.karts[0];
  c.globalAlpha = 1;
  backdrop(c, W, H, s);
  const camZ = s.camZ;
  const baseIndex = Math.floor(camZ / SEG_LEN);
  const fraction = ((camZ % SEG_LEN) + SEG_LEN) % SEG_LEN / SEG_LEN;
  const camY = lerp(segmentAt(track, camZ).y, segmentAt(track, camZ + SEG_LEN).y, fraction) + CAM_HEIGHT;
  let curveX = 0, dx = -segmentAt(track, camZ).curve * fraction;
  const project = (worldX, worldY, depth) => {
    const scale = CAM_DEPTH / Math.max(1, depth);
    return { x: W / 2 + scale * (worldX - player.x * 160) * W / 2, y: H / 2 - scale * (worldY - camY) * H / 2, w: scale * ROAD_W * W / 4, scale };
  };
  const projected = [];
  let clipY = H;
  for (let n = 1; n <= DRAW_DIST; n++) {
    const absolute = baseIndex + n;
    const index = ((absolute % track.segCount) + track.segCount) % track.segCount;
    const seg = track.segments[index];
    const prev = track.segments[(index + track.segCount - 1) % track.segCount];
    const depth = absolute * SEG_LEN - camZ;
    const p1 = project(curveX, prev.y, depth);
    curveX += dx;
    dx += seg.curve;
    const p2 = project(curveX, seg.y, depth + SEG_LEN);
    const visible = p2.y < p1.y && p2.y < clipY;
    projected.push({ seg, p1, p2, depth, worldX: curveX, clipY, visible });
    if (visible) clipY = Math.min(clipY, p2.y);
  }
  for (let j = projected.length - 1; j >= 0; j--) {
    const p = projected[j];
    if (!p.visible) continue;
    const { p1: a, p2: b, seg } = p;
    const nearY = Math.min(H, a.y, p.clipY);
    if (nearY <= b.y) continue;
    const alt = Math.floor(seg.index / RUMBLE) % 2;
    rect(c, 0, b.y, W, nearY - b.y + 1, alt ? '#73b65c' : '#7dbf64');
    const trapezoid = (factor, color) => poly(c, color, [[a.x - a.w * factor, a.y], [b.x - b.w * factor, b.y], [b.x + b.w * factor, b.y], [a.x + a.w * factor, a.y]]);
    trapezoid(1.18, alt ? '#c1c98c' : '#b4bd81');
    trapezoid(1.10, alt ? '#fff0d4' : '#e56861');
    trapezoid(1, alt ? '#586577' : '#536172');
    for (const side of [-1, 1]) poly(c, '#d9dfd8', [[a.x + side * a.w * 0.97, a.y], [b.x + side * b.w * 0.97, b.y], [b.x + side * b.w * 0.985, b.y], [a.x + side * a.w * 0.985, a.y]]);
    if (alt) for (const lane of [-1 / 3, 1 / 3]) poly(c, '#d2d9d4', [[a.x + a.w * (lane - 0.012), a.y], [b.x + b.w * (lane - 0.012), b.y], [b.x + b.w * (lane + 0.012), b.y], [a.x + a.w * (lane + 0.012), a.y]]);
    if (seg.index < 2) {
      for (let i = 0; i < 16; i++) poly(c, (i + seg.index) % 2 ? '#1c2b40' : '#fff3d9', [[a.x + a.w * (-1 + i / 8), a.y], [b.x + b.w * (-1 + i / 8), b.y], [b.x + b.w * (-1 + (i + 1) / 8), b.y], [a.x + a.w * (-1 + (i + 1) / 8), a.y]]);
    }
  }
  // Sprite buckets rendered far-to-near together with karts, not as separate layers.
  const objects = [];
  for (const p of projected) {
    if (!p.visible || p.p2.y > H + 100) continue;
    for (const sprite of p.seg.sprites) objects.push({ depth: p.depth + SEG_LEN, type: sprite.kind, x: p.p2.x + p.p2.w * sprite.offset, y: p.p2.y, unit: p.p2.scale * W * 320, index: p.seg.index, clip: p.clipY });
    if (p.seg.itemBox) objects.push({ depth: p.depth + SEG_LEN, type: 'item', x: p.p2.x + p.p2.w * p.seg.itemOffset, y: p.p2.y - p.p2.w * 0.06, unit: p.p2.w * 0.16, clip: p.clipY });
  }
  for (const k of s.karts) {
    const depth = ((k.z - camZ) % track.length + track.length) % track.length;
    if (depth < 80 || depth > DRAW_DIST * SEG_LEN) continue;
    const p = projected.find(v => depth >= v.depth && depth < v.depth + SEG_LEN);
    if (!p || !p.visible) continue;
    const t = clamp((depth - p.depth) / SEG_LEN, 0, 1);
    const halfW = lerp(p.p1.w, p.p2.w, t);
    const y = lerp(p.p1.y, p.p2.y, t);
    // Player sits just above bottom edge; opponents retain exact road depth.
    objects.push({ depth, type: 'kart', kart: k, x: lerp(p.p1.x, p.p2.x, t) + k.x * halfW, y: k.isPlayer ? Math.min(H - 39, y) : y, unit: halfW * 0.22, clip: p.clipY });
  }
  objects.sort((a, b) => b.depth - a.depth);
  for (const o of objects) {
    if (o.type === 'kart') {
      if (o.y > o.clip + 5 && !o.kart.isPlayer) continue;
      drawKart(c, o.kart, o.x, o.y, o.unit, s.tick);
    } else if (o.type === 'item') itemBox(c, o.x, o.y, o.unit, s.tick);
    else scenery(c, o.type, o.x, o.y, o.unit, s.tick, o.index);
  }
  for (const p of s.particles ?? []) {
    if (p.kind === 'confetti') poly(c, p.color, [[p.x, p.y], [p.x + p.size, p.y + 2], [p.x + p.size - 2, p.y + p.size], [p.x - 2, p.y + p.size - 2]]);
    else rect(c, p.x, p.y, p.size ?? 3, (p.size ?? 3) * 2, p.color ?? '#ffdc78');
  }
  hud(c, W, H, s, player);
  overlays(c, W, H, s);
}
