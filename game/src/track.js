// The circuit: a closed Catmull-Rom loop through twelve control points — a
// long top straight where the grid sits, a fast right-hander, a sweeper down
// the right side, S-curves across the bottom, a hairpin at the bottom-left
// and a climb back up the left. The loop is sampled into a centreline with
// an arc-length table, so every car can be placed on the track by one
// number: its distance along the loop.
import { ROAD_HALF } from './config.js';

// Clockwise from the start line: the top straight runs left to right, so the
// start line sits on it and the grid forms up behind it. Flat x, y pairs,
// two numbers per control point, in loop order.
const WAYPOINT_NUMBERS = [
  810, 405, 1890, 351, 2835, 405, 3308, 743, 3375, 1283, 2970, 1688,
  2430, 2025, 1620, 2106, 1080, 1890, 608, 1553, 513, 1013, 567, 648,
];

const WAYPOINTS = [];
for (let i = 0; i < WAYPOINT_NUMBERS.length; i += 2) {
  WAYPOINTS.push([WAYPOINT_NUMBERS[i], WAYPOINT_NUMBERS[i + 1]]);
}

const SAMPLES_EACH = 48;

// Catmull-Rom interpolation between p1 and p2, with p0 and p3 as neighbours.
function splinePoint(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  const x = 0.5 * (2 * p1[0] + (p2[0] - p0[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (3 * p1[0] - p0[0] - 3 * p2[0] + p3[0]) * t3);
  const y = 0.5 * (2 * p1[1] + (p2[1] - p0[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (3 * p1[1] - p0[1] - 3 * p2[1] + p3[1]) * t3);
  return [x, y];
}

function buildLoop() {
  const points = [];
  const count = WAYPOINTS.length;
  for (let i = 0; i < count; i += 1) {
    const p0 = WAYPOINTS[(i - 1 + count) % count];
    const p1 = WAYPOINTS[i];
    const p2 = WAYPOINTS[(i + 1) % count];
    const p3 = WAYPOINTS[(i + 2) % count];
    for (let k = 0; k < SAMPLES_EACH; k += 1) {
      points.push(splinePoint(p0, p1, p2, p3, k / SAMPLES_EACH));
    }
  }
  // Arc lengths and headings, so a distance along the loop maps to a pose.
  const arc = [0];
  const headings = [];
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    arc.push(arc[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    headings.push(Math.atan2(b[1] - a[1], b[0] - a[0]));
  }
  return { points, arc, headings, length: arc[points.length] };
}

const loop = buildLoop();
export const TRACK_LENGTH = loop.length;

// Sector gates at a third and two thirds of a lap, then the line: a lap
// only counts once a car has passed both gates since the last line crossing,
// so cutting the start line backwards can never fake a lap.
const GATE_FRACTIONS = [1 / 3, 2 / 3];
export const CHECKPOINTS = GATE_FRACTIONS.map((f) => f * TRACK_LENGTH);
// Boost pads sit just after the hairpin and on the top straight.
const PAD_FRACTIONS = [0.42, 0.68, 0.93];
export const BOOST_PADS = PAD_FRACTIONS.map((f) => f * TRACK_LENGTH);

// The segment holding a wrapped distance: the last sample whose arc length
// is not past it, found by binary search over the arc table.
function segmentAt(wrapped) {
  const arc = loop.arc;
  let lo = 0;
  let hi = loop.points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (arc[mid] <= wrapped) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Pose (x, y, heading) at a distance `s` along the loop, wrapped. */
export function poseAt(s) {
  const wrapped = ((s % TRACK_LENGTH) + TRACK_LENGTH) % TRACK_LENGTH;
  const pts = loop.points;
  const arc = loop.arc;
  const i = segmentAt(wrapped);
  const j = (i + 1) % pts.length;
  const end = j === 0 ? pts.length : j;
  const span = arc[end] - arc[i];
  const t = span > 0 ? (wrapped - arc[i]) / span : 0;
  return {
    x: pts[i][0] + (pts[j][0] - pts[i][0]) * t,
    y: pts[i][1] + (pts[j][1] - pts[i][1]) * t,
    heading: loop.headings[i],
    index: i,
  };
}

function squaredGap(px, py, i) {
  const dx = loop.points[i][0] - px;
  const dy = loop.points[i][1] - py;
  return dx * dx + dy * dy;
}

/** The centreline sample nearest to (x, y), searching around a hint index. */
export function nearestSample(x, y, hint) {
  const n = loop.points.length;
  let best = ((hint % n) + n) % n;
  let bestDist = Infinity;
  for (let k = -24; k <= 24; k += 1) {
    const i = (hint + k + n * 2) % n;
    const d = squaredGap(x, y, i);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  // If the hint was stale (a respawn, a big jump), fall back to a full scan.
  if (bestDist > ROAD_HALF * ROAD_HALF * 9) {
    for (let i = 0; i < n; i += 1) {
      const d = squaredGap(x, y, i);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
  }
  return { index: best, distance: Math.sqrt(bestDist) };
}

/** Signed lateral offset of (x, y) from the centreline at sample `index`. */
export function lateralOffset(x, y, index) {
  const p = loop.points[index];
  const h = loop.headings[index];
  return -(x - p[0]) * Math.sin(h) + (y - p[1]) * Math.cos(h);
}

export function centrelinePoints() {
  return loop.points;
}

export function sampleArc(index) {
  return loop.arc[index];
}
