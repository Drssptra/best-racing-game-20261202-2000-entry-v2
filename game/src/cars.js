// The cars: one player car with arcade drift physics and five rival
// drivers who race the line, brake for corners, lift when boxed in, and
// catch up when they fall behind — every car runs the same physics, and
// only the steering input and the pace differ.
import { BOOST, LAPS, PLAYER, RACE, RIVAL_SKILL, ROAD_HALF } from './config.js';
import { BOOST_PADS, CHECKPOINTS, TRACK_LENGTH, lateralOffset, nearestSample, poseAt, sampleArc } from './track.js';

// The field, in pace order: the player is the quickest on paper and the
// rivals step down from pacesetter to backmarker. The grid is filled in
// reverse, so the player starts last and the first lap is a fight.
const ROSTER = [
  ['VEX', '#8b5cf6', '#5b21b6', 21, 4],
  ['NOVA', '#22d3ee', '#0e7490', 44, 3],
  ['JUNO', '#a3e635', '#4d7c0f', 12, 2],
  ['KAI', '#f472b6', '#be185d', 88, 1],
  ['MIRA', '#fbbf24', '#b45309', 3, 0],
];

export const DRIVERS = [
  { name: 'YOU', color: '#ff5a1f', dark: '#c23a08', number: 7, skill: 1 },
  ...ROSTER.map(([name, color, dark, number, skillIndex]) => ({
    name,
    color,
    dark,
    number,
    skill: RIVAL_SKILL[skillIndex],
  })),
];

function foldAngle(a) {
  let angle = a;
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}

function assembleCar(driver, gridSlot, gridS) {
  const pose = poseAt(gridS - gridSlot * 34);
  const side = gridSlot % 2 === 0 ? -1 : 1;
  const offset = side * 30;
  return {
    driver,
    x: pose.x - Math.sin(pose.heading) * offset,
    y: pose.y + Math.cos(pose.heading) * offset,
    heading: pose.heading,
    vx: 0,
    vy: 0,
    speed: 0,
    s: gridS - gridSlot * 34,
    sample: 0,
    lap: 1,
    lapBase: TRACK_LENGTH,
    checkpoints: 0,
    pads: 0,
    finished: false,
    finishTime: 0,
    lapStart: 0,
    lapTimes: [],
    sectorTimes: [],
    sectorStart: 0,
    boost: 100,
    boosting: false,
    drifting: false,
    offRoad: false,
    wallHit: 0,
    skill: driver.skill,
    lastPad: -1,
  };
}

/** The six cars on the grid, player last (slot 5) so the first lap is a fight. */
export function createField() {
  const gridS = TRACK_LENGTH - 40;
  const order = [DRIVERS[1], DRIVERS[2], DRIVERS[3], DRIVERS[4], DRIVERS[5], DRIVERS[0]];
  return order.map((driver, slot) => assembleCar(driver, slot, gridS));
}

// --- rival steering: chase a point ahead on the racing line, brake early
// for a tight corner, and ease off when boxed in behind a slower car. The
// gain stays low and the look-ahead grows with speed, so the car follows the
// line instead of chasing its own tail through a corner. ---
function rivalControls(car, cars) {
  const lookAhead = (car.offRoad ? 90 : 150) + car.speed * 0.4;
  const target = poseAt(car.s + lookAhead);
  const wanted = Math.atan2(target.y - car.y, target.x - car.x);
  const steer = Math.max(-1, Math.min(1, foldAngle(wanted - car.heading) * 1.8));
  // Brake when the corner ahead is sharper than the speed allows — looking
  // far enough ahead to actually slow down for it.
  const corner = poseAt(car.s + 450);
  const bend = Math.abs(foldAngle(corner.heading - car.heading));
  let throttle = 1;
  if (bend > 0.5 && car.speed > 260) throttle = 0.1;
  else if (bend > 0.3 && car.speed > 340) throttle = 0.5;
  // Sliding sideways or off the asphalt: lift and gather the car up first.
  const sideways = Math.abs(car.vx * -Math.sin(car.heading) + car.vy * Math.cos(car.heading));
  if (car.offRoad || sideways > 200) throttle = Math.min(throttle, 0.3);
  // Lift when a car is right in front, instead of ramming it.
  for (const other of cars) {
    if (other === car) continue;
    const dx = other.x - car.x;
    const dy = other.y - car.y;
    const ahead = dx * Math.cos(car.heading) + dy * Math.sin(car.heading);
    const beside = Math.abs(-dx * Math.sin(car.heading) + dy * Math.cos(car.heading));
    if (ahead > 0 && ahead < 70 && beside < 26 && other.speed < car.speed) throttle = Math.min(throttle, 0.35);
  }
  const boost = bend < 0.15 && car.boost > 60 && car.speed > 300;
  return { steer, throttle, brake: 0, boost };
}

