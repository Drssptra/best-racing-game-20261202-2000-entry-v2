// The cars: one player car with arcade drift physics and five rival drivers
// who race the line, brake for corners and stay close by rubber-banding.
// Every car runs the same physics; only the steering input differs.
import { BOOST, LAPS, PLAYER, RIVAL_SKILL, ROAD_HALF } from './config.js';
import { BOOST_PADS, CHECKPOINTS, TRACK_LENGTH, lateralOffset, nearestSample, poseAt, sampleArc } from './track.js';

export const DRIVERS = [
  { name: 'YOU', color: '#ff5a1f', dark: '#c23a08', number: 7, skill: 1 },
  { name: 'VEX', color: '#8b5cf6', dark: '#5b21b6', number: 21, skill: RIVAL_SKILL[4] },
  { name: 'NOVA', color: '#22d3ee', dark: '#0e7490', number: 44, skill: RIVAL_SKILL[3] },
  { name: 'JUNO', color: '#a3e635', dark: '#4d7c0f', number: 12, skill: RIVAL_SKILL[2] },
  { name: 'KAI', color: '#f472b6', dark: '#be185d', number: 88, skill: RIVAL_SKILL[1] },
  { name: 'MIRA', color: '#fbbf24', dark: '#b45309', number: 3, skill: RIVAL_SKILL[0] },
];

