// Ember Circuit — every number the race balances on, in one place. A lap
// should feel fast but brakeable, and the field should stay close for all
// three laps: the player is quickest on paper, the rivals brake earlier
// the less skilled they are, and boost is earned back by clean sectors.
export const STEP = 1 / 60;
export const LAPS = 3;
export const SECTORS = 3;
export const BEST_LAP_KEY = 'ember-circuit-best-lap-ms';
export const BEST_RACE_KEY = 'ember-circuit-best-race-ms';

// Race rules: how long the lights hold, how hard the field is pulled back
// together, and how far a car may fall behind before it stops counting as
// part of the fight.
export const RACE = {
  countdownSeconds: 3,
  rubberBand: 0.12,
  maxGapSeconds: 6,
};

// The world the circuit lives in: a 3780 x 2565 paddock, the camera riding
// with the player, and a road 124 wide from kerb to kerb.
export const WORLD = { width: 3780, height: 2565 };
export const ROAD_HALF = 62;

// The player's car: quick off the line and a touch faster than the best
// rival at the top end, so a clean race wins and a sloppy one does not.
// Steering, grip and drag are tuned so the car can be thrown sideways into
// a drift and gathered up again without spinning.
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

// Rival pace, backmarker to pacesetter: a skill from 0 to 1 scales a
// driver's top speed and how early they brake, so the field spreads out
// from the first corner and the fight moves through it lap by lap.
export const RIVAL_SKILL = [0.85, 0.9, 0.93, 0.96, 0.99];

// Boost: one full meter is a long straight of extra speed. A sector gate
// refills a third of it, so clean laps keep the meter alive, and a pad
// tops it up by nearly half.
export const BOOST = {
  max: 100,
  drainPerSecond: 55,
  refillPerSector: 34,
  accelBonus: 265,
  maxSpeedBonus: 155,
};

// Effects budgets: how many tyre marks a staged screenshot may carry, and
// how long drift smoke hangs before it fades.
export const EFFECTS = {
  shotSkidCap: 400,
  driftSmokeLife: 0.9,
};
