// Coral Crown Labyrinth — game state, input and the run loop.
// Swim the reef maze, gather every crown pearl to unseal the golden
// gate, then escape before the tide clock runs dry. Eight depths:
// wider mazes, more pearls, faster jellyfish, stronger currents.

import { DIRS, makeRng, generateMaze, canGo, distanceField, findPath, farthestCell, scatterPrizes } from './maze.js';
import { drawBoard, drawMinimap } from './render.js';
import { sfx, setMuted, isMuted } from './audio.js';

const $ = (id) => document.getElementById(id);
const board = $('board'), bctx = board.getContext('2d');
const minimap = $('minimap'), mctx = minimap.getContext('2d');
const params = new URLSearchParams(location.search);
const shot = params.get('shot');
const baseSeed = Number(params.get('seed') || (Date.now() % 100000));

const DEPTHS = [
  { cols: 15, rows: 12, pearls: 3, jellies: 1, currents: 2, jellySpeed: 0.55 },
  { cols: 17, rows: 13, pearls: 3, jellies: 2, currents: 3, jellySpeed: 0.65 },
  { cols: 19, rows: 14, pearls: 4, jellies: 2, currents: 4, jellySpeed: 0.75 },
  { cols: 21, rows: 15, pearls: 4, jellies: 3, currents: 5, jellySpeed: 0.85 },
  { cols: 23, rows: 16, pearls: 5, jellies: 3, currents: 6, jellySpeed: 0.95 },
  { cols: 25, rows: 17, pearls: 5, jellies: 4, currents: 7, jellySpeed: 1.05 },
  { cols: 27, rows: 18, pearls: 6, jellies: 5, currents: 8, jellySpeed: 1.15 },
  { cols: 29, rows: 19, pearls: 6, jellies: 6, currents: 10, jellySpeed: 1.3 },
];

const game = {
  depth: 0, state: 'title', cols: 0, rows: 0, walls: null, explored: null,
  pearls: [], gate: { x: 0, y: 0 }, gateOpen: false, currents: [], jellies: [],
  player: { x: 0, y: 0, px: 0, py: 0, facing: 0, dashing: false },
  steps: 0, score: 0, totalScore: 0, timeLeft: 0, timeTotal: 0, par: 0,
  hintPath: null, hintUntil: 0, trail: [], checkpoint: { x: 0, y: 0 },
  route: [], keys: new Set(), lastTickSecond: -1, view: { cell: 30, ox: 0, oy: 0 }, currentRest: {},
};

function say(text) { $('message').textContent = text; }

function setupDepth(depth, seed) {
  const spec = DEPTHS[depth];
  const rng = makeRng(seed * 7919 + depth * 104729 + 13);
  game.depth = depth;
  game.cols = spec.cols; game.rows = spec.rows;
  game.walls = generateMaze(spec.cols, spec.rows, rng, 0.09);
  const dist = distanceField(game.walls, spec.cols, spec.rows, 0, 0);
  game.gate = farthestCell(dist, spec.cols);
  game.pearls = scatterPrizes(game.walls, spec.cols, spec.rows, dist, game.gate, spec.pearls, rng)
    .map((p) => ({ ...p, taken: false }));
  game.gateOpen = false;
  game.explored = new Uint8Array(spec.cols * spec.rows);
  game.player = { x: 0, y: 0, px: 0, py: 0, facing: 0, dashing: false };
  game.checkpoint = { x: 0, y: 0 };
  game.steps = 0; game.score = 0; game.route = []; game.hintPath = null; game.currentRest = {};
  game.trail = [{ x: 0, y: 0 }];
  // Par: swim to every pearl then the gate, greedily, at a brisk pace.
  let at = { x: 0, y: 0 }, parCells = 0;
  const left = [...game.pearls];
  while (left.length) {
    let best = 0, bestD = Infinity;
    left.forEach((p, i) => {
      const d = findPath(game.walls, spec.cols, spec.rows, at.x, at.y, p.x, p.y).length;
      if (d < bestD) { bestD = d; best = i; }
    });
    parCells += bestD; at = left.splice(best, 1)[0];
  }
  parCells += findPath(game.walls, spec.cols, spec.rows, at.x, at.y, game.gate.x, game.gate.y).length;
  game.par = parCells;
  game.timeTotal = Math.round(parCells * 0.62 + 26);
  game.timeLeft = game.timeTotal;
  // Currents on open corridors away from the start.
  game.currents = [];
  let guard = 0;
  while (game.currents.length < spec.currents && guard++ < 400) {
    const x = 2 + ((rng() * (spec.cols - 4)) | 0), y = 2 + ((rng() * (spec.rows - 4)) | 0);
    const open = DIRS.filter((d) => canGo(game.walls, spec.cols, x, y, d));
    if (open.length < 2) continue;
    if (game.currents.some((c) => c.x === x && c.y === y)) continue;
    if (game.pearls.some((p) => p.x === x && p.y === y)) continue;
    const d = open[(rng() * open.length) | 0];
    game.currents.push({ x, y, dx: d.dx, dy: d.dy });
  }
  // Jellyfish patrol between two far cells, drifting along real routes.
  game.jellies = [];
  for (let i = 0; i < spec.jellies; i++) {
    const farCells = [];
    for (let k = 0; k < dist.length; k++) if (dist[k] > game.gate.dist * (0.35 + rng() * 0.4)) farCells.push(k);
    const start = farCells[(rng() * farCells.length) | 0] || dist.length - 1;
    const sx = start % spec.cols, sy = (start / spec.cols) | 0;
    const target = game.pearls[i % game.pearls.length] || game.gate;
    game.jellies.push({
      x: sx, y: sy, px: sx, py: sy, phase: rng() * 6.28,
      route: findPath(game.walls, spec.cols, spec.rows, sx, sy, target.x, target.y),
      leg: 0, speed: spec.jellySpeed * (0.85 + rng() * 0.3), home: { x: sx, y: sy }, goal: { x: target.x, y: target.y },
    });
  }
  explore();
  updateHud();
}

