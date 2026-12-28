const MUTE_KEY = "iron-leviathan-muted";

let ctx;
let muted = false;
let unlocked = false;

function readStoredMute() {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

muted = readStoredMute();

function audio() {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  if (!ctx) ctx = new Ctor();
  return ctx;
}

export function isMuted() {
  return muted;
}

export function setMuted(value) {
  muted = Boolean(value);
  try {
    localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
  } catch {
    /* ignore */
  }
}

export async function unlockAudio() {
  const ac = audio();
  if (!ac) return false;
  try {
    if (ac.state === "suspended") await ac.resume();
    // iOS Safari needs a tiny buffer played inside the gesture.
    const buffer = ac.createBuffer(1, 1, 22050);
    const src = ac.createBufferSource();
    src.buffer = buffer;
    src.connect(ac.destination);
    src.start(0);
    unlocked = ac.state === "running";
    return unlocked;
  } catch {
    return false;
  }
}

export function installAudioUnlock() {
  if (typeof window === "undefined") return () => {};
  const unlock = () => {
    unlockAudio();
  };
  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("touchstart", unlock, { passive: true });
  window.addEventListener("keydown", unlock);
  return () => {
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("touchstart", unlock);
    window.removeEventListener("keydown", unlock);
  };
}

function envGain(ac, gain, dur, when = 0) {
  const g = ac.createGain();
  const t = ac.currentTime + when;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  g.connect(ac.destination);
  return g;
}

function tone({ freq = 440, dur = 0.12, type = "square", gain = 0.08, slide = 0, when = 0 }) {
  if (muted) return;
  const ac = audio();
  if (!ac) return;
  if (ac.state === "suspended") ac.resume();
  const t = ac.currentTime + when;
  const osc = ac.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
  osc.connect(envGain(ac, gain, dur, when));
  osc.start(t);
  osc.stop(t + dur + 0.03);
}

function noise({ dur = 0.18, gain = 0.12, when = 0, hp = 400 }) {
  if (muted) return;
  const ac = audio();
  if (!ac) return;
  if (ac.state === "suspended") ac.resume();
  const t = ac.currentTime + when;
  const buffer = ac.createBuffer(1, Math.floor(ac.sampleRate * dur), ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  const src = ac.createBufferSource();
  src.buffer = buffer;
  const filter = ac.createBiquadFilter();
  filter.type = "highpass";
  filter.frequency.value = hp;
  src.connect(filter);
  filter.connect(envGain(ac, gain, dur, when));
  src.start(t);
  src.stop(t + dur + 0.02);
}

export const sfx = {
  click: () => {
    tone({ freq: 740, dur: 0.05, type: "square", gain: 0.07 });
    tone({ freq: 1180, dur: 0.04, type: "triangle", gain: 0.04, when: 0.02 });
  },
  join: () => {
    tone({ freq: 392, dur: 0.12, type: "triangle", gain: 0.09 });
    tone({ freq: 523, dur: 0.14, type: "triangle", gain: 0.09, when: 0.1 });
    tone({ freq: 659, dur: 0.18, type: "sine", gain: 0.08, when: 0.2 });
  },
  start: () => {
    tone({ freq: 880, dur: 0.18, type: "square", gain: 0.08 });
    tone({ freq: 1320, dur: 0.28, type: "triangle", gain: 0.07, when: 0.08 });
    tone({ freq: 1760, dur: 0.22, type: "sine", gain: 0.05, when: 0.16 });
  },
  hit: () => {
    noise({ dur: 0.16, gain: 0.16, hp: 200 });
    tone({ freq: 160, dur: 0.2, type: "sawtooth", gain: 0.12, slide: -90 });
    tone({ freq: 90, dur: 0.22, type: "square", gain: 0.08, slide: -40, when: 0.02 });
  },
  combo: () => {
    tone({ freq: 659, dur: 0.1, type: "triangle", gain: 0.08 });
    tone({ freq: 784, dur: 0.1, type: "triangle", gain: 0.08, when: 0.08 });
    tone({ freq: 988, dur: 0.16, type: "sine", gain: 0.09, when: 0.16 });
  },
  hurt: () => {
    noise({ dur: 0.28, gain: 0.18, hp: 80 });
    tone({ freq: 70, dur: 0.35, type: "sawtooth", gain: 0.14, slide: -25 });
    tone({ freq: 48, dur: 0.4, type: "square", gain: 0.1, when: 0.04 });
  },
  heal: () => {
    tone({ freq: 523, dur: 0.12, type: "sine", gain: 0.08 });
    tone({ freq: 784, dur: 0.14, type: "sine", gain: 0.08, when: 0.08 });
    tone({ freq: 1046, dur: 0.2, type: "triangle", gain: 0.07, when: 0.16 });
  },
  special: () => {
    noise({ dur: 0.4, gain: 0.2, hp: 60 });
    tone({ freq: 55, dur: 0.5, type: "sawtooth", gain: 0.16, slide: -15 });
    tone({ freq: 110, dur: 0.28, type: "square", gain: 0.1, when: 0.06 });
  },
  victory: () => {
    [392, 494, 587, 784, 988].forEach((f, i) => {
      tone({ freq: f, dur: 0.2, type: "triangle", gain: 0.09, when: i * 0.12 });
    });
  },
  defeat: () => {
    tone({ freq: 110, dur: 0.9, type: "sine", gain: 0.14 });
    tone({ freq: 82, dur: 1.1, type: "triangle", gain: 0.1, when: 0.05 });
    noise({ dur: 0.5, gain: 0.08, hp: 40, when: 0.02 });
  },
  tick: () => {
    tone({ freq: 980, dur: 0.07, type: "square", gain: 0.09 });
    tone({ freq: 490, dur: 0.05, type: "triangle", gain: 0.05, when: 0.01 });
  },
  test: () => {
    tone({ freq: 523, dur: 0.1, type: "triangle", gain: 0.1 });
    tone({ freq: 784, dur: 0.16, type: "sine", gain: 0.1, when: 0.1 });
  },
};