function chargeBoost(car, input, dt) {
  const boosting = input.boost && car.boost > 0 && input.throttle > 0;
  if (boosting) car.boost = Math.max(0, car.boost - BOOST.drainPerSecond * dt);
  else car.boost = Math.min(BOOST.max, car.boost + 6 * dt);
  car.boosting = boosting;
  return boosting;
}

// Speed along the car's nose: throttle and boost push it up, the brake pulls
// it down, rolling drag always nibbles at it, and a lifted throttle (the
// AI's way of braking for a corner) brakes instead of coasting.
function runLongitudinal(car, input, tune, boosting, dt) {
  const noseX = Math.cos(car.heading);
  const noseY = Math.sin(car.heading);
  const along = car.vx * noseX + car.vy * noseY;
  const drag = 30 + Math.abs(along) * 0.1;
  let next = along + (boosting ? BOOST.accelBonus : 0) * dt + input.throttle * tune.accel * dt - input.brake * tune.brake * dt;
  next -= Math.sign(next) * Math.min(Math.abs(next), drag * dt);
  if (input.throttle < 1 && input.brake === 0) next -= (1 - input.throttle) * tune.brake * 0.7 * dt;
  const capped = Math.max(-tune.maxReverse, Math.min(tune.maxSpeed, next));
  car.vx += noseX * (capped - along);
  car.vy += noseY * (capped - along);
}

// Steering bites harder the faster the car goes, until the tyres give up and
// the car drifts: lateral velocity bleeds off slowly, leaving smoke. The
// steering rate falls with speed (a car cannot turn on a dime at 300 km/h)
// and with sideways slide, so a sliding car stops spinning.
function runSteering(car, input, tune, speedAlong, dt) {
  const speed = Math.hypot(car.vx, car.vy);
  const noseX = Math.cos(car.heading);
  const noseY = Math.sin(car.heading);
  const sidewaysNow = car.vx * -noseY + car.vy * noseX;
  const authority = Math.min(1, speed / 140);
  const speedFalloff = 1 - Math.min(0.45, speed / 1400);
  const slideFalloff = 1 - Math.min(0.5, Math.abs(sidewaysNow) / 300);
  const rate = tune.steer * authority * speedFalloff * slideFalloff * (speedAlong < 0 ? -1 : 1);
  car.heading += input.steer * rate * dt * (1 - Math.min(0.35, Math.abs(speedAlong) / 1600));
  car.drifting = Math.abs(input.steer) > 0.7 && speed > 280;
  const grip = car.offRoad ? tune.offRoadGrip : car.drifting ? tune.driftGrip : tune.grip;
  // Decompose the velocity on the NEW heading, bleed the lateral part off
  // with grip, and recompose — both components from the same snapshot.
  const fwdX = Math.cos(car.heading);
  const fwdY = Math.sin(car.heading);
  const rgtX = -fwdY;
  const rgtY = fwdX;
  const forward = car.vx * fwdX + car.vy * fwdY;
  const sideways = car.vx * rgtX + car.vy * rgtY;
  const kept = sideways * Math.exp(-grip * dt);
  car.vx = fwdX * forward + rgtX * kept;
  car.vy = fwdY * forward + rgtY * kept;
  return speed;
}

// Off the asphalt the car drags and rumbles; past the grass the wall of
// tyres pushes it back in with a scrape and a shower of sparks.
function runTrackLimits(car, dt) {
  const near = nearestSample(car.x, car.y, car.sample);
  car.sample = near.index;
  car.offRoad = near.distance > ROAD_HALF;
  if (!car.offRoad) return near;
  car.vx *= 1 - 0.35 * dt;
  car.vy *= 1 - 0.35 * dt;
  if (near.distance > ROAD_HALF + 46) {
    const anchor = poseAt(sampleArc(near.index));
    const nx = (car.x - anchor.x) / near.distance;
    const ny = (car.y - anchor.y) / near.distance;
    const depth = near.distance - (ROAD_HALF + 46);
    car.x -= nx * depth;
    car.y -= ny * depth;
    const inward = car.vx * nx + car.vy * ny;
    // Only the velocity component pushing into the wall is killed; the rest
    // is untouched, so a car that turns back toward the road drives straight
    // back in instead of being pinned against the tyres.
    if (inward > 0) {
      car.vx -= nx * inward * 0.9;
      car.vy -= ny * inward * 0.9;
      car.wallHit = 1;
    }
  }
  return near;
}

// Track progress: the nearest sample's TRUE arc length (the samples are
// unevenly spaced along the spline, so index * average spacing drifts by
// hundreds of pixels), unwrapped across the start line so `s` grows
// monotonically through the whole race. The delta is clamped to what a car
// can actually travel in one step, so cutting across the infield can never
// teleport the car past a checkpoint.
function advanceProgress(car, near) {
  const raw = sampleArc(near.index);
  const wrapped = ((car.s % TRACK_LENGTH) + TRACK_LENGTH) % TRACK_LENGTH;
  let delta = raw - wrapped;
  if (delta > TRACK_LENGTH / 2) delta -= TRACK_LENGTH;
  if (delta < -TRACK_LENGTH / 2) delta += TRACK_LENGTH;
  car.s += Math.max(-30, Math.min(30, delta));
}

