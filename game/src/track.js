// The circuit: a closed Catmull-Rom loop through twelve control points — a
// long top straight where the grid sits, a fast right-hander, a sweeper down
// the right side, S-curves across the bottom, a hairpin at the bottom-left
// and a climb back up the left. The loop is sampled into a centreline with an
// arc-length table, so every car can be placed on the track by one number:
// its distance along the loop.
import { ROAD_HALF } from './config.js';

// Clockwise from the start line: the top straight runs left to right, so the
// start line sits on it and the grid forms up behind it.
const CONTROL_POINTS = [
  [810, 405],
  [1890, 351],
  [2835, 405],
  [3308, 743],
  [3375, 1283],
  [2970, 1688],
  [2430, 2025],
  [1620, 2106],
  [1080, 1890],
  [608, 1553],
  [513, 1013],
  [567, 648],
];

const SAMPLES_PER_SEGMENT = 48;

// Catmull-Rom interpolation between p1 and p2, with p0 and p3 as neighbours.
function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (p2[0] - p0[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (3 * p1[0] - p0[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (p2[1] - p0[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (3 * p1[1] - p0[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

function buildCentreline() {
  const points = [];
  const n = CONTROL_POINTS.length;
  for (let i = 0; i < n; i += 1) {
    const p0 = CONTROL_POINTS[(i - 1 + n) % n];
    const p1 = CONTROL_POINTS[i];
    const p2 = CONTROL_POINTS[(i + 1) % n];
    const p3 = CONTROL_POINTS[(i + 2) % n];
    for (let s = 0; s < SAMPLES_PER_SEGMENT; s += 1) {
      points.push(catmullRom(p0, p1, p2, p3, s / SAMPLES_PER_SEGMENT));
    }
  }
  // Arc lengths and headings, so a distance along the loop maps to a pose.
  const arc = [0];
  const headings = [];
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    arc.push(arc[i] + Math.hypot(dx, dy));
    headings.push(Math.atan2(dy, dx));
  }
  return { points, arc, headings, length: arc[points.length] };
}

const centreline = buildCentreline();
export const TRACK_LENGTH = centreline.length;
// Sector gates at a third and two thirds of a lap, then the line: a lap
// only counts once a car has passed both gates since the last line crossing,
// so cutting the start line backwards can never fake a lap.
export const CHECKPOINTS = [1 / 3, 2 / 3].map((f) => f * TRACK_LENGTH);
// Boost pads sit just after the hairpin and on the top straight.
export const BOOST_PADS = [0.42, 0.68, 0.93].map((f) => f * TRACK_LENGTH);

/** Pose (x, y, heading) at a distance `s` along the loop, wrapped. */
export function poseAt(s) {
  const wrapped = ((s % TRACK_LENGTH) + TRACK_LENGTH) % TRACK_LENGTH;
  const pts = centreline.points;
  const arc = centreline.arc;
  let lo = 0;
  let hi = pts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (arc[mid] <= wrapped) lo = mid;
    else hi = mid - 1;
  }
  const i = lo;
  const j = (i + 1) % pts.length;
  const seg = arc[j === 0 ? pts.length : j] - arc[i];
  const t = seg > 0 ? (wrapped - arc[i]) / seg : 0;
  return {
    x: pts[i][0] + (pts[j][0] - pts[i][0]) * t,
    y: pts[i][1] + (pts[j][1] - pts[i][1]) * t,
    heading: centreline.headings[i],
    index: i,
  };
}

/** The centreline sample nearest to (x, y), searching around a hint index. */
export function nearestSample(x, y, hint) {
  const pts = centreline.points;
  const n = pts.length;
  let best = hint % n;
  let bestDist = Infinity;
  for (let k = -24; k <= 24; k += 1) {
    const i = (hint + k + n * 2) % n;
    const dx = pts[i][0] - x;
    const dy = pts[i][1] - y;
    const d = dx * dx + dy * dy;
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  // If the hint was stale (a respawn, a big jump), fall back to a full scan.
  if (bestDist > ROAD_HALF * ROAD_HALF * 9) {
    for (let i = 0; i < n; i += 1) {
      const dx = pts[i][0] - x;
      const dy = pts[i][1] - y;
      const d = dx * dx + dy * dy;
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
  const pts = centreline.points;
  const p = pts[index];
  const h = centreline.headings[index];
  const dx = x - p[0];
  const dy = y - p[1];
  return -dx * Math.sin(h) + dy * Math.cos(h);
}

export function centrelinePoints() {
  return centreline.points;
}

export function sampleArc(index) {
  return centreline.arc[index];
}
