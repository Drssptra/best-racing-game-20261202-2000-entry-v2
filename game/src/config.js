// Ember Circuit — tuning constants. One place for every number the race
// balances on, so a lap feels fast but brakeable and the field stays close
// for all three laps.
export const STEP = 1 / 60;
export const LAPS = 3;
export const SECTORS = 3;
export const BEST_LAP_KEY = 'ember-circuit-best-lap-ms';
export const BEST_RACE_KEY = 'ember-circuit-best-race-ms';

// World: the circuit lives in a 3780 x 2565 paddock; the camera follows the player.
export const WORLD = { width: 3780, height: 2565 };
export const ROAD_HALF = 62;

// The player's car: quick off the line, tops out a touch above the rivals so
// a clean race can win, but not so far above that a sloppy one does.
export const PLAYER = {
  accel: 400,
  brake: 640,
  reverseAccel: 230,
  maxSpeed: 480,
  maxReverse: 145,
  steer: 3.35,
  grip: 6.4,
  driftGrip: 2.2,
  offRoadGrip: 3.5,
  offRoadDrag: 0.55,
  radius: 15,
};

// Rival pace: each driver has a skill (0..1) that scales top speed and how
// early they brake; the field spreads from backmarker to pacesetter.
export const RIVAL_SKILL = [0.85, 0.9, 0.93, 0.96, 0.99];

// Boost: a full meter is one long straight of extra speed; sector gates
// refill a third of it, so clean laps keep the meter alive.
export const BOOST = {
  max: 100,
  drainPerSecond: 55,
  refillPerSector: 34,
  accelBonus: 265,
  maxSpeedBonus: 155,
};

// What the race clock shows and how positions are decided.
export const RACE = {
  countdownSeconds: 3,
  rubberBand: 0.12,
  maxGapSeconds: 6,
};
