// Small synthesised sounds, so the app needs no audio files.
const { AudioContext } = globalThis;

let ctx = null;
let out = null;
let hiss = null; // a second of white noise, reused everywhere
let muted = false;

/** Browsers only allow sound after a tap or key press, so start on first use. */
function ready() {
  if (muted || !AudioContext) return false;
  if (!ctx) {
    ctx = new AudioContext();
    out = ctx.createGain();
    out.gain.value = 0.6;
    out.connect(ctx.destination);
    hiss = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = hiss.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  if (ctx.state !== "running") ctx.resume().catch(() => {});
  return true;
}

/**
 * Call on every click, tap and key press. Safari only lets sound start from one of those (a drag's
 * movement does not count), and it can leave a page silent after a pause or a change of speakers.
 */
let seen = null; // {time, at}: the audio clock at the last press
export function wake() {
  const now = performance.now();
  if (ctx && seen && now - seen.at > 600 && ctx.currentTime === seen.time) {
    // The clock has not moved since the last press, so this context is stuck: start afresh.
    ctx.close().catch(() => {});
    ctx = null;
  }
  if (!ready()) return;
  if (!seen || now - seen.at > 600) seen = { time: ctx.currentTime, at: now };
}

/** A gain that jumps to `peak` and dies away over `len` seconds. */
function fade(at, peak, len) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(peak, at + 0.0015);
  g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  g.connect(out);
  return g;
}
function tone(at, from, to, peak, len, type = "sine") {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(from, at);
  o.frequency.exponentialRampToValueAtTime(to, at + len);
  o.connect(fade(at, peak, len));
  o.start(at);
  o.stop(at + len + 0.02);
}
function tap(at, pitch, peak, len) {
  const s = ctx.createBufferSource();
  s.buffer = hiss;
  const f = ctx.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = pitch;
  f.Q.value = 1.4;
  s.connect(f).connect(fade(at, peak, len));
  s.start(at, Math.random() * 0.8, len + 0.02);
}

/** Two plastic edges pulled together by magnets: a light touch, then a firm clack. */
function clack(at, loud = 1) {
  const p = 0.94 + Math.random() * 0.12;
  tap(at, 5200 * p, 0.35 * loud, 0.012);
  tap(at + 0.022, 3100 * p, 0.95 * loud, 0.03);
  tone(at + 0.022, 1650 * p, 1150 * p, 0.28 * loud, 0.045, "triangle");
  tone(at + 0.022, 300 * p, 170 * p, 0.5 * loud, 0.07);
}

const SOUNDS = {
  snap: (t) => clack(t),
  lift: (t) => {
    tap(t, 3800, 0.3, 0.015);
    tone(t, 420, 760, 0.16, 0.06);
  },
  turn: (t) => {
    tap(t, 4300, 0.4, 0.014);
    tone(t, 1250, 1050, 0.1, 0.025, "triangle");
  },
  remove: (t) => {
    tap(t, 2400, 0.35, 0.02);
    tone(t, 520, 190, 0.35, 0.12);
  },
  paint: (t) => tone(t, 620, 980, 0.2, 0.1),
  design: (t) => [0, 0.075, 0.14, 0.195, 0.24].forEach((d, i) => clack(t + d, 0.45 + i * 0.1)),
  finish: (t) => [784, 1047, 1319].forEach((f, i) => tone(t + i * 0.09, f, f, 0.22, 0.45)),
  stuck: (t) => tone(t, 210, 120, 0.4, 0.22),
};

export function play(name) {
  if (ready()) SOUNDS[name](ctx.currentTime + 0.005);
}

/** One tiny knock of a marble on plastic; faster marbles knock harder and brighter. */
export function tick(speed) {
  if (!ready()) return;
  const t = ctx.currentTime + 0.003;
  const force = Math.min(speed / 7, 1);
  const pitch = (1500 + 900 * force) * (0.88 + Math.random() * 0.24);
  tone(t, pitch, pitch * 0.9, 0.05 + 0.08 * force, 0.022);
  tap(t, pitch * 2, 0.06 + 0.12 * force, 0.008);
}

/** The hollow "tok" of crossing from one tube into the next. */
export function joint(speed) {
  if (!ready()) return;
  const t = ctx.currentTime + 0.003;
  const force = 0.5 + 0.5 * Math.min(speed / 7, 1);
  const pitch = 760 * (0.92 + Math.random() * 0.16);
  tone(t, pitch, pitch * 0.72, 0.34 * force, 0.055, "triangle");
  tap(t, 2600, 0.3 * force, 0.012);
}

export function setMuted(on) {
  muted = on;
  // Cut anything already playing.
  if (ctx) out.gain.setTargetAtTime(on ? 0 : 0.6, ctx.currentTime, 0.01);
}
