/** Procedural sound effects via Web Audio API — no asset files needed. */

let ctx: AudioContext | null = null;

function getCtx(): AudioContext {
  if (!ctx) ctx = new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function beep(
  freq: number,
  duration: number,
  type: OscillatorType = 'sine',
  gain = 0.12,
  when = 0,
): void {
  const ac = getCtx();
  const t = ac.currentTime + when;
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  osc.connect(g);
  g.connect(ac.destination);
  osc.start(t);
  osc.stop(t + duration + 0.02);
}

export const sfx = {
  click() {
    beep(520, 0.06, 'triangle', 0.08);
  },
  join() {
    beep(440, 0.08, 'sine', 0.1);
    beep(660, 0.1, 'sine', 0.1, 0.08);
  },
  leave() {
    beep(330, 0.12, 'sine', 0.08);
  },
  correct() {
    beep(523, 0.08, 'square', 0.08);
    beep(659, 0.08, 'square', 0.08, 0.08);
    beep(784, 0.14, 'square', 0.1, 0.16);
  },
  close() {
    beep(400, 0.1, 'triangle', 0.07);
    beep(480, 0.1, 'triangle', 0.07, 0.1);
  },
  tick() {
    beep(880, 0.04, 'square', 0.04);
  },
  roundStart() {
    beep(392, 0.1, 'sine', 0.1);
    beep(523, 0.12, 'sine', 0.1, 0.12);
  },
  win() {
    [523, 659, 784, 1046].forEach((f, i) => beep(f, 0.15, 'triangle', 0.1, i * 0.12));
  },
  draw() {
    beep(180 + Math.random() * 40, 0.03, 'sine', 0.02);
  },
  clear() {
    beep(200, 0.08, 'sawtooth', 0.05);
    beep(120, 0.12, 'sawtooth', 0.04, 0.06);
  },
  countdown() {
    beep(700, 0.12, 'square', 0.09);
  },
};
