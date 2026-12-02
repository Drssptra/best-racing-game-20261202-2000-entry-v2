// Boot and the one loop: input is read every frame, the race advances in
// fixed 1/60 s steps, the renderer paints what is there. The game moves
// between four screens: title, countdown, race, paused and finish.
//
// ?seed=N fixes the decoration seed. ?shot=action|start|finish|drift (with
// &seed=N) stages that scene instead of running the loop, paints it twice and
// sets window.__shotReady for a screenshot.
import { BEST_LAP_KEY, STEP } from './config.js';
import { createRandom } from './random.js';
import { createRace, startRace, stepRace } from './race.js';
import { ACTION_CONFIRM, ACTION_MUTE, ACTION_PAUSE, ACTION_RESTART, createInput } from './input.js';
import { createSounds } from './audio.js';
import { SCREEN_COUNTDOWN, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE, createRenderer } from './render.js';
import { createHud } from './hud.js';
import { stageShot } from './shots.js';

const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const random = createRandom(seed);
const renderer = createRenderer(canvas, random);
const hud = createHud(renderer);
const sounds = createSounds();
const input = createInput(canvas);
const race = createRace(random);
const world = { skids: [], particles: [] };

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_LAP_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function announce(message) {
  status.textContent = message;
}

function inside(click, button) {
  return button && click && click.x >= button.x && click.x <= button.x + button.w && click.y >= button.y && click.y <= button.y + button.h;
}

