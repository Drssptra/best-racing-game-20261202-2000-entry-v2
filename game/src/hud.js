// The HUD: everything the driver needs, off the road. Top-left is the
// position and the lap; bottom-left is the speed and the boost meter;
// bottom-right is the position tower with live gaps; the top-centre flashes
// lap and sector times; the feed narrates the race on the left.
import { LAPS } from './config.js';
import { formatGap, formatTime, gapsToLeader, gapToAhead } from './race.js';
import { SCREEN_COUNTDOWN, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

function panel(ctx, x, y, w, h) {
  ctx.fillStyle = 'rgba(10,8,20,0.72)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function label(ctx, text, x, y, size, color, align = 'left') {
  ctx.fillStyle = color;
  ctx.font = `bold ${size}px sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, x, y);
}

export function createHud(renderer) {
  const buttons = { start: null, again: null };

  function draw(race, screen, muted) {
    const W = renderer.viewW;
    const H = renderer.viewH;
    const ctx = renderer.ctx;
    if (!ctx) return;
    buttons.start = null;
    buttons.again = null;
    if (screen === SCREEN_TITLE) {
      drawTitle(race, W, H, ctx);
    } else if (screen === SCREEN_COUNTDOWN) {
      drawRaceHud(race, W, H, ctx, screen);
      drawCountdown(race, W, H, ctx);
    } else if (screen === SCREEN_PLAY) {
      drawRaceHud(race, W, H, ctx, screen);
    } else if (screen === SCREEN_PAUSED) {
      drawRaceHud(race, W, H, ctx, screen);
      drawPaused(W, H, ctx);
    } else if (screen === SCREEN_OVER) {
      drawRaceHud(race, W, H, ctx, screen);
      drawResults(race, W, H, ctx);
    }
    // Mute state, always at the bottom centre, clear of every panel.
    label(ctx, muted ? 'M — SOUND OFF' : 'M — SOUND ON', W / 2, H - 14, 11, 'rgba(255,255,255,0.55)', 'center');
  }

  function drawRaceHud(race, W, H, ctx, screen) {
    const p = race.player;
    // Top-left: position, lap, race clock.
    panel(ctx, 16, 16, 218, 96);
    label(ctx, `P${race.position}`, 30, 58, 40, '#ff5a1f');
    label(ctx, `/ 6`, 96, 58, 20, 'rgba(255,255,255,0.75)');
    label(ctx, `LAP ${Math.min(p.lap, LAPS)} / ${LAPS}`, 30, 86, 17, '#fff');
    label(ctx, formatTime(Math.round(race.time * 1000)), 30, 104, 15, '#ffe66d');
    const gap = gapToAhead(race);
    label(ctx, race.position === 1 ? 'LEADER' : `GAP +${gap.toFixed(1)}s`, 150, 58, 14, 'rgba(255,255,255,0.8)', 'left');
    // Top-centre: lap flash / sector flash / final lap banner.
    if (race.lapFlash > 0) {
      ctx.globalAlpha = race.lapFlash;
      label(ctx, p.lap > LAPS ? 'FINISH!' : `LAP ${Math.min(p.lap, LAPS)}`, W / 2, 74, 34, '#ffe66d', 'center');
      ctx.globalAlpha = 1;
    } else if (race.sectorFlash > 0) {
      ctx.globalAlpha = race.sectorFlash;
      label(ctx, `SECTOR ${formatTime(race.lastSectorMs)}`, W / 2, 74, 26, '#7dd3fc', 'center');
      ctx.globalAlpha = 1;
    } else if (p.lap === LAPS && screen === SCREEN_PLAY) {
      label(ctx, 'FINAL LAP', W / 2, 74, 26, '#ff5a1f', 'center');
    }
    // Bottom-left: speed, boost meter, best lap.
    panel(ctx, 16, H - 118, 250, 102);
    const kmh = Math.round(p.speed * 0.62);
    label(ctx, String(kmh), 30, H - 46, 46, '#fff');
    label(ctx, 'km/h', 108, H - 46, 15, 'rgba(255,255,255,0.7)');
    label(ctx, p.boosting ? 'BOOST!' : p.offRoad ? 'OFF TRACK' : p.drifting ? 'DRIFT!' : 'EMBER CIRCUIT', 30, H - 24, 13, p.boosting ? '#ff9d00' : 'rgba(255,255,255,0.65)');
    // Boost bar.
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath();
    ctx.roundRect(150, H - 100, 100, 12, 6);
    ctx.fill();
    ctx.fillStyle = p.boost > 25 ? '#ff9d00' : '#e33';
    ctx.beginPath();
    ctx.roundRect(150, H - 100, 100 * (p.boost / 100), 12, 6);
    ctx.fill();
    label(ctx, 'BOOST  [SPACE]', 150, H - 76, 11, 'rgba(255,255,255,0.8)');
    label(ctx, `BEST LAP ${formatTime(race.bestLapMs)}`, 30, H - 96, 12, '#ffe66d');
    // Bottom-right: position tower with gaps to the leader.
    const rows = gapsToLeader(race);
    const tw = 210;
    const th = 34 + rows.length * 24;
    panel(ctx, W - tw - 16, H - th - 16, tw, th);
    label(ctx, 'POSITIONS', W - tw - 2, H - th + 6, 12, 'rgba(255,255,255,0.65)', 'left');
    rows.forEach((row, i) => {
      const y = H - th + 34 + i * 24;
      label(ctx, `P${i + 1}`, W - tw - 2, y, 13, row.car.driver.color);
      label(ctx, row.car.driver.name, W - tw + 34, y, 13, row.car.driver.name === 'YOU' ? '#fff' : 'rgba(255,255,255,0.85)');
      const gapText = i === 0 ? 'LEADER' : row.done ? formatTime(Math.round(row.gap * 1000)) : formatGap(row.gap);
      label(ctx, gapText, W - 30, y, 12, 'rgba(255,255,255,0.75)', 'right');
    });
    // Race feed, left edge above the speed panel.
    race.feed.forEach((item, i) => {
      ctx.globalAlpha = Math.max(0.25, 1 - i * 0.2);
      label(ctx, item.text, 16, H - 140 - i * 20, 13, '#fff');
    });
    ctx.globalAlpha = 1;
    // Last lap times, under the position tower's left side.
    const laps = p.lapTimes;
    if (laps.length > 0) {
      label(ctx, `LAP TIMES  ${laps.map((t) => formatTime(t)).join('  ·  ')}`, 16, 132, 12, 'rgba(255,255,255,0.75)');
    }
  }

  function drawCountdown(race, W, H, ctx) {
    const n = Math.ceil(race.countdown);
    const cx = W / 2;
    const cy = H / 2 - 40;
    for (let i = 0; i < 3; i += 1) {
      const lit = 3 - i <= n;
      ctx.fillStyle = lit ? '#ff3b30' : 'rgba(255,255,255,0.18)';
      ctx.beginPath();
      ctx.arc(cx + (i - 1) * 64, cy, 24, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.4)';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    label(ctx, n > 0 ? String(n) : 'GO!', cx, cy + 84, 44, '#fff', 'center');
  }

  function drawTitle(race, W, H, ctx) {
    // A dim veil over the grid so the panel reads.
    ctx.fillStyle = 'rgba(12,6,24,0.55)';
    ctx.fillRect(0, 0, W, H);
    const cx = W / 2;
    label(ctx, 'SUNSET GRAND PRIX', cx, H / 2 - 132, 20, '#ffb020', 'center');
    label(ctx, 'EMBER CIRCUIT', cx, H / 2 - 78, 58, '#fff', 'center');
    label(ctx, '3 laps · 6 cars · boost pads · best lap saves', cx, H / 2 - 44, 16, 'rgba(255,255,255,0.85)', 'center');
    // The grid, with the rivals named and coloured.
    const gridW = 560;
    panel(ctx, cx - gridW / 2, H / 2 - 22, gridW, 118);
    label(ctx, 'THE GRID', cx - gridW / 2 + 16, H / 2 + 4, 13, 'rgba(255,255,255,0.65)');
    race.grid.forEach((name, i) => {
      const driver = race.cars.find((c) => c.driver.name === name).driver;
      const x = cx - gridW / 2 + 16 + (i % 3) * 186;
      const y = H / 2 + 30 + Math.floor(i / 3) * 34;
      ctx.fillStyle = driver.color;
      ctx.beginPath();
      ctx.arc(x + 8, y - 4, 8, 0, Math.PI * 2);
      ctx.fill();
      label(ctx, `P${i + 1}  ${name}  #${driver.number}`, x + 22, y, 14, '#fff');
    });
    // Best lap, if one is saved.
    if (race.bestLapMs > 0) {
      label(ctx, `BEST LAP ${formatTime(race.bestLapMs)}   ·   BEST RACE ${formatTime(race.bestRaceMs)}`, cx, H / 2 + 116, 14, '#ffe66d', 'center');
    }
    // Start button.
    const bw = 260;
    const bh = 54;
    const bx = cx - bw / 2;
    const by = H / 2 + 132;
    ctx.fillStyle = '#ff5a1f';
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 12);
    ctx.fill();
    label(ctx, 'START RACE', cx, by + 36, 22, '#fff', 'center');
    buttons.start = { x: bx, y: by, w: bw, h: bh };
    label(ctx, 'Arrows / WASD drive · Space boost · P pause · R restart · M mute', cx, by + 84, 13, 'rgba(255,255,255,0.75)', 'center');
  }

  function drawPaused(W, H, ctx) {
    ctx.fillStyle = 'rgba(12,6,24,0.6)';
    ctx.fillRect(0, 0, W, H);
    label(ctx, 'PAUSED', W / 2, H / 2 - 8, 46, '#fff', 'center');
    label(ctx, 'P or Space to resume · R to restart', W / 2, H / 2 + 28, 15, 'rgba(255,255,255,0.8)', 'center');
  }

  function drawResults(race, W, H, ctx) {
    ctx.fillStyle = 'rgba(12,6,24,0.62)';
    ctx.fillRect(0, 0, W, H);
    const cx = W / 2;
    const p = race.player;
    const won = race.position === 1;
    label(ctx, won ? 'YOU WIN THE SUNSET GP!' : `FINISH — P${race.position}`, cx, H / 2 - 168, 40, won ? '#ffe66d' : '#fff', 'center');
    if (race.newBestLap || race.newBestRace) {
      label(ctx, `${race.newBestLap ? 'NEW BEST LAP ' + formatTime(race.bestLapMs) : ''}${race.newBestLap && race.newBestRace ? '  ·  ' : ''}${race.newBestRace ? 'NEW BEST RACE ' + formatTime(race.bestRaceMs) : ''}`, cx, H / 2 - 136, 15, '#ffe66d', 'center');
    }
    // Results table.
    const tw = 520;
    const th = 56 + race.order.length * 30;
    panel(ctx, cx - tw / 2, H / 2 - 116, tw, th);
    label(ctx, 'RESULTS — EMBER CIRCUIT, 3 LAPS', cx - tw / 2 + 18, H / 2 - 88, 13, 'rgba(255,255,255,0.65)');
    race.order.forEach((car, i) => {
      const y = H / 2 - 62 + i * 30;
      label(ctx, `P${i + 1}`, cx - tw / 2 + 18, y, 15, car.driver.color);
      label(ctx, car.driver.name, cx - tw / 2 + 62, y, 15, car.driver.name === 'YOU' ? '#fff' : 'rgba(255,255,255,0.9)');
      label(ctx, `#${car.driver.number}`, cx - tw / 2 + 150, y, 13, 'rgba(255,255,255,0.6)');
      const time = car.finished ? formatTime(Math.round(car.finishTime * 1000)) : 'DNF';
      label(ctx, time, cx + tw / 2 - 18, y, 14, '#ffe66d', 'right');
    });
    // Player lap times.
    label(ctx, `YOUR LAPS  ${p.lapTimes.map((t) => formatTime(t)).join('  ·  ')}`, cx, H / 2 - 116 + th + 26, 14, 'rgba(255,255,255,0.85)', 'center');
    const bw = 260;
    const bh = 54;
    const bx = cx - bw / 2;
    const by = H / 2 - 116 + th + 52;
    ctx.fillStyle = '#ff5a1f';
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 12);
    ctx.fill();
    label(ctx, 'RACE AGAIN', cx, by + 36, 22, '#fff', 'center');
    buttons.again = { x: bx, y: by, w: bw, h: bh };
    label(ctx, 'Space or click to race again · R to restart', cx, by + 82, 13, 'rgba(255,255,255,0.75)', 'center');
  }

  return { draw, buttons };
}