function createCar(driver, gridSlot, gridS) {
  const pose = poseAt(gridS - gridSlot * 34);
  const lateral = (gridSlot % 2 === 0 ? -1 : 1) * 30;
  const x = pose.x - Math.sin(pose.heading) * lateral;
  const y = pose.y + Math.cos(pose.heading) * lateral;
  return {
    driver,
    x,
    y,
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
  return order.map((driver, slot) => createCar(driver, slot, gridS));
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// --- rival steering: chase a point ahead on the racing line, brake early
// for a tight corner, and ease off when boxed in behind a slower car. The
// gain stays low and the look-ahead grows with speed, so the car follows the
// line instead of chasing its own tail through a corner. ---
function rivalInput(car, cars, dt) {
  const offRoad = car.offRoad;
  const lookAhead = (offRoad ? 90 : 150) + car.speed * 0.4;
  const target = poseAt(car.s + lookAhead);
  const desired = Math.atan2(target.y - car.y, target.x - car.x);
  const steer = Math.max(-1, Math.min(1, wrapAngle(desired - car.heading) * 1.8));
  // Brake when the corner ahead is sharper than the speed allows — looking
  // far enough ahead to actually slow down for it.
  const ahead = poseAt(car.s + 450);
  const turn = Math.abs(wrapAngle(ahead.heading - car.heading));
  let throttle = 1;
  if (turn > 0.5 && car.speed > 260) throttle = 0.1;
  else if (turn > 0.3 && car.speed > 340) throttle = 0.5;
  // Sliding sideways or off the asphalt: lift and gather the car up first.
  const lateral = Math.abs(car.vx * -Math.sin(car.heading) + car.vy * Math.cos(car.heading));
  if (offRoad || lateral > 200) throttle = Math.min(throttle, 0.3);
  // Lift when a car is right in front, instead of ramming it.
  for (const other of cars) {
    if (other === car) continue;
    const dx = other.x - car.x;
    const dy = other.y - car.y;
    const forward = dx * Math.cos(car.heading) + dy * Math.sin(car.heading);
    const side = Math.abs(-dx * Math.sin(car.heading) + dy * Math.cos(car.heading));
    if (forward > 0 && forward < 70 && side < 26 && other.speed < car.speed) throttle = Math.min(throttle, 0.35);
  }
  const boost = turn < 0.15 && car.boost > 60 && car.speed > 300;
  return { steer, throttle, brake: 0, boost };
}

function stepCar(car, input, dt, cars) {
  const tune = car.driver.name === 'YOU'
    ? PLAYER
    : { ...PLAYER, maxSpeed: PLAYER.maxSpeed * car.skill, accel: PLAYER.accel * (0.9 + car.skill * 0.1) };
  const boosting = input.boost && car.boost > 0 && input.throttle > 0;
  if (boosting) car.boost = Math.max(0, car.boost - BOOST.drainPerSecond * dt);
  else car.boost = Math.min(BOOST.max, car.boost + 6 * dt);
  car.boosting = boosting;

  const maxSpeed = tune.maxSpeed + (boosting ? BOOST.maxSpeedBonus : 0);
  const forwardX = Math.cos(car.heading);
  const forwardY = Math.sin(car.heading);
  const speedAlong = car.vx * forwardX + car.vy * forwardY;
  // Rolling drag so lifting off actually slows the car, and a lifted throttle
  // (the AI's way of braking for a corner) brakes instead of coasting.
  const drag = 30 + Math.abs(speedAlong) * 0.1;
  let newSpeedAlong = speedAlong + (boosting ? BOOST.accelBonus : 0) * dt + input.throttle * tune.accel * dt - input.brake * tune.brake * dt;
  newSpeedAlong -= Math.sign(newSpeedAlong) * Math.min(Math.abs(newSpeedAlong), drag * dt);
  if (input.throttle < 1 && input.brake === 0) {
    newSpeedAlong -= (1 - input.throttle) * tune.brake * 0.7 * dt;
  }
  const clamped = Math.max(-tune.maxReverse, Math.min(maxSpeed, newSpeedAlong));
  car.vx += forwardX * (clamped - speedAlong);
  car.vy += forwardY * (clamped - speedAlong);

  // Steering bites harder the faster the car goes, until the tyres give up
  // and the car drifts: lateral velocity bleeds off slowly, leaving smoke.
  // The steering rate falls with speed (a car cannot turn on a dime at
  // 300 km/h) and with sideways slide, so a sliding car stops spinning.
  const speed = Math.hypot(car.vx, car.vy);
  const lateralNow = car.vx * -forwardY + car.vy * forwardX;
  const steerAuthority = Math.min(1, speed / 140);
  const speedFactor = 1 - Math.min(0.45, speed / 1400);
  const slideFactor = 1 - Math.min(0.5, Math.abs(lateralNow) / 300);
  const steerRate = tune.steer * steerAuthority * speedFactor * slideFactor * (speedAlong < 0 ? -1 : 1);
  car.heading += input.steer * steerRate * dt * (1 - Math.min(0.35, Math.abs(speedAlong) / 1600));
  car.drifting = Math.abs(input.steer) > 0.7 && speed > 280;
  const grip = car.offRoad ? tune.offRoadGrip : car.drifting ? tune.driftGrip : tune.grip;
  // Decompose the velocity on the NEW heading, bleed the lateral part off
  // with grip, and recompose — both components from the same snapshot.
  const fwdX = Math.cos(car.heading);
  const fwdY = Math.sin(car.heading);
  const rgtX = -fwdY;
  const rgtY = fwdX;
  const along = car.vx * fwdX + car.vy * fwdY;
  const lateral = car.vx * rgtX + car.vy * rgtY;
  const kept = lateral * Math.exp(-grip * dt);
  car.vx = fwdX * along + rgtX * kept;
  car.vy = fwdY * along + rgtY * kept;

  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.speed = Math.hypot(car.vx, car.vy);

  // Off the asphalt the car drags and rumbles; past the grass the wall of
  // tyres pushes it back in with a scrape and a shower of sparks.
  const near = nearestSample(car.x, car.y, car.sample);
  car.sample = near.index;
  car.offRoad = near.distance > ROAD_HALF;
  if (car.offRoad) {
    car.vx *= 1 - 0.35 * dt;
    car.vy *= 1 - 0.35 * dt;
    if (near.distance > ROAD_HALF + 46) {
      const p = poseAt(sampleArc(near.index));
      const nx = (car.x - p.x) / near.distance;
      const ny = (car.y - p.y) / near.distance;
      const push = near.distance - (ROAD_HALF + 46);
      car.x -= nx * push;
      car.y -= ny * push;
      const into = car.vx * nx + car.vy * ny;
      // Only the velocity component pushing into the wall is killed; the
      // rest is untouched, so a car that turns back toward the road drives
      // straight back in instead of being pinned against the tyres.
      if (into > 0) {
        car.vx -= nx * into * 0.9;
        car.vy -= ny * into * 0.9;
        car.wallHit = 1;
      }
    }
  }
  if (car.wallHit > 0) car.wallHit = Math.max(0, car.wallHit - dt * 3);

  // Track progress: the nearest sample's TRUE arc length (the samples are
  // unevenly spaced along the spline, so index * average spacing drifts by
  // hundreds of pixels), unwrapped across the start line so `s` grows
  // monotonically through the whole race. The delta is clamped to what a car
  // can actually travel in one step, so cutting across the infield can never
  // teleport the car past a checkpoint.
  const raw = sampleArc(near.index);
  let delta = raw - ((car.s % TRACK_LENGTH) + TRACK_LENGTH) % TRACK_LENGTH;
  if (delta > TRACK_LENGTH / 2) delta -= TRACK_LENGTH;
  if (delta < -TRACK_LENGTH / 2) delta += TRACK_LENGTH;
  car.s += Math.max(-30, Math.min(30, delta));
}

/** Advance every car one step; returns the player for convenience. */
export function stepField(cars, playerInput, dt) {
  for (const car of cars) {
    const input = car.driver.name === 'YOU' ? playerInput : rivalInput(car, cars, dt);
    stepCar(car, input, dt, cars);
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
      car.boost = Math.min(BOOST.max, car.boost + 45);
      return 'pad';
    }
  }
  if (car.checkpoints < CHECKPOINTS.length) {
    const target = car.lapBase + CHECKPOINTS[car.checkpoints];
    if (car.s >= target) {
      car.checkpoints += 1;
      car.boost = Math.min(BOOST.max, car.boost + BOOST.refillPerSector);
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
  return [...cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.s - a.s;
  });
}

export { lateralOffset };
