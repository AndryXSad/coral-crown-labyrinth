// Maze generation and route-finding for Coral Crown Labyrinth.
// A seeded recursive-backtracker carves the reef; extra loops are knocked
// through so a wrong turn is a detour, not a death sentence. Breadth-first
// search powers click-to-swim, the compass hint, par times and jellyfish.

export function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return function next() {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

export const DIRS = [
  { dx: 0, dy: -1, wall: 1, opp: 4, name: 'north' },
  { dx: 1, dy: 0, wall: 2, opp: 8, name: 'east' },
  { dx: 0, dy: 1, wall: 4, opp: 1, name: 'south' },
  { dx: -1, dy: 0, wall: 8, opp: 2, name: 'west' },
];

export function generateMaze(cols, rows, rng, loopChance) {
  const walls = new Uint8Array(cols * rows).fill(15);
  const seen = new Uint8Array(cols * rows);
  const stack = [0];
  seen[0] = 1;
  while (stack.length) {
    const cur = stack[stack.length - 1];
    const cx = cur % cols, cy = (cur / cols) | 0;
    const options = [];
    for (const d of DIRS) {
      const nx = cx + d.dx, ny = cy + d.dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      if (!seen[ny * cols + nx]) options.push({ d, n: ny * cols + nx });
    }
    if (!options.length) { stack.pop(); continue; }
    const pick = options[(rng() * options.length) | 0];
    walls[cur] &= ~pick.d.wall;
    walls[pick.n] &= ~pick.d.opp;
    seen[pick.n] = 1;
    stack.push(pick.n);
  }
  // Knock through a few extra walls: loops reward charting over guessing.
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const i = y * cols + x;
    if (x + 1 < cols && (walls[i] & 2) && rng() < loopChance) { walls[i] &= ~2; walls[i + 1] &= ~8; }
    if (y + 1 < rows && (walls[i] & 4) && rng() < loopChance) { walls[i] &= ~4; walls[i + cols] &= ~1; }
  }
  return walls;
}

export function canGo(walls, cols, x, y, dir) {
  return !(walls[y * cols + x] & dir.wall);
}

// Breadth-first distances from (sx, sy); -1 where unreachable.
export function distanceField(walls, cols, rows, sx, sy) {
  const dist = new Int32Array(cols * rows).fill(-1);
  const queue = [sy * cols + sx];
  dist[sy * cols + sx] = 0;
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head], cx = cur % cols, cy = (cur / cols) | 0;
    for (const d of DIRS) {
      if (!canGo(walls, cols, cx, cy, d)) continue;
      const n = (cy + d.dy) * cols + (cx + d.dx);
      if (dist[n] === -1) { dist[n] = dist[cur] + 1; queue.push(n); }
    }
  }
  return dist;
}

// Shortest cell path from start to goal, both inclusive; [] if none.
export function findPath(walls, cols, rows, sx, sy, gx, gy) {
  const prev = new Int32Array(cols * rows).fill(-2);
  const queue = [sy * cols + sx];
  prev[sy * cols + sx] = -1;
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head], cx = cur % cols, cy = (cur / cols) | 0;
    if (cur === gy * cols + gx) break;
    for (const d of DIRS) {
      if (!canGo(walls, cols, cx, cy, d)) continue;
      const n = (cy + d.dy) * cols + (cx + d.dx);
      if (prev[n] === -2) { prev[n] = cur; queue.push(n); }
    }
  }
  const goal = gy * cols + gx;
  if (prev[goal] === -2) return [];
  const path = [];
  for (let cur = goal; cur !== -1; cur = prev[cur]) path.push({ x: cur % cols, y: (cur / cols) | 0 });
  return path.reverse();
}

// The cell farthest (by swim distance) from the start: the golden gate.
export function farthestCell(dist, cols) {
  let best = 0;
  for (let i = 1; i < dist.length; i++) if (dist[i] > dist[best]) best = i;
  return { x: best % cols, y: (best / cols) | 0, dist: dist[best] };
}

// Spread n prize cells over dead ends and far corners, away from start/gate.
export function scatterPrizes(walls, cols, rows, dist, gate, count, rng) {
  const deadEnds = [], far = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const i = y * cols + x;
    if ((x === 0 && y === 0) || (x === gate.x && y === gate.y)) continue;
    const open = DIRS.filter((d) => canGo(walls, cols, x, y, d)).length;
    if (open === 1 && dist[i] > 6) deadEnds.push({ x, y, d: dist[i] });
    else if (dist[i] > gate.dist * 0.45) far.push({ x, y, d: dist[i] });
  }
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const pool = [...shuffle(deadEnds), ...shuffle(far)];
  const picked = [];
  for (const c of pool) {
    if (picked.length >= count) break;
    if (picked.every((p) => Math.abs(p.x - c.x) + Math.abs(p.y - c.y) >= 5)) picked.push(c);
  }
  for (const c of pool) { if (picked.length >= count) break; if (!picked.includes(c)) picked.push(c); }
  return picked.slice(0, count);
}