function explore() {
  const { cols, rows } = game;
  const radius = 2;
  for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
    const x = game.player.x + dx, y = game.player.y + dy;
    if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
    if (Math.abs(dx) + Math.abs(dy) <= radius + 1) game.explored[y * cols + x] = 1;
  }
}

function chartedPercent() {
  let n = 0;
  for (const v of game.explored) n += v;
  return Math.round((n / game.explored.length) * 100);
}

function formatClock(seconds) {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60), rest = s - m * 60;
  return `${String(m).padStart(2, '0')}:${rest.toFixed(1).padStart(4, '0')}`;
}

function updateHud() {
  $('depthNow').textContent = `${game.depth + 1} / 8`;
  $('clock').textContent = formatClock(game.timeLeft);
  $('clock').className = game.timeLeft <= 12 && game.state === 'playing' ? 'low' : '';
  $('tideFill').style.width = `${Math.max(0, Math.min(100, (game.timeLeft / game.timeTotal) * 100))}%`;
  $('statSteps').textContent = game.steps;
  $('statScore').textContent = game.totalScore + game.score;
  const got = game.pearls.filter((p) => p.taken).length;
  $('statPearls').textContent = `${got} / ${game.pearls.length}`;
  $('statChart').textContent = `${chartedPercent()}%`;
  $('qPearls').className = got === game.pearls.length ? 'done' : '';
  $('qGate').className = game.gateOpen ? 'done' : '';
}

function overlay(html) {
  const el = $('overlay');
  if (!html) { el.className = ''; el.innerHTML = ''; return; }
  el.innerHTML = `<div class="card">${html}</div>`;
  el.className = 'show';
}

function startRun() {
  game.totalScore = 0;
  setupDepth(0, baseSeed + ((Math.random() * 997) | 0));
  game.state = 'playing';
  overlay(null);
  say('Gather the crown pearls, then escape through the golden gate.');
  sfx.click();
}

function nextDepth() {
  if (game.depth >= DEPTHS.length - 1) {
    game.state = 'won';
    overlay(`<h2>♛ CROWN RECLAIMED</h2><div class="stars">★★★</div>
      <p>You charted all eight depths of the Coral Crown Labyrinth.</p>
      <p>Final score <strong>${game.totalScore}</strong> · charted ${chartedPercent()}% of the last reef.</p>
      <button onclick="document.getElementById('btnStart').click()">Dive again</button>`);
    sfx.win();
    return;
  }
  setupDepth(game.depth + 1, baseSeed + ((Math.random() * 997) | 0));
  game.state = 'playing';
  overlay(null);
  say(`Depth ${game.depth + 1}: wider reef, more pearls, faster jellyfish.`);
}

