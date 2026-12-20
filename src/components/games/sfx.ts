import { isMasterOn, volumeScale } from "@/lib/ui-sound";

let ctx: AudioContext | null = null;
function ac(): AudioContext | null {
  if (typeof window === "undefined" || !isMasterOn()) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const C = window.AudioContext || (window as any).webkitAudioContext;
    if (!ctx) ctx = new C();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch { return null; }
}

function tone(freq: number, dur: number, type: OscillatorType = "sine", vol = 0.2, slideTo?: number, delay = 0) {
  const c = ac(); if (!c) return;
  const t = c.currentTime + delay;
  const o = c.createOscillator(); const g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
  const v = vol * volumeScale();
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v), t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
}

function noise(dur: number, vol = 0.2, lp = 4000, delay = 0, hp = 0) {
  const c = ac(); if (!c) return;
  const t = c.currentTime + delay;
  const n = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, n, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const s = c.createBufferSource(); s.buffer = buf;
  const f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = lp;
  const g = c.createGain(); g.gain.value = vol * volumeScale();
  s.connect(f);
  if (hp) { const h = c.createBiquadFilter(); h.type = "highpass"; h.frequency.value = hp; f.connect(h); h.connect(g); } else f.connect(g);
  g.connect(c.destination); s.start(t);
}

export const sfx = {
  dice() { for (let i = 0; i < 6; i++) { noise(0.04, 0.22, 3000, i * 0.085, 900); tone(380 + Math.random() * 300, 0.04, "square", 0.04, undefined, i * 0.085); } },
  step() { tone(520, 0.05, "triangle", 0.12, 380); },
  capture() { tone(260, 0.3, "sawtooth", 0.15, 70); noise(0.18, 0.2, 1800); },
  home() { [660, 880, 1100].forEach((f, i) => tone(f, 0.18, "triangle", 0.15, undefined, i * 0.08)); },
  win() { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.28, "triangle", 0.16, undefined, i * 0.11)); },
  turn() { tone(740, 0.09, "sine", 0.1); },
  strike(power: number) { noise(0.08, 0.3 * power + 0.1, 2500, 0, 500); tone(150, 0.12, "sine", 0.3 * power + 0.1, 70); },
  hit(power: number) { const p = Math.min(1, power); if (p < 0.03) return; tone(1600 + Math.random() * 500, 0.05, "square", 0.05 + 0.18 * p, 900); noise(0.03, 0.08 + 0.14 * p, 6000, 0, 1500); },
  wall(power: number) { const p = Math.min(1, power); if (p < 0.03) return; tone(260, 0.07, "sine", 0.06 + 0.14 * p, 160); },
  pocket() { tone(520, 0.28, "sine", 0.2, 120); noise(0.1, 0.12, 900); },
  count() { tone(660, 0.14, "square", 0.12); },
  go() { tone(990, 0.35, "square", 0.14); },
  coin() { tone(988, 0.09, "triangle", 0.3); tone(1318, 0.09, "square", 0.16, undefined, 0.06); tone(1976, 0.28, "triangle", 0.3, undefined, 0.12); },
  jump() { tone(280, 0.22, "sine", 0.14, 620); },
  slide() { noise(0.25, 0.18, 1800, 0, 300); },
  crash() { noise(0.55, 0.45, 1500); tone(110, 0.5, "sawtooth", 0.25, 35); },
  lane() { noise(0.1, 0.12, 2500, 0, 800); },
};

/** Continuous engine hum; call update(speed01) every frame, stop() at the end. */
export function engineSound() {
  const c = ac();
  if (!c) return { update: (_s: number) => {}, stop: () => {} };
  const o = c.createOscillator(); const o2 = c.createOscillator(); const g = c.createGain();
  o.type = "sawtooth"; o2.type = "square";
  const f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 600;
  o.connect(f); o2.connect(f); f.connect(g); g.connect(c.destination);
  g.gain.value = 0.05 * volumeScale();
  o.start(); o2.start();
  return {
    update(s: number) {
      const t = c.currentTime;
      o.frequency.setTargetAtTime(55 + s * 120, t, 0.08);
      o2.frequency.setTargetAtTime(27 + s * 60, t, 0.08);
      f.frequency.setTargetAtTime(400 + s * 900, t, 0.1);
    },
    stop() { try { g.gain.setTargetAtTime(0.0001, c.currentTime, 0.05); o.stop(c.currentTime + 0.3); o2.stop(c.currentTime + 0.3); } catch { /* ignore */ } },
  };
}
