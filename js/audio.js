// Tiny WebAudio SFX synth — every sound is generated, no audio files.
let ac = null;
let master = null;
let muted = false;

function ctx() {
  if (!ac) {
    ac = new (window.AudioContext || window.webkitAudioContext)();
    master = ac.createGain();
    master.gain.value = 0.32;
    master.connect(ac.destination);
  }
  if (ac.state === 'suspended') ac.resume();
  return ac;
}

export function unlockAudio() { ctx(); }
export function setMuted(v) { muted = v; if (master) master.gain.value = v ? 0 : 0.32; }

function env(node, t0, attack, decay, peak = 1) {
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
  node.connect(g);
  g.connect(master);
  return g;
}

function tone(freq, dur, { type = 'sine', gain = 0.5, slide = 0, delay = 0 } = {}) {
  if (muted) return;
  const a = ctx();
  const t0 = a.currentTime + delay;
  const o = a.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t0 + dur);
  env(o, t0, 0.008, dur, gain);
  o.start(t0);
  o.stop(t0 + dur + 0.06);
}

function noise(dur, { gain = 0.3, hp = 600, delay = 0 } = {}) {
  if (muted) return;
  const a = ctx();
  const t0 = a.currentTime + delay;
  const len = Math.max(1, Math.floor(a.sampleRate * dur));
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = 'highpass';
  f.frequency.value = hp;
  src.connect(f);
  env(f, t0, 0.005, dur, gain);
  src.start(t0);
}

export const sfx = {
  click() { tone(520, 0.07, { type: 'triangle', gain: 0.25, slide: 1.2 }); },
  select() { tone(700, 0.06, { type: 'square', gain: 0.12, slide: 1.4 }); },
  launch() {
    noise(0.22, { gain: 0.24, hp: 900 });
    tone(300, 0.2, { type: 'sawtooth', gain: 0.12, slide: 1.9 });
  },
  land() { tone(150, 0.16, { type: 'sine', gain: 0.4, slide: 0.5 }); noise(0.1, { gain: 0.16, hp: 300 }); },
  capture() {
    [0, 0.07, 0.14].forEach((d, i) => tone([523, 659, 880][i], 0.16, { type: 'triangle', gain: 0.3, delay: d }));
    noise(0.3, { gain: 0.14, hp: 500 });
  },
  lost() {
    tone(220, 0.3, { type: 'sawtooth', gain: 0.22, slide: 0.5 });
    noise(0.2, { gain: 0.2, hp: 200 });
  },
  coin() { tone(1046, 0.08, { type: 'square', gain: 0.12 }); tone(1568, 0.1, { type: 'square', gain: 0.09, delay: 0.05 }); },
  upgrade() {
    [523, 784, 1046, 1318].forEach((f, i) => tone(f, 0.14, { type: 'triangle', gain: 0.22, delay: i * 0.05 }));
  },
  win() {
    [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.34, { type: 'triangle', gain: 0.26, delay: i * 0.11 }));
    noise(0.7, { gain: 0.12, hp: 1200, delay: 0.1 });
  },
  lose() {
    [392, 330, 262, 196].forEach((f, i) => tone(f, 0.4, { type: 'sawtooth', gain: 0.2, delay: i * 0.13 }));
  },
};