function finishDepth() {
  const timeBonus = Math.round(game.timeLeft) * 12;
  const chartBonus = chartedPercent() * 3;
  const efficiency = Math.max(0, game.par * 2 - game.steps) * 4;
  const gained = game.score + timeBonus + chartBonus + efficiency;
  game.totalScore += gained;
  game.score = 0;
  const stars = game.timeLeft > game.timeTotal * 0.34 ? 3 : game.timeLeft > game.timeTotal * 0.15 ? 2 : 1;
  game.state = 'cleared';
  overlay(`<h2>DEPTH ${game.depth + 1} CHARTED</h2>
    <div class="stars">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</div>
    <p>Escaped with <strong>${formatClock(game.timeLeft)}</strong> of tide to spare, in <strong>${game.steps} steps</strong> (par route ${game.par}).</p>
    <p>Pearls &amp; swim ${gained - timeBonus - chartBonus - efficiency} · time bonus ${timeBonus} · chart ${chartBonus} · clean route ${efficiency}</p>
    <p>Running score <strong>${game.totalScore}</strong></p>
    <button id="btnNext">${game.depth >= 7 ? 'Claim the crown' : `Descend to depth ${game.depth + 2}`} →</button>`);
  $('btnNext').addEventListener('click', nextDepth);
  sfx.win();
  updateHud();
}

function loseRun() {
  game.state = 'lost';
  overlay(`<h2>THE TIDE TOOK YOU</h2>
    <p>Depth ${game.depth + 1} kept its secret: ${game.pearls.filter((p) => p.taken).length} of ${game.pearls.length} pearls gathered, ${chartedPercent()}% charted, ${game.steps} steps swum.</p>
    <p>Use the compass hint (H) and click-to-swim to chart a cleaner course.</p>
    <button onclick="document.getElementById('btnStart').click()">Try the reef again</button>`);
  sfx.lose();
}

function tryMove(dir, dash) {
  const p = game.player;
  if (!canGo(game.walls, game.cols, p.x, p.y, dir)) { sfx.bump(); game.route = []; return false; }
  p.x += dir.dx; p.y += dir.dy;
  p.facing = Math.atan2(dir.dy, dir.dx);
  game.steps++;
  game.trail.push({ x: p.x, y: p.y });
  if (game.trail.length > 220) game.trail.shift();
  explore();
  sfx.step();
  // A current shoves you one more cell downstream.
  const current = game.currents.find((c) => c.x === p.x && c.y === p.y);
  // A current rests after shoving you, so no corridor can trap you in a loop.
  if (current && game.steps - (game.currentRest[`${p.x},${p.y}`] ?? -99) > 12) {
    game.currentRest[`${p.x},${p.y}`] = game.steps;
    const d = DIRS.find((dd) => dd.dx === current.dx && dd.dy === current.dy);
    if (d && canGo(game.walls, game.cols, p.x, p.y, d)) {
      p.x += d.dx; p.y += d.dy; game.steps++;
      game.trail.push({ x: p.x, y: p.y });
      explore(); sfx.current();
      say('A reef current swept you downstream!');
    }
  }
  const pearl = game.pearls.find((q) => !q.taken && q.x === p.x && q.y === p.y);
  if (pearl) {
    pearl.taken = true;
    game.checkpoint = { x: p.x, y: p.y };
    const got = game.pearls.filter((q) => q.taken).length;
    game.score += 250;
    game.timeLeft += 6;
    sfx.pearl(got - 1);
    if (got === game.pearls.length) {
      game.gateOpen = true;
      sfx.gateOpen();
      say('Every pearl gathered — the golden gate is open. Swim for the crown!');
    } else {
      say(`Crown pearl ${got} of ${game.pearls.length} (+6s tide). The chart remembers this spot.`);
    }
  }
  if (p.x === game.gate.x && p.y === game.gate.y) {
    if (game.gateOpen) { finishDepth(); return true; }
    say(`The golden gate is sealed: ${game.pearls.filter((q) => !q.taken).length} pearl(s) still hidden in the reef.`);
    sfx.bump();
  }
  updateHud();
  return true;
}

function sting(jelly) {
  game.timeLeft = Math.max(0, game.timeLeft - 6);
  game.score = Math.max(0, game.score - 120);
  game.player.x = game.checkpoint.x; game.player.y = game.checkpoint.y;
  game.player.px = game.checkpoint.x; game.player.py = game.checkpoint.y;
  game.route = [];
  jelly.route = findPath(game.walls, game.cols, game.rows, jelly.x, jelly.y, jelly.home.x, jelly.home.y);
  jelly.leg = 0;
  explore();
  sfx.sting();
  say('Stung! −6 seconds, and the current carried you back to your last pearl.');
  updateHud();
}

