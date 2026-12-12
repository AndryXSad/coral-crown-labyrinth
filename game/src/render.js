// Canvas painting for Coral Crown Labyrinth: the reef board and the
// fog-of-war chart. Corridors are sandy channels between coral walls;
// cells you have swum near are charted bright, the rest stays in deep
// blue shadow until the minimap fills in behind you.

import { DIRS, canGo } from './maze.js';

const WALL = '#e4572e';
const WALL_DARK = '#b23a1d';
const WALL_TOP = '#ff8c5a';
const SAND = '#f2d492';
const SAND_DIM = '#8a7a52';
const DEEP = '#06303f';

function cellShade(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function drawCoral(ctx, px, py, w, h, seed) {
  ctx.fillStyle = WALL;
  ctx.fillRect(px, py, w, h);
  ctx.fillStyle = WALL_TOP;
  ctx.fillRect(px, py, w, Math.min(5, h));
  ctx.fillStyle = WALL_DARK;
  ctx.fillRect(px, py + h - Math.min(5, h), w, Math.min(5, h));
  // Coral knobs and anemone dots, fixed per cell so the reef is stable.
  const dots = 3;
  for (let i = 0; i < dots; i++) {
    const fx = cellShade(seed + i * 7, seed * 3 + i);
    const fy = cellShade(seed * 5 + i, seed + i * 11);
    ctx.fillStyle = i === 0 ? '#ffb4a2' : '#ffd6ba';
    ctx.beginPath();
    ctx.arc(px + 4 + fx * (w - 8), py + 4 + fy * (h - 8), 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawPearl(ctx, cx, cy, r, t) {
  const glow = ctx.createRadialGradient(cx, cy, 1, cx, cy, r * 2.6);
  glow.addColorStop(0, 'rgba(255,255,240,0.95)');
  glow.addColorStop(0.35, 'rgba(255,230,180,0.45)');
  glow.addColorStop(1, 'rgba(255,230,180,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(cx, cy, r * 2.6, 0, Math.PI * 2); ctx.fill();
  const body = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, 1, cx, cy, r);
  body.addColorStop(0, '#ffffff');
  body.addColorStop(0.6, '#ffe9ec');
  body.addColorStop(1, '#e8b4c8');
  ctx.fillStyle = body;
  ctx.beginPath(); ctx.arc(cx, cy + Math.sin(t * 2.4 + cx) * 1.6, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#c98aa6'; ctx.lineWidth = 1; ctx.stroke();
}

function drawGate(ctx, px, py, cell, open, t) {
  const cx = px + cell / 2, cy = py + cell / 2;
  const pulse = 0.75 + Math.sin(t * 3) * 0.25;
  const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, cell * 1.15);
  glow.addColorStop(0, open ? `rgba(255,209,102,${0.85 * pulse})` : 'rgba(255,183,3,0.28)');
  glow.addColorStop(1, 'rgba(255,183,3,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(px - cell / 2, py - cell / 2, cell * 2, cell * 2);
  // Twin golden pillars and an arch: the way out, unmistakable.
  ctx.fillStyle = open ? '#ffd166' : '#a97b2f';
  ctx.fillRect(px + 3, py + 5, 6, cell - 8);
  ctx.fillRect(px + cell - 9, py + 5, 6, cell - 8);
  ctx.fillRect(px + 3, py + 3, cell - 6, 6);
  ctx.fillStyle = open ? '#fff3d6' : '#6b5320';
  ctx.font = `bold ${Math.round(cell * 0.52)}px Georgia, serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(open ? '♛' : '🔒', cx, cy + 3);
  ctx.font = `bold 10px Georgia, serif`;
  ctx.fillStyle = open ? '#ffe66d' : '#c9a44a';
  ctx.fillText(open ? 'EXIT' : 'SEALED', cx, py + cell - 1);
}

function drawJelly(ctx, cx, cy, r, t, hue) {
  const bob = Math.sin(t * 3 + hue) * 2;
  ctx.save();
  ctx.translate(cx, cy + bob);
  ctx.fillStyle = 'rgba(255,143,163,0.9)';
  ctx.beginPath();
  ctx.arc(0, 0, r, Math.PI, 0);
  ctx.quadraticCurveTo(r * 0.6, r * 0.55, r * 0.3, r * 0.25);
  ctx.quadraticCurveTo(0, r * 0.6, -r * 0.3, r * 0.25);
  ctx.quadraticCurveTo(-r * 0.6, r * 0.55, -r, 0);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,214,224,0.95)';
  ctx.beginPath(); ctx.arc(-r * 0.3, -r * 0.45, r * 0.32, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,143,163,0.85)';
  ctx.lineWidth = 2; ctx.lineCap = 'round';
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.moveTo(i * r * 0.36, r * 0.3);
    ctx.quadraticCurveTo(i * r * 0.36 + Math.sin(t * 5 + i) * 3, r * 0.8, i * r * 0.3, r * 1.25);
    ctx.stroke();
  }
  ctx.fillStyle = '#5b1030';
  ctx.beginPath(); ctx.arc(-r * 0.32, -r * 0.12, 1.8, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(r * 0.32, -r * 0.12, 1.8, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawDiver(ctx, cx, cy, r, facing, t, dashing) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(facing);
  if (dashing) { ctx.fillStyle = 'rgba(127,224,195,0.35)'; ctx.beginPath(); ctx.arc(-r * 0.9, 0, r * 0.9, 0, Math.PI * 2); ctx.fill(); }
  // Fins kicking behind.
  const kick = Math.sin(t * 10) * r * 0.28;
  ctx.fillStyle = '#ffd166';
  ctx.beginPath(); ctx.moveTo(-r * 0.7, -2); ctx.lineTo(-r * 1.7, -r * 0.55 + kick); ctx.lineTo(-r * 1.55, 2); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-r * 0.7, 2); ctx.lineTo(-r * 1.7, r * 0.55 - kick); ctx.lineTo(-r * 1.55, -2); ctx.closePath(); ctx.fill();
  // Suit, tank and brass helmet.
  ctx.fillStyle = '#14606f';
  ctx.beginPath(); ctx.ellipse(0, 0, r * 0.95, r * 0.62, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#c0c8ce';
  ctx.beginPath(); ctx.ellipse(-r * 0.25, 0, r * 0.5, r * 0.3, 0, 0, Math.PI * 2); ctx.fill();
  const helm = ctx.createRadialGradient(r * 0.55, -r * 0.2, 1, r * 0.62, 0, r * 0.62);
  helm.addColorStop(0, '#ffe9a8'); helm.addColorStop(1, '#c98f1b');
  ctx.fillStyle = helm;
  ctx.beginPath(); ctx.arc(r * 0.62, 0, r * 0.58, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#0b3550';
  ctx.beginPath(); ctx.arc(r * 0.78, 0, r * 0.34, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath(); ctx.arc(r * 0.68, -r * 0.14, r * 0.11, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

export function drawBoard(ctx, game, t) {
  const { cols, rows, walls, explored, pearls, gate, gateOpen, currents, jellies, player, hintPath, trail } = game;
  const W = ctx.canvas.width, H = ctx.canvas.height;
  const cell = Math.floor(Math.min(W / cols, H / rows));
  const ox = Math.round((W - cell * cols) / 2), oy = Math.round((H - cell * rows) / 2);
  game.view = { cell, ox, oy };

  const sea = ctx.createLinearGradient(0, 0, 0, H);
  sea.addColorStop(0, '#0a4a5e'); sea.addColorStop(1, '#052a3d');
  ctx.fillStyle = sea; ctx.fillRect(0, 0, W, H);

  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const px = ox + x * cell, py = oy + y * cell;
    const seen = explored[y * cols + x];
    ctx.fillStyle = seen ? (cellShade(x, y) > 0.5 ? SAND : '#ecd08a') : DEEP;
    ctx.fillRect(px, py, cell, cell);
    if (seen) {
      ctx.fillStyle = 'rgba(180,140,80,0.35)';
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(px + 4 + cellShade(x * 9 + i, y) * (cell - 8), py + 4 + cellShade(x, y * 9 + i) * (cell - 8), 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Swim trail: where you have already charted.
  ctx.strokeStyle = 'rgba(20,96,111,0.4)';
  ctx.lineWidth = Math.max(3, cell * 0.18); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (trail.length > 1) {
    ctx.beginPath();
    trail.forEach((p, i) => {
      const cx = ox + (p.x + 0.5) * cell, cy = oy + (p.y + 0.5) * cell;
      if (i === 0) ctx.moveTo(cx, cy); else ctx.lineTo(cx, cy);
    });
    ctx.stroke();
  }

  // Compass hint: a dotted golden course for a few seconds.
  if (hintPath && hintPath.length > 1) {
    ctx.strokeStyle = 'rgba(255,209,102,0.95)';
    ctx.lineWidth = 3; ctx.setLineDash([2, 8]);
    ctx.beginPath();
    hintPath.forEach((p, i) => {
      const cx = ox + (p.x + 0.5) * cell, cy = oy + (p.y + 0.5) * cell;
      if (i === 0) ctx.moveTo(cx, cy); else ctx.lineTo(cx, cy);
    });
    ctx.stroke(); ctx.setLineDash([]);
  }

  // Currents: teal chevrons that shove you one cell downstream.
  for (const c of currents) {
    if (!explored[c.y * cols + c.x]) continue;
    const cx = ox + (c.x + 0.5) * cell, cy = oy + (c.y + 0.5) * cell;
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(Math.atan2(c.dy, c.dx));
    ctx.strokeStyle = 'rgba(18,150,170,0.95)'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
    for (const off of [-cell * 0.2, cell * 0.05]) {
      ctx.beginPath();
      ctx.moveTo(off - 4, -cell * 0.24); ctx.lineTo(off + 5, 0); ctx.lineTo(off - 4, cell * 0.24);
      ctx.stroke();
    }
    ctx.restore();
  }

  for (const p of pearls) if (!p.taken) drawPearl(ctx, ox + (p.x + 0.5) * cell, oy + (p.y + 0.5) * cell, cell * 0.3, t);
  drawGate(ctx, ox + gate.x * cell, oy + gate.y * cell, cell, gateOpen, t);

  // Coral walls on every blocked edge.
  const thick = Math.max(5, Math.round(cell * 0.2));
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const px = ox + x * cell, py = oy + y * cell;
    if (!canGo(walls, cols, x, y, DIRS[0])) drawCoral(ctx, px - 1, py - thick / 2, cell + 2, thick, x * 31 + y);
    if (!canGo(walls, cols, x, y, DIRS[3])) drawCoral(ctx, px - thick / 2, py - 1, thick, cell + 2, x + y * 37);
    if (y === rows - 1 && !canGo(walls, cols, x, y, DIRS[2])) drawCoral(ctx, px - 1, py + cell - thick / 2, cell + 2, thick, x * 13 + y * 7);
    if (x === cols - 1 && !canGo(walls, cols, x, y, DIRS[1])) drawCoral(ctx, px + cell - thick / 2, py - 1, thick, cell + 2, x * 17 + y * 3);
  }

  for (const j of jellies) drawJelly(ctx, ox + (j.px + 0.5) * cell, oy + (j.py + 0.5) * cell, cell * 0.34, t, j.phase);
  drawDiver(ctx, ox + (player.px + 0.5) * cell, oy + (player.py + 0.5) * cell, cell * 0.4, player.facing, t, player.dashing);

  // Rising bubbles for life.
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  for (let i = 0; i < 26; i++) {
    const bx = (cellShade(i, 3) * W + Math.sin(t + i) * 6 + W) % W;
    const by = H - ((t * (14 + i % 5 * 4) + i * 47) % (H + 20));
    ctx.beginPath(); ctx.arc(bx, by, 1.6 + (i % 3), 0, Math.PI * 2); ctx.fill();
  }
}

export function drawMinimap(ctx, game) {
  const { cols, rows, walls, explored, pearls, gate, gateOpen, player, jellies } = game;
  const W = ctx.canvas.width, H = ctx.canvas.height;
  ctx.fillStyle = '#04222f'; ctx.fillRect(0, 0, W, H);
  const cell = Math.min(W / cols, H / rows);
  const ox = (W - cell * cols) / 2, oy = (H - cell * rows) / 2;
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    if (!explored[y * cols + x]) continue;
    ctx.fillStyle = '#d9c07a';
    ctx.fillRect(ox + x * cell, oy + y * cell, cell, cell);
  }
  ctx.strokeStyle = '#e4572e'; ctx.lineWidth = Math.max(1.4, cell * 0.16); ctx.lineCap = 'round';
  ctx.beginPath();
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    if (!explored[y * cols + x]) continue;
    const px = ox + x * cell, py = oy + y * cell;
    if (!canGo(walls, cols, x, y, DIRS[0])) { ctx.moveTo(px, py); ctx.lineTo(px + cell, py); }
    if (!canGo(walls, cols, x, y, DIRS[3])) { ctx.moveTo(px, py); ctx.lineTo(px, py + cell); }
    if (y === rows - 1 && !canGo(walls, cols, x, y, DIRS[2])) { ctx.moveTo(px, py + cell); ctx.lineTo(px + cell, py + cell); }
    if (x === cols - 1 && !canGo(walls, cols, x, y, DIRS[1])) { ctx.moveTo(px + cell, py); ctx.lineTo(px + cell, py + cell); }
  }
  ctx.stroke();
  const dot = (x, y, r, color) => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(ox + (x + 0.5) * cell, oy + (y + 0.5) * cell, r, 0, Math.PI * 2); ctx.fill(); };
  for (const p of pearls) if (!p.taken && explored[p.y * cols + p.x]) dot(p.x, p.y, cell * 0.3, '#ffffff');
  dot(gate.x, gate.y, cell * 0.42, gateOpen ? '#ffd166' : '#a97b2f');
  for (const j of jellies) if (explored[Math.round(j.py) * cols + Math.round(j.px)]) dot(j.px, j.py, cell * 0.3, '#ff8fa3');
  dot(player.px, player.py, cell * 0.38, '#ffe66d');
  ctx.strokeStyle = '#7a4d00'; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.arc(ox + (player.px + 0.5) * cell, oy + (player.py + 0.5) * cell, cell * 0.38, 0, Math.PI * 2); ctx.stroke();
}