function advanceCar(car, input, dt, pace) {
  const isPlayer = car.driver.name === 'YOU';
  const tune = isPlayer
    ? PLAYER
    : { ...PLAYER, maxSpeed: PLAYER.maxSpeed * car.skill * pace, accel: PLAYER.accel * (0.9 + car.skill * 0.1) };
  const boosting = chargeBoost(car, input, dt);
  // The along-track speed BEFORE this step's longitudinal update: the
  // steering step reads it for the reverse-direction flip.
  const speedAlong = car.vx * Math.cos(car.heading) + car.vy * Math.sin(car.heading);
  runLongitudinal(car, input, tune, boosting, dt);
  runSteering(car, input, tune, speedAlong, dt);
  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.speed = Math.hypot(car.vx, car.vy);
  const near = runTrackLimits(car, dt);
  if (car.wallHit > 0) car.wallHit = Math.max(0, car.wallHit - dt * 3);
  advanceProgress(car, near);
}

/** How much catch-up a car gets: nothing while it is within two seconds of
 * the leader, then a little more top speed per second adrift, capped by
 * the rubber-band tuning — backmarkers stay in the fight without ever
 * outrunning a clean drive. */
function catchUpPace(car, leaderS) {
  if (car.driver.name === 'YOU') return 1;
  const gapSeconds = (leaderS - car.s) / Math.max(60, car.speed);
  if (gapSeconds <= 2) return 1;
  return 1 + Math.min(RACE.rubberBand, 0.02 * (gapSeconds - 2));
}

/** Advance every car one step; returns the player for convenience. */
export function stepField(cars, playerInput, dt) {
  const leaderS = Math.max(...cars.map((c) => c.s));
  for (const car of cars) {
    const input = car.driver.name === 'YOU' ? playerInput : rivalControls(car, cars);
    advanceCar(car, input, dt, catchUpPace(car, leaderS));
  }
  // Gentle separation so cars do not sit inside each other on the grid.
  for (let i = 0; i < cars.length; i += 1) {
    for (let j = i + 1; j < cars.length; j += 1) {
      const a = cars[i];
      const b = cars[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d > 0.01 && d < 30) {
        const push = (30 - d) / 2;
        const nx = dx / d;
        const ny = dy / d;
        a.x -= nx * push;
        a.y -= ny * push;
        b.x += nx * push;
        b.y += ny * push;
      }
    }
  }
  return cars.find((c) => c.driver.name === 'YOU');
}

function grantBoost(car, amount) {
  car.boost = Math.min(BOOST.max, car.boost + amount);
}

/** Sector gates, boost-pad and lap bookkeeping for one car. Sectors are
 * absolute `s` targets inside the current lap (lapBase is the `s` where this
 * lap began, one loop before the line the grid sits behind), so a lap only
 * counts once the car has passed both gates in order. Returns 'lap',
 * 'finish', 'sector', 'pad' or null. */
export function updateProgress(car, raceTime) {
  if (car.finished) return null;
  if (car.pads < BOOST_PADS.length) {
    const padTarget = car.lapBase + BOOST_PADS[car.pads];
    if (car.s >= padTarget) {
      car.pads += 1;
      grantBoost(car, 45);
      return 'pad';
    }
  }
  if (car.checkpoints < CHECKPOINTS.length) {
    const target = car.lapBase + CHECKPOINTS[car.checkpoints];
    if (car.s >= target) {
      car.checkpoints += 1;
      grantBoost(car, BOOST.refillPerSector);
      car.sectorTimes.push(Math.round((raceTime - car.sectorStart) * 1000));
      car.sectorStart = raceTime;
      return 'sector';
    }
  }
  if (car.checkpoints === CHECKPOINTS.length && car.s >= car.lapBase + TRACK_LENGTH) {
    const lapMs = Math.round((raceTime - car.lapStart) * 1000);
    car.lapTimes.push(lapMs);
    car.sectorTimes.push(Math.round((raceTime - car.sectorStart) * 1000));
    car.lapStart = raceTime;
    car.sectorStart = raceTime;
    car.lapBase += TRACK_LENGTH;
    car.checkpoints = 0;
    car.pads = 0;
    car.lap += 1;
    if (car.lap > LAPS) {
      car.finished = true;
      car.finishTime = raceTime;
      return 'finish';
    }
    return 'lap';
  }
  return null;
}

/** Race order by total progress, finished cars first by finish time. */
export function raceOrder(cars) {
  const ordered = [...cars];
  ordered.sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.s - a.s;
  });
  return ordered;
}

export { lateralOffset };