function compassHint() {
  if (game.state !== 'playing') return;
  const target = game.gateOpen ? game.gate
    : game.pearls.filter((p) => !p.taken)
        .sort((a, b) => findPath(game.walls, game.cols, game.rows, game.player.x, game.player.y, a.x, a.y).length
                      - findPath(game.walls, game.cols, game.rows, game.player.x, game.player.y, b.x, b.y).length)[0];
  if (!target) return;
  game.hintPath = findPath(game.walls, game.cols, game.rows, game.player.x, game.player.y, target.x, target.y);
  game.hintUntil = performance.now() + 4200;
  game.timeLeft = Math.max(0, game.timeLeft - 3);
  sfx.hint();
  say(`The compass needle settles: golden dots mark the course (${game.hintPath.length - 1} cells, −3s).`);
  updateHud();
}

const KEYMAP = {
  ArrowUp: DIRS[0], KeyW: DIRS[0], ArrowRight: DIRS[1], KeyD: DIRS[1],
  ArrowDown: DIRS[2], KeyS: DIRS[2], ArrowLeft: DIRS[3], KeyA: DIRS[3],
};
let moveCooldown = 0;

window.addEventListener('keydown', (e) => {
  if (KEYMAP[e.code]) {
    e.preventDefault();
    game.keys.add(e.code);
    if (game.state === 'title') startRun();
  }
  if (e.code === 'KeyH') compassHint();
  if (e.code === 'KeyP') togglePause();
  if (e.code === 'KeyR') startRun();
  if (e.code === 'KeyM') toggleSound();
  if (e.code === 'Space' || e.code === 'Enter') {
    if (game.state === 'title' || game.state === 'lost' || game.state === 'won') startRun();
    else if (game.state === 'cleared') nextDepth();
  }
});
window.addEventListener('keyup', (e) => game.keys.delete(e.code));

board.addEventListener('pointerdown', (e) => {
  if (game.state === 'title') { startRun(); return; }
  if (game.state !== 'playing') return;
  const rect = board.getBoundingClientRect();
  const mx = (e.clientX - rect.left) * (board.width / rect.width);
  const my = (e.clientY - rect.top) * (board.height / rect.height);
  const { cell, ox, oy } = game.view;
  const gx = Math.floor((mx - ox) / cell), gy = Math.floor((my - oy) / cell);
  if (gx < 0 || gy < 0 || gx >= game.cols || gy >= game.rows) return;
  const path = findPath(game.walls, game.cols, game.rows, game.player.x, game.player.y, gx, gy);
  if (path.length > 1) {
    game.route = path.slice(1);
    say(`Course charted: ${game.route.length} cells. Any arrow key takes the helm back.`);
    sfx.click();
  }
});

// Touch: swipe to swim.
let touchStart = null;
board.addEventListener('touchstart', (e) => { touchStart = e.touches[0]; }, { passive: true });
board.addEventListener('touchend', (e) => {
  if (!touchStart || game.state !== 'playing') return;
  const t = e.changedTouches[0];
  const dx = t.clientX - touchStart.clientX, dy = t.clientY - touchStart.clientY;
  if (Math.hypot(dx, dy) < 24) return;
  const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? DIRS[1] : DIRS[3]) : (dy > 0 ? DIRS[2] : DIRS[0]);
  game.route = [];
  tryMove(dir, false);
  touchStart = null;
}, { passive: true });

function togglePause() {
  if (game.state === 'playing') {
    game.state = 'paused';
    overlay('<h2>PAUSED</h2><p>The tide waits for no diver — except now. Press P to swim on.</p>');
  } else if (game.state === 'paused') {
    game.state = 'playing';
    overlay(null);
  }
}
function toggleSound() {
  setMuted(!isMuted());
  say(isMuted() ? 'Sound off. The reef goes quiet.' : 'Sound on.');
}

$('btnStart').addEventListener('click', startRun);
$('btnHint').addEventListener('click', compassHint);
$('btnPause').addEventListener('click', togglePause);
$('btnRestart').addEventListener('click', startRun);
$('btnSound').addEventListener('click', toggleSound);

