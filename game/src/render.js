// The world renderer: a sunset paddock painted on one canvas. The camera
// follows the player, the track is asphalt with red-white kerbs, the infield
// holds palms, grandstands and tyre stacks, and the cars are drawn as
// distinct little grand-prix machines with number roundels.
import { ROAD_HALF, WORLD } from './config.js';
import { BOOST_PADS, CHECKPOINTS, TRACK_LENGTH, centrelinePoints, poseAt } from './track.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_COUNTDOWN = 'countdown';
export const SCREEN_PLAY = 'race';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'finished';

const SUNSET = ['#2b1055', '#7597de'];
const GRASS_A = '#3f7a3a';
const GRASS_B = '#356b31';

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawCar(ctx, car, t) {
  const wobble = car.offRoad ? Math.sin(t * 40) * 0.02 : 0;
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.heading + wobble);
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(3, 4, 21, 12, 0, 0, Math.PI * 2);
  ctx.fill();
  // Boost flame.
  if (car.boosting) {
    const flick = 14 + Math.sin(t * 55) * 6;
    ctx.fillStyle = '#ff9d00';
    ctx.beginPath();
    ctx.moveTo(-20, -6);
    ctx.lineTo(-20 - flick, 0);
    ctx.lineTo(-20, 6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffe66d';
    ctx.beginPath();
    ctx.moveTo(-20, -3.5);
    ctx.lineTo(-20 - flick * 0.6, 0);
    ctx.lineTo(-20, 3.5);
    ctx.closePath();
    ctx.fill();
  }
  // Body: nose, cockpit, rear wing — one silhouette per car, told apart by
  // colour and the number roundel on the nose.
  ctx.fillStyle = car.driver.dark;
  ctx.fillRect(-19, -8, 38, 16);
  ctx.fillStyle = car.driver.color;
  roundRect(ctx, -19, -7, 38, 14, 6);
  ctx.fill();
  ctx.fillStyle = car.driver.dark;
  ctx.fillRect(-22, -11, 5, 22);
  ctx.fillStyle = '#101018';
  roundRect(ctx, -4, -6, 12, 12, 4);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.arc(-1, 0, 3.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#111';
  ctx.font = 'bold 9px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(car.driver.number), 13, 0.5);
  // Wheels.
  ctx.fillStyle = '#0c0c10';
  ctx.fillRect(-14, -11, 8, 4);
  ctx.fillRect(-14, 7, 8, 4);
  ctx.fillRect(8, -11, 8, 4);
  ctx.fillRect(8, 7, 8, 4);
  ctx.restore();
}

export function createRenderer(canvas, random) {
  const ctx = canvas.getContext('2d');
  let viewW = 1280;
  let viewH = 720;
  let dpr = 1;

  // Seeded decorations: palms, tyre stacks, billboards and grandstands,
  // placed once so every run of the same seed looks the same.
  const decorations = buildDecorations(random);

  function buildDecorations(rnd) {
    const items = [];
    const pts = centrelinePoints();
    const taken = new Set();
    // Palms scattered in the infield and outside the loop.
    for (let i = 0; i < 90; i += 1) {
      const x = rnd.range(80, WORLD.width - 80);
      const y = rnd.range(80, WORLD.height - 80);
      let near = Infinity;
      for (let k = 0; k < pts.length; k += 12) {
        const d = Math.hypot(pts[k][0] - x, pts[k][1] - y);
        if (d < near) near = d;
      }
      if (near < 130 || near > 700) continue;
      items.push({ kind: 'palm', x, y, s: rnd.range(0.8, 1.3), rot: rnd.range(0, Math.PI * 2) });
    }
    // Tyre stacks guard the outside of the hairpin and the fast right-hander.
    for (const s of [0.18, 0.2, 0.22, 0.55, 0.57, 0.59]) {
      const p = poseAt(s * TRACK_LENGTH);
      const nx = -Math.sin(p.heading);
      const ny = Math.cos(p.heading);
      items.push({ kind: 'tyres', x: p.x + nx * (ROAD_HALF + 26), y: p.y + ny * (ROAD_HALF + 26) });
    }
    // Grandstands along the top straight and the bottom straight.
    for (const s of [0.06, 0.5, 0.74]) {
      const p = poseAt(s * TRACK_LENGTH);
      const nx = -Math.sin(p.heading);
      const ny = Math.cos(p.heading);
      items.push({ kind: 'stand', x: p.x - nx * (ROAD_HALF + 90), y: p.y - ny * (ROAD_HALF + 90), heading: p.heading });
    }
    // Billboards on the outside of the sweeper and the hairpin.
    for (const [s, text] of [[0.3, 'SUNSET GP'], [0.62, 'EMBER'], [0.88, 'TURBO']]) {
      const p = poseAt(s * TRACK_LENGTH);
      const nx = -Math.sin(p.heading);
      const ny = Math.cos(p.heading);
      items.push({ kind: 'board', x: p.x + nx * (ROAD_HALF + 60), y: p.y + ny * (ROAD_HALF + 60), heading: p.heading, text });
    }
    return items;
  }

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    viewW = canvas.clientWidth || window.innerWidth;
    viewH = canvas.clientHeight || window.innerHeight;
    canvas.width = Math.round(viewW * dpr);
    canvas.height = Math.round(viewH * dpr);
  }

  function drawSky() {
    const g = ctx.createLinearGradient(0, 0, 0, viewH);
    g.addColorStop(0, SUNSET[0]);
    g.addColorStop(1, SUNSET[1]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, viewW, viewH);
    // Low sun, fixed in the corner of the screen.
    const sx = viewW * 0.82;
    const sy = viewH * 0.2;
    const glow = ctx.createRadialGradient(sx, sy, 4, sx, sy, 190);
    glow.addColorStop(0, 'rgba(255,190,90,0.9)');
    glow.addColorStop(0.25, 'rgba(255,120,60,0.45)');
    glow.addColorStop(1, 'rgba(255,120,60,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(sx - 190, sy - 190, 380, 380);
    ctx.fillStyle = '#ffd9a0';
    ctx.beginPath();
    ctx.arc(sx, sy, 34, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawGround(cam) {
    // Grass with a soft checker of two greens, in world space. Scale first,
    // then translate: the camera transform maps a world point to
    // (p - cam) * z on screen.
    ctx.save();
    ctx.scale(cam.z, cam.z);
    ctx.translate(-cam.x, -cam.y);
    ctx.fillStyle = GRASS_A;
    ctx.fillRect(-400, -400, WORLD.width + 800, WORLD.height + 800);
    ctx.fillStyle = GRASS_B;
    const cell = 260;
    for (let gx = -400; gx < WORLD.width + 800; gx += cell) {
      for (let gy = -400; gy < WORLD.height + 800; gy += cell) {
        if (((gx + gy) / cell) % 2 === 0) ctx.fillRect(gx, gy, cell, cell);
      }
    }
    drawDecorations();
    drawTrack();
    ctx.restore();
  }

  function drawDecorations() {
    for (const d of decorations) {
      if (d.kind === 'palm') {
        ctx.save();
        ctx.translate(d.x, d.y);
        ctx.rotate(d.rot);
        ctx.strokeStyle = '#5d3a1a';
        ctx.lineWidth = 5 * d.s;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -14 * d.s);
        ctx.stroke();
        ctx.fillStyle = '#2f7d33';
        for (let i = 0; i < 6; i += 1) {
          const a = (i / 6) * Math.PI * 2;
          ctx.beginPath();
          ctx.ellipse(Math.cos(a) * 12 * d.s, -14 * d.s + Math.sin(a) * 6 * d.s, 12 * d.s, 4 * d.s, a, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      } else if (d.kind === 'tyres') {
        ctx.fillStyle = '#16161c';
        for (let i = 0; i < 3; i += 1) {
          ctx.beginPath();
          ctx.arc(d.x + (i - 1) * 16, d.y, 9, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#2c2c34';
          ctx.beginPath();
          ctx.arc(d.x + (i - 1) * 16, d.y, 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#16161c';
        }
      } else if (d.kind === 'stand') {
        ctx.save();
        ctx.translate(d.x, d.y);
        ctx.rotate(d.heading);
        ctx.fillStyle = '#3d2b4f';
        ctx.fillRect(-90, -26, 180, 52);
        ctx.fillStyle = '#ff5a1f';
        ctx.fillRect(-90, -26, 180, 8);
        ctx.fillStyle = '#f5e6c8';
        for (let r = 0; r < 3; r += 1) {
          for (let c = 0; c < 12; c += 1) {
            if ((r * 12 + c) % 3 === 0) continue;
            ctx.fillRect(-82 + c * 14, -14 + r * 12, 8, 8);
          }
        }
        ctx.restore();
      } else if (d.kind === 'board') {
        ctx.save();
        ctx.translate(d.x, d.y);
        ctx.rotate(d.heading + Math.PI / 2);
        ctx.fillStyle = '#14101c';
        ctx.fillRect(-52, -16, 104, 32);
        ctx.strokeStyle = '#ff5a1f';
        ctx.lineWidth = 3;
        ctx.strokeRect(-52, -16, 104, 32);
        ctx.fillStyle = '#ffe66d';
        ctx.font = 'bold 17px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(d.text, 0, 1);
        ctx.restore();
      }
    }
  }

  function drawTrack() {
    const pts = centrelinePoints();
    // Asphalt: a wide dark stroke, then a slightly narrower lighter one so
    // the road reads as a ribbon with a pale edge.
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#20202a';
    ctx.lineWidth = ROAD_HALF * 2 + 14;
    strokePath(pts);
    ctx.strokeStyle = '#3a3a46';
    ctx.lineWidth = ROAD_HALF * 2;
    strokePath(pts);
    // Centre dashes.
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 3;
    ctx.setLineDash([26, 30]);
    strokePath(pts);
    ctx.setLineDash([]);
    // Red-white kerbs on the outside of the two tightest corners.
    drawKerbs(0.3, 0.42);
    drawKerbs(0.72, 0.84);
    // Sector gates: pale blue lines across the road.
    for (const s of CHECKPOINTS) {
      const p = poseAt(s);
      drawGate(p, 'rgba(120,200,255,0.9)');
    }
    // Boost pads: chevrons in hot orange.
    for (const s of BOOST_PADS) {
      const p = poseAt(s);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.heading);
      ctx.fillStyle = 'rgba(255,157,0,0.9)';
      for (let i = -1; i <= 1; i += 1) {
        ctx.beginPath();
        ctx.moveTo(-16 + i * 0, -26);
        ctx.lineTo(-4, 0);
        ctx.lineTo(-16, 26);
        ctx.lineTo(-22, 26);
        ctx.lineTo(-10, 0);
        ctx.lineTo(-22, -26);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
    // Start line: a chequered band across the road at s = 0.
    const start = poseAt(0);
    ctx.save();
    ctx.translate(start.x, start.y);
    ctx.rotate(start.heading);
    for (let r = -2; r < 2; r += 1) {
      for (let c = 0; c < 8; c += 1) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#f5f5f5' : '#111';
        ctx.fillRect(r * 7, -ROAD_HALF + c * (ROAD_HALF * 2 / 8), 7, ROAD_HALF * 2 / 8);
      }
    }
    ctx.restore();
  }

  function strokePath(pts) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.stroke();
  }

  function drawKerbs(fromF, toF) {
    const pts = centrelinePoints();
    const from = Math.floor(fromF * pts.length);
    const to = Math.floor(toF * pts.length);
    for (let i = from; i < to; i += 1) {
      const p = pts[i];
      const q = pts[(i + 1) % pts.length];
      const h = Math.atan2(q[1] - p[1], q[0] - p[0]);
      const nx = -Math.sin(h);
      const ny = Math.cos(h);
      ctx.fillStyle = Math.floor(i / 4) % 2 === 0 ? '#e33' : '#f5f5f5';
      ctx.fillRect(p[0] + nx * (ROAD_HALF + 2) - 3, p[1] + ny * (ROAD_HALF + 2) - 3, 6, 6);
    }
  }

  function drawGate(p, color) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.heading);
    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, -ROAD_HALF);
    ctx.lineTo(0, ROAD_HALF);
    ctx.stroke();
    ctx.restore();
  }

  function drawSkids(skids) {
    for (const m of skids) {
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.rotate(m.heading);
      ctx.fillStyle = `rgba(20,20,20,${m.alpha * 0.55})`;
      ctx.fillRect(-14, -11, 26, 4);
      ctx.fillRect(-14, 7, 26, 4);
      ctx.restore();
    }
  }

  function drawParticles(particles) {
    for (const p of particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawSpeedLines(car) {
    if (car.speed < 420) return;
    const n = Math.floor((car.speed - 420) / 40);
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 2;
    for (let i = 0; i < n; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const r = 120 + Math.random() * 160;
      const x = car.x + Math.cos(a) * r;
      const y = car.y + Math.sin(a) * r;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(car.heading) * 34, y + Math.sin(car.heading) * 34);
      ctx.stroke();
    }
    ctx.restore();
  }

  function cameraFor(race) {
    const p = race.player;
    const z = Math.max(0.62, Math.min(0.95, 1.05 - p.speed / 1600));
    return { x: p.x - viewW / 2 / z, y: p.y - viewH / 2 / z, z };
  }

  function drawWorld(state, t) {
    resize();
    const { race, skids, particles } = state;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawSky();
    const cam = cameraFor(race);
    drawGround(cam);
    ctx.save();
    ctx.scale(cam.z, cam.z);
    ctx.translate(-cam.x, -cam.y);
    drawSkids(skids);
    drawParticles(particles);
    // Cars furthest back first, so the leader paints on top.
    const order = [...race.cars].sort((a, b) => a.s - b.s);
    for (const car of order) drawCar(ctx, car, t);
    drawSpeedLines(race.player);
    ctx.restore();
    drawMinimap(race);
  }

  function drawMinimap(race) {
    const w = 190;
    const h = 130;
    const x = viewW - w - 16;
    const y = 16;
    ctx.save();
    ctx.fillStyle = 'rgba(10,8,20,0.72)';
    roundRect(ctx, x, y, w, h, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();
    const pts = centrelinePoints();
    const sx = w / WORLD.width;
    const sy = h / WORLD.height;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 1) {
      const px = x + pts[i][0] * sx;
      const py = y + pts[i][1] * sy;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.strokeStyle = '#8a8a96';
    ctx.lineWidth = 3;
    ctx.stroke();
    for (const car of race.cars) {
      ctx.fillStyle = car.driver.color;
      ctx.beginPath();
      ctx.arc(x + car.x * sx, y + car.y * sy, car.driver.name === 'YOU' ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
      if (car.driver.name === 'YOU') {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('EMBER CIRCUIT', x + 8, y + h - 8);
    ctx.restore();
  }

  return { drawWorld, resize, get ctx() { return ctx; }, get viewW() { return viewW; }, get viewH() { return viewH; } };
}
