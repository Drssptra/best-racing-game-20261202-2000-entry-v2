// Screenshot scenes: deterministic, dense mid-action setups driven by the
// ?shot= URL parameter. Each scene plays the real race forward from the grid
// with an autopilot driving the player, so the frame is what a real race
// looks like and the same seed always gives the same frame.
//   ?shot=action — lap 2, pack bunched, boost lit on a straight
//   ?shot=start  — the grid under the countdown lights
//   ?shot=finish — the results table after a full race
//   ?shot=drift  — a drift through the hairpin, smoke and skid marks
import { STEP } from './config.js';
import { TRACK_LENGTH, poseAt } from './track.js';
import { startRace, stepRace } from './race.js';
import { SCREEN_COUNTDOWN, SCREEN_OVER, SCREEN_PLAY } from './render.js';

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** The autopilot: chase a point ahead on the racing line, brake for corners,
 * lift when sliding or off the asphalt — the same discipline as the rivals. */
function autopilotInput(car) {
  const offRoad = car.offRoad;
  const lookAhead = (offRoad ? 90 : 150) + car.speed * 0.4;
  const target = poseAt(car.s + lookAhead);
  const desired = Math.atan2(target.y - car.y, target.x - car.x);
  const steer = Math.max(-1, Math.min(1, wrapAngle(desired - car.heading) * 1.8));
  const ahead = poseAt(car.s + 450);
  const turn = Math.abs(wrapAngle(ahead.heading - car.heading));
  let throttle = 1;
  if (turn > 0.5 && car.speed > 260) throttle = 0.1;
  else if (turn > 0.3 && car.speed > 340) throttle = 0.5;
  const lateral = Math.abs(car.vx * -Math.sin(car.heading) + car.vy * Math.cos(car.heading));
  if (offRoad || lateral > 200) throttle = Math.min(throttle, 0.3);
  const boost = turn < 0.12 && car.boost > 40 && car.speed > 300;
  return { steer, throttle, brake: 0, boost };
}

/** Run the race forward in fixed steps, recording skid marks and smoke.
 * `drive` supplies the player's input; by default the autopilot drives. */
function simulate(race, world, seconds, until, drive) {
  const inputFn = drive ?? ((r) => autopilotInput(r.player));
  let steps = 0;
  const maxSteps = Math.ceil(seconds / STEP);
  while (steps < maxSteps) {
    if (race.phase === 'finished') break;
    stepRace(race, inputFn(race), STEP, null);
    recordEffects(race, world);
    ageEffects(world, STEP);
    steps += 1;
    if (until && until(race)) break;
  }
}

/** Age particles and skid marks exactly as the live loop does, so a staged
 * frame never shows a whole race worth of sparks piled on one spot. */
function ageEffects(world, dt) {
  for (const p of world.particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
  }
  world.particles = world.particles.filter((p) => p.life > 0);
  for (const mark of world.skids) mark.alpha = Math.max(0, mark.alpha - dt * 0.12);
  world.skids = world.skids.filter((m) => m.alpha > 0.05);
}

function recordEffects(race, world) {
  const player = race.player;
  if (player.drifting) {
    world.skids.push({ x: player.x, y: player.y, heading: player.heading, alpha: 1 });
    if (world.skids.length > 400) world.skids.splice(0, world.skids.length - 400);
    world.particles.push({
      x: player.x - Math.cos(player.heading) * 16 + (Math.random() - 0.5) * 20,
      y: player.y - Math.sin(player.heading) * 16 + (Math.random() - 0.5) * 20,
      vx: (Math.random() - 0.5) * 30,
      vy: (Math.random() - 0.5) * 30,
      size: 5 + Math.random() * 5,
      color: 'rgba(200,200,200,0.5)',
      life: 0.9,
      maxLife: 0.9,
    });
  }
  if (player.wallHit > 0.9) {
    for (let i = 0; i < 8; i += 1) {
      world.particles.push({
        x: player.x + (Math.random() - 0.5) * 24,
        y: player.y + (Math.random() - 0.5) * 24,
        vx: (Math.random() - 0.5) * 160,
        vy: (Math.random() - 0.5) * 160,
        size: 2 + Math.random() * 2,
        color: '#ffb020',
        life: 0.4,
        maxLife: 0.4,
      });
    }
  }
}

function nearbyRivals(race, distance) {
  let count = 0;
  for (const car of race.cars) {
    if (car === race.player) continue;
    if (Math.hypot(car.x - race.player.x, car.y - race.player.y) < distance) count += 1;
  }
  return count;
}

/**
 * Set `race` to the named scene and return the screen to draw. `world` is
 * the { skids, particles } the live loop also owns, so the staged frame
 * carries the same tyre marks and smoke a real race leaves behind.
 */
export function stageShot(name, race, world) {
  if (name === 'start') {
    startRace(race);
    simulate(race, world, 2.7);
    return { screen: SCREEN_COUNTDOWN };
  }
  if (name === 'finish') {
    startRace(race);
    simulate(race, world, 260, (r) => r.phase === 'finished');
    return { screen: SCREEN_OVER };
  }
  if (name === 'drift') {
    // Race normally until the player is flying into the hairpin at the
    // bottom-left (about two thirds round lap 1), then pin the steering into
    // it: the car breaks traction, smokes and leaves skid marks — the frame
    // is caught mid-drift.
    startRace(race);
    simulate(race, world, 45, (r) => {
      const progress = ((((r.player.s - r.player.lapBase) % TRACK_LENGTH) + TRACK_LENGTH) % TRACK_LENGTH) / TRACK_LENGTH;
      return r.player.lap === 1 && progress > 0.58 && progress < 0.75 && r.player.speed > 300;
    });
    const ahead = poseAt(race.player.s + 300);
    const direction = Math.sign(wrapAngle(ahead.heading - race.player.heading)) || 1;
    simulate(race, world, 1.2, null, () => ({ steer: direction, throttle: 1, brake: 0, boost: false }));
    return { screen: SCREEN_PLAY };
  }
  // action: a lap-2 fight — wait until the pack is bunched around the player
  // on lap 2, or take the best frame by 60 s.
  startRace(race);
  simulate(race, world, 60, (r) => r.time > 18 && r.player.lap >= 2 && nearbyRivals(r, 260) >= 2);
  return { screen: SCREEN_PLAY };
}
