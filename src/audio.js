let ctx;
let muted = false;

function audio() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === "suspended") ctx.resume();
  return ctx;
}

export function setMuted(value) {
  muted = Boolean(value);
}

export function isMuted() {
  return muted;
}

function tone({ freq = 440, dur = 0.12, type = "square", gain = 0.05, slide = 0 }) {
  if (muted) return;
  try {
    const ac = audio();
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ac.currentTime);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), ac.currentTime + dur);
    g.gain.setValueAtTime(gain, ac.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
    osc.connect(g);
    g.connect(ac.destination);
    osc.start();
    osc.stop(ac.currentTime + dur + 0.02);
  } catch {
    /* audio blocked until gesture */
  }
}

export const sfx = {
  click: () => tone({ freq: 520, dur: 0.06, type: "triangle", gain: 0.04 }),
  join: () => {
    tone({ freq: 330, dur: 0.1, type: "triangle" });
    setTimeout(() => tone({ freq: 495, dur: 0.12, type: "triangle" }), 80);
  },
  start: () => {
    tone({ freq: 110, dur: 0.3, type: "sawtooth", gain: 0.06, slide: 80 });
    setTimeout(() => tone({ freq: 220, dur: 0.25, type: "square", gain: 0.04 }), 120);
  },
  hit: () => tone({ freq: 180, dur: 0.18, type: "sawtooth", gain: 0.07, slide: -80 }),
  hurt: () => tone({ freq: 140, dur: 0.22, type: "square", gain: 0.06, slide: -60 }),
  heal: () => tone({ freq: 620, dur: 0.16, type: "sine", gain: 0.05, slide: 180 }),
  special: () => {
    tone({ freq: 90, dur: 0.4, type: "sawtooth", gain: 0.08, slide: -30 });
    setTimeout(() => tone({ freq: 70, dur: 0.3, type: "square", gain: 0.05 }), 80);
  },
  victory: () => {
    [392, 494, 587, 784].forEach((f, i) => setTimeout(() => tone({ freq: f, dur: 0.18, type: "triangle", gain: 0.05 }), i * 120));
  },
  defeat: () => {
    [220, 185, 147, 110].forEach((f, i) => setTimeout(() => tone({ freq: f, dur: 0.22, type: "sawtooth", gain: 0.05 }), i * 140));
  },
  tick: () => tone({ freq: 880, dur: 0.04, type: "square", gain: 0.025 }),
};