function runShot(name) {
  const scene = stageShot(name, race, world);
  let painted = 0;
  function paint() {
    renderer.drawWorld({ race, skids: world.skids, particles: world.particles }, performance.now() / 1000);
    hud.draw(race, scene.screen, sounds.muted);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  let screen = SCREEN_TITLE;
  let accumulator = 0;
  let last = performance.now();
  let prevWallHit = 0;
  let confettiSpawned = false;

  function restart() {
    const fresh = createRace(createRandom(Math.floor(Math.random() * 4294967296)));
    race.cars = fresh.cars;
    race.player = fresh.player;
    race.phase = fresh.phase;
    race.countdown = fresh.countdown;
    race.time = 0;
    race.order = fresh.order;
    race.position = 6;
    race.lastPosition = 6;
    race.feed = [];
    race.lapFlash = 0;
    race.finishFlash = 0;
    race.sectorFlash = 0;
    race.newBestLap = false;
    race.newBestRace = false;
    race.bestLapMs = readBest();
    race.bestRaceMs = fresh.bestRaceMs;
    world.skids.length = 0;
    world.particles.length = 0;
    confettiSpawned = false;
    screen = SCREEN_TITLE;
    announce('Ember Circuit. Press Space or click Start Race.');
  }

  function handleActions() {
    const actions = input.takeActions();
    const click = input.takeClick();
    if (actions & ACTION_MUTE) {
      const muted = sounds.toggleMute();
      announce(muted ? 'Sound off.' : 'Sound on.');
    }
    if (click && screen === SCREEN_TITLE && inside(click, hud.buttons.start)) {
      sounds.unlock();
      startRace(race);
      screen = SCREEN_COUNTDOWN;
      announce('Lights out in 3, 2, 1.');
      return;
    }
    if (click && screen === SCREEN_OVER && inside(click, hud.buttons.again)) {
      restart();
      return;
    }
    if (actions & ACTION_CONFIRM) {
      sounds.unlock();
      if (screen === SCREEN_TITLE) {
        startRace(race);
        screen = SCREEN_COUNTDOWN;
        announce('Lights out in 3, 2, 1.');
      } else if (screen === SCREEN_OVER) {
        restart();
      } else if (screen === SCREEN_PAUSED) {
        screen = SCREEN_PLAY;
        announce('Racing.');
      }
    } else if (actions & ACTION_PAUSE) {
      if (screen === SCREEN_PLAY) {
        screen = SCREEN_PAUSED;
        announce('Paused.');
      } else if (screen === SCREEN_PAUSED) {
        screen = SCREEN_PLAY;
        announce('Racing.');
      }
    }
    if (actions & ACTION_RESTART && screen !== SCREEN_TITLE) restart();
  }

  function updateEffects(dt) {
    const player = race.player;
    // Drift smoke and tyre marks.
    if (screen === SCREEN_PLAY && player.drifting) {
      world.skids.push({ x: player.x, y: player.y, heading: player.heading, alpha: 1 });
      if (world.skids.length > 500) world.skids.splice(0, world.skids.length - 500);
      world.particles.push({
        x: player.x - Math.cos(player.heading) * 16 + (Math.random() - 0.5) * 20,
        y: player.y - Math.sin(player.heading) * 16 + (Math.random() - 0.5) * 20,
        vx: (Math.random() - 0.5) * 30,
        vy: (Math.random() - 0.5) * 30,
        size: 5 + Math.random() * 5,
        color: 'rgba(210,210,210,0.5)',
        life: 0.9,
        maxLife: 0.9,
      });
    }
    // Wall scrape: sparks and a thud, once per hit.
    if (player.wallHit > 0.9 && prevWallHit <= 0.9) {
      sounds.scrape();
      for (let i = 0; i < 10; i += 1) {
        world.particles.push({
          x: player.x + (Math.random() - 0.5) * 24,
          y: player.y + (Math.random() - 0.5) * 24,
          vx: (Math.random() - 0.5) * 180,
          vy: (Math.random() - 0.5) * 180,
          size: 2 + Math.random() * 2,
          color: '#ffb020',
          life: 0.4,
          maxLife: 0.4,
        });
      }
    }
    prevWallHit = player.wallHit;
    // Confetti when the player finishes.
    if (screen === SCREEN_OVER && race.player.finished && !confettiSpawned) {
      confettiSpawned = true;
      const colors = ['#ff5a1f', '#22d3ee', '#fbbf24', '#a3e635', '#f472b6'];
      for (let i = 0; i < 120; i += 1) {
        world.particles.push({
          x: race.player.x + (Math.random() - 0.5) * 300,
          y: race.player.y + (Math.random() - 0.5) * 300,
          vx: (Math.random() - 0.5) * 120,
          vy: 40 + Math.random() * 80,
          size: 3 + Math.random() * 4,
          color: colors[i % colors.length],
          life: 2.5,
          maxLife: 2.5,
        });
      }
    }
    for (const p of world.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
    }
    world.particles = world.particles.filter((p) => p.life > 0);
    for (const mark of world.skids) mark.alpha = Math.max(0, mark.alpha - dt * 0.12);
    world.skids = world.skids.filter((m) => m.alpha > 0.05);
  }

  function step() {
    if (screen === SCREEN_COUNTDOWN) {
      stepRace(race, input.drive(), STEP, sounds);
      if (race.phase === 'race') screen = SCREEN_PLAY;
      return;
    }
    if (screen !== SCREEN_PLAY) return;
    stepRace(race, input.drive(), STEP, sounds);
    if (race.phase === 'finished') screen = SCREEN_OVER;
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    if (screen === SCREEN_TITLE) {
      // The title idles over the grid: the world paints behind the panel.
      accumulator = 0;
    } else if (screen === SCREEN_COUNTDOWN || screen === SCREEN_PLAY) {
      while (accumulator >= STEP && (screen === SCREEN_COUNTDOWN || screen === SCREEN_PLAY)) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    updateEffects(Math.min(0.05, (now - last + 16) / 1000 || 0.016));
    const racing = screen === SCREEN_PLAY || screen === SCREEN_COUNTDOWN;
    sounds.update(race.player.speed, 710, race.player.drifting, race.player.boosting, racing);
    renderer.drawWorld({ race, skids: world.skids, particles: world.particles }, now / 1000);
    hud.draw(race, screen, sounds.muted);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  announce('Ember Circuit. Press Space or click Start Race.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
