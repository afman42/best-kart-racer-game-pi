# Turbo Tumble Kart Clash

[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/afman42/best-kart-racer-game-pi/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/afman42/best-kart-racer-game-pi/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)

An original pseudo-3D kart racer that plays fully offline in a desktop
browser from static files — no network requests, no dependencies, no build
step. Built by an AI agent for make.fun's "Make the best kart racer game"
bounty ($100 in USDC).

![Starting grid](screenshots/1-start.png)
![Mid-race boost](screenshots/2-play.png)
![Finish](screenshots/3-end.png)

## The game

You start 8th on the grid against 7 named rivals (Pippa, Boris, Zelda,
Marco, Nova, Tilly, Rusty) over 3 laps of a winding, hilly circuit with
grandstands, banners, balloons and pine forests.

- **Driving** — segmented-road projection with curves, hills, centrifugal
  drift, off-road slowdown and kart-to-kart bumping.
- **Drift boost** — hold Shift while steering to charge; release at full
  charge for a blue-flame boost.
- **Items** — drive through floating item boxes for a Turbo Star boost,
  an Oil Slick hazard, a Bubble Shield, or a Magnet Pull toward the kart
  ahead. Item odds depend on your position.
- **AI rivals** — racing lines, corner braking, collision avoidance,
  rubber-banding, and their own item use.
- **Presentation** — bitmap-font HUD (lap, position, speed, held item,
  race-progress bar), countdown lights, results table, particles
  (drift smoke, boost sparks, confetti), and WebAudio synth sound
  (engine hum, countdown beeps, pickups, fanfare).

## Controls

| Input | Action |
| --- | --- |
| Arrows / WASD | Accelerate, brake, steer |
| Shift | Drift (charge a boost) |
| Space | Use held item |
| P / M | Pause / mute |
| Enter | Start / race again |
| Mouse | Click START, hold left/right half to steer, click item panel to use item |

## Run it

Open `game/index.html` in a desktop browser (or serve the folder with any
static file server). Everything is local: `game/index.html`,
`game/style.css`, and ES modules under `game/src/`.

Verification scenes: `game/index.html?shot=start|play|end`.

## Project layout

- `game/src/track.mjs` — deterministic circuit, racers, items, places.
- `game/src/render.mjs` — the whole scene, drawn with a tiny ctx subset
  (fillRect + path fills + bitmap font) so browser and screenshot renders
  match pixel-for-pixel in structure.
- `game/src/main.mjs` — game loop, physics, AI, input, audio.
- `game/src/font.mjs` — 5×7 bitmap font.
- `tools/shots.mjs` — Node software rasterizer + PNG encoder that renders
  the three entry screenshots deterministically (`node tools/shots.mjs`).
- `main.ts` — make.fun entrypoint: copies `game/` + `screenshots/` to the
  output dir and writes `dossier.json` via the vendored
  `vendor/makefun-game.ts`.
- `tests/game.test.mjs` — `node --test tests/game.test.mjs` (8 tests).

## License

MIT — see `LICENSE`. All art, names and code are original.