function stepJellies(dt) {
  for (const j of game.jellies) {
    if (!j.route || j.leg >= j.route.length - 1) {
      const goal = (j.x === j.home.x && j.y === j.home.y) ? j.goal : j.home;
      j.route = findPath(game.walls, game.cols, game.rows, j.x, j.y, goal.x, goal.y);
      j.leg = 0;
      if (j.route.length < 2) continue;
    }
    const next = j.route[j.leg + 1];
    const dx = next.x - j.px, dy = next.y - j.py;
    const dist = Math.hypot(dx, dy);
    const move = j.speed * dt;
    if (dist <= move) { j.px = next.x; j.py = next.y; j.x = next.x; j.y = next.y; j.leg++; }
    else { j.px += (dx / dist) * move; j.py += (dy / dist) * move; }
    if (Math.round(j.px) === game.player.x && Math.round(j.py) === game.player.y
        && Math.hypot(j.px - game.player.px, j.py - game.player.py) < 0.55) {
      sting(j);
    }
  }
}

let lastFrame = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  const t = now / 1000;

  if (game.state === 'playing') {
    game.timeLeft -= dt;
    const whole = Math.ceil(game.timeLeft);
    if (whole <= 10 && whole !== game.lastTickSecond && whole > 0) { game.lastTickSecond = whole; sfx.tick(); }
    if (game.timeLeft <= 0) { game.timeLeft = 0; loseRun(); }

    moveCooldown -= dt;
    const dashing = game.keys.has('ShiftLeft') || game.keys.has('ShiftRight');
    game.player.dashing = dashing;
    if (moveCooldown <= 0) {
      let moved = false;
      for (const code of game.keys) {
        if (KEYMAP[code]) { game.route = []; moved = tryMove(KEYMAP[code], dashing); break; }
      }
      if (!moved && game.route.length) {
        const next = game.route[0];
        const dir = DIRS.find((d) => game.player.x + d.dx === next.x && game.player.y + d.dy === next.y);
        if (dir && tryMove(dir, false)) game.route.shift();
        else game.route = [];
        moved = true;
      }
      if (moved) moveCooldown = dashing ? 0.085 : 0.145;
    }
    stepJellies(dt);
    if (game.hintPath && now > game.hintUntil) game.hintPath = null;
    updateHud();
  }

  // Smooth-swim the diver toward its cell.
  const p = game.player;
  p.px += (p.x - p.px) * Math.min(1, dt * 14);
  p.py += (p.y - p.py) * Math.min(1, dt * 14);
  if (Math.abs(p.x - p.px) < 0.01) p.px = p.x;
  if (Math.abs(p.y - p.py) < 0.01) p.py = p.y;

  drawBoard(bctx, game, t);
  drawMinimap(mctx, game);
  requestAnimationFrame(frame);
}

// Deterministic poses for screenshots: ?shot=start|play|deep|end&seed=N
function poseForShot() {
  if (!shot) {
    setupDepth(0, baseSeed);
    overlay(`<h2>♛ CORAL CROWN</h2>
      <p>Eight depths of drowned reef. Gather every <strong>crown pearl</strong> to unseal the <strong>golden gate</strong>, chart the maze as you swim, and escape before the tide clock runs dry.</p>
      <p>Arrows / WASD swim · click charts a course · Shift dashes · H compass · jellyfish sting, currents shove.</p>
      <button onclick="document.getElementById('btnStart').click()">▶ Start the run</button>`);
    return;
  }
  const depth = shot === 'deep' ? 4 : shot === 'end' ? 2 : 1;
  setupDepth(depth, baseSeed);
  game.state = 'playing';
  // Swim a real route part-way: collect pearls, chart the reef, keep score.
  const targets = shot === 'end' ? [...game.pearls, game.gate] : game.pearls.slice(0, shot === 'start' ? 1 : 2);
  for (const target of targets) {
    // Recompute each step: currents can shove the diver off the course.
    for (let guard = 0; guard < 600 && game.state === 'playing'; guard++) {
      if (game.player.x === target.x && game.player.y === target.y) break;
      const path = findPath(game.walls, game.cols, game.rows, game.player.x, game.player.y, target.x, target.y);
      if (path.length < 2) break;
      const dir = DIRS.find((d) => game.player.x + d.dx === path[1].x && game.player.y + d.dy === path[1].y);
      if (!dir || !tryMove(dir, false)) break;
    }
    if (game.state !== 'playing') break;
  }
  if (shot === 'play' || shot === 'deep') {
    game.timeLeft = game.timeTotal * 0.58;
    compassHint();
    game.timeLeft = game.timeTotal * 0.58;
    say('Two pearls gathered, gate still sealed — the compass marks the next course.');
  }
  if (shot === 'start') { game.timeLeft = game.timeTotal * 0.86; }
  game.player.px = game.player.x; game.player.py = game.player.y;
  updateHud();
}

poseForShot();
requestAnimationFrame(frame);
