// The race itself: countdown, clock, position changes, the message feed
// and the finish. It owns no drawing — render.js reads this state and
// paints it, hud.js reads it for the panels.
import { BEST_LAP_KEY, BEST_RACE_KEY, LAPS, RACE } from './config.js';
import { createField, raceOrder, stepField, updateProgress } from './cars.js';

export const PHASE_TITLE = 'title';
export const PHASE_COUNTDOWN = 'countdown';
export const PHASE_RACE = 'race';
export const PHASE_FINISHED = 'finished';

export function createRace(random) {
  const cars = createField();
  const grid = raceOrder(cars).map((c) => c.driver.name);
  return {
    cars,
    phase: PHASE_TITLE,
    countdown: RACE.countdownSeconds,
    time: 0,
    player: cars.find((c) => c.driver.name === 'YOU'),
    order: [...cars],
    position: 6,
    lastPosition: 6,
    feed: [],
    lapFlash: 0,
    finishFlash: 0,
    sectorFlash: 0,
    lastSectorMs: 0,
    bestLapMs: loadBest(BEST_LAP_KEY),
    bestRaceMs: loadBest(BEST_RACE_KEY),
    newBestLap: false,
    newBestRace: false,
    grid,
    random,
  };
}

function loadBest(key) {
  try {
    const value = Number.parseInt(window.localStorage.getItem(key) ?? '0', 10);
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

function saveBest(key, value) {
  try {
    window.localStorage.setItem(key, String(value));
  } catch {
    // Private windows: the best then lasts this visit only.
  }
}

export function formatTime(ms) {
  if (!ms || ms <= 0) return '--:--.---';
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const millis = ms - totalSeconds * 1000;
  return `${minutes}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

export function formatGap(seconds) {
  return `+${seconds.toFixed(1)}s`;
}

function say(race, text) {
  race.feed.unshift({ text, at: race.time });
  if (race.feed.length > 5) race.feed.length = 5;
}

function recordBestLap(race, lapMs) {
  if (race.bestLapMs === 0 || lapMs < race.bestLapMs) {
    race.bestLapMs = lapMs;
    race.newBestLap = true;
    saveBest(BEST_LAP_KEY, lapMs);
  }
}

/** Start the countdown from the title screen. */
export function startRace(race) {
  race.phase = PHASE_COUNTDOWN;
  race.countdown = RACE.countdownSeconds;
  race.time = 0;
  race.feed = [];
  for (const car of race.cars) {
    car.lapStart = 0;
    car.sectorStart = 0;
    car.lapTimes = [];
    car.sectorTimes = [];
  }
  say(race, 'Lights out in 3… hold your line!');
}

// One countdown tick: beep on each number change, go green at zero.
// Returns true once the race has started.
function runCountdown(race, dt, sounds) {
  const shownBefore = Math.ceil(race.countdown);
  race.countdown -= dt;
  const shownAfter = Math.ceil(race.countdown);
  if (shownAfter !== shownBefore && shownAfter > 0 && sounds) sounds.beep(shownAfter);
  if (race.countdown > 0) return false;
  race.phase = PHASE_RACE;
  race.time = 0;
  if (sounds) sounds.go();
  say(race, 'GO! GO! GO! — 3 laps, six cars, one sunset.');
  return true;
}

// What one progress event means for the player: flashes, feed lines, sounds
// and the saved bests. Rival finishes just get a feed line.
function handleEvent(race, car, event, order, sounds) {
  if (car.driver.name !== 'YOU') {
    if (event === 'finish') say(race, `${car.driver.name} finished P${order.indexOf(car) + 1}.`);
    return;
  }
  if (event === 'sector') {
    race.sectorFlash = 1;
    race.lastSectorMs = car.sectorTimes[car.sectorTimes.length - 1];
    say(race, `Sector ${car.checkpoints} — ${formatTime(race.lastSectorMs)}.`);
    if (sounds) sounds.checkpoint();
    return;
  }
  if (event === 'pad') {
    if (sounds) sounds.pad();
    return;
  }
  if (event === 'lap') {
    race.lapFlash = 1;
    const lapMs = car.lapTimes[car.lapTimes.length - 1];
    say(race, `Lap ${car.lap - 1} done — ${formatTime(lapMs)}.`);
    if (sounds) sounds.lap();
    recordBestLap(race, lapMs);
    return;
  }
  if (event !== 'finish') return;
  race.finishFlash = 1;
  const totalMs = Math.round(race.time * 1000);
  say(race, `FINISH — P${race.position} in ${formatTime(totalMs)}!`);
  if (sounds) sounds.finish();
  // The final lap counts for the best lap too, not just the race time.
  const lastLapMs = car.lapTimes[car.lapTimes.length - 1];
  if (lastLapMs) recordBestLap(race, lastLapMs);
  if (race.bestRaceMs === 0 || totalMs < race.bestRaceMs) {
    race.bestRaceMs = totalMs;
    race.newBestRace = true;
    saveBest(BEST_RACE_KEY, totalMs);
  }
}

function decayFlashes(race, dt) {
  if (race.lapFlash > 0) race.lapFlash = Math.max(0, race.lapFlash - dt * 1.4);
  if (race.finishFlash > 0) race.finishFlash = Math.max(0, race.finishFlash - dt * 0.7);
  if (race.sectorFlash > 0) race.sectorFlash = Math.max(0, race.sectorFlash - dt * 1.8);
}

/** One fixed step of the race. `input` is the player's control state. */
export function stepRace(race, input, dt, sounds) {
  if (race.phase === PHASE_COUNTDOWN) {
    runCountdown(race, dt, sounds);
    return;
  }
  if (race.phase !== PHASE_RACE) return;

  race.time += dt;
  stepField(race.cars, { steer: input.steer, throttle: input.throttle, brake: input.brake, boost: input.boost }, dt);
  const order = raceOrder(race.cars);
  race.order = order;
  race.position = order.indexOf(race.player) + 1;
  if (race.position !== race.lastPosition) {
    if (race.position < race.lastPosition) {
      say(race, `P${race.position}! You passed ${order[race.position].driver.name}.`);
    } else {
      say(race, `${order[race.position - 1].driver.name} got past you — P${race.position}.`);
    }
    race.lastPosition = race.position;
  }

  for (const car of race.cars) {
    const event = updateProgress(car, race.time);
    if (event) handleEvent(race, car, event, order, sounds);
  }
  decayFlashes(race, dt);

  // The race ends when the player finishes, or when every rival is home and
  // the player is a lap down — either way the table is final.
  const allFinished = race.cars.every((c) => c.finished);
  if (race.player.finished || allFinished) {
    race.phase = PHASE_FINISHED;
    race.order = raceOrder(race.cars);
  }
}

/** How far behind the car ahead the player is, in seconds of track. */
export function gapToAhead(race) {
  const index = race.order.indexOf(race.player);
  if (index <= 0) return 0;
  const ahead = race.order[index - 1];
  const gap = (ahead.s - race.player.s) / Math.max(60, race.player.speed);
  return Math.max(0, gap);
}

/** Gap from the leader to each car, in seconds, for the position tower. */
export function gapsToLeader(race) {
  const leader = race.order[0];
  return race.order.map((car) => {
    if (car.finished) return { car, gap: car.finishTime - leader.finishTime, done: true };
    const gap = (leader.s - car.s) / Math.max(60, car.speed);
    return { car, gap: Math.max(0, gap), done: false };
  });
}

export { LAPS };
