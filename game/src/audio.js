// Tiny WebAudio synth: every sound is generated, nothing is loaded.
// A soft marimba-ish pluck for pearls, a bubble pop for steps, a low
// sting for jellyfish and a little harp arpeggio when the gate opens.

let ctx = null;
let muted = false;

export function setMuted(value) { muted = value; }
export function isMuted() { return muted; }

function ensureContext() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return ctx; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  return ctx;
}

function tone(freq, when, length, type, volume, slideTo) {
  const ac = ensureContext();
  if (!ac || muted) return;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  const t = ac.currentTime + when;
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + length);
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(volume, t + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(gain).connect(ac.destination);
  osc.start(t); osc.stop(t + length + 0.05);
}

export const sfx = {
  step() { tone(320 + Math.random() * 60, 0, 0.07, 'sine', 0.035, 210); },
  bump() { tone(120, 0, 0.1, 'triangle', 0.07, 80); },
  pearl(n) { const base = [659, 784, 988, 1175, 1319][Math.min(n, 4)]; tone(base, 0, 0.35, 'sine', 0.14); tone(base * 2, 0.02, 0.22, 'sine', 0.05); },
  gateOpen() { [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.5, 'triangle', 0.13)); },
  sting() { tone(880, 0, 0.3, 'sawtooth', 0.06, 220); tone(440, 0.05, 0.35, 'square', 0.04, 160); },
  current() { tone(240, 0, 0.25, 'sine', 0.08, 520); },
  hint() { tone(1568, 0, 0.3, 'sine', 0.08); tone(2093, 0.08, 0.35, 'sine', 0.06); },
  tick() { tone(1100, 0, 0.05, 'square', 0.045); },
  win() { [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => tone(f, i * 0.11, 0.7, 'triangle', 0.14)); },
  lose() { [392, 330, 262, 196].forEach((f, i) => tone(f, i * 0.16, 0.55, 'triangle', 0.12)); },
  click() { tone(740, 0, 0.06, 'sine', 0.06, 990); },
};
