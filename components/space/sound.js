/* Every sound is computed here; there are no audio files. Works with a live or an offline context. */
export function makeSound(ctx) {
  const now = () => ctx.currentTime,
    out = ctx.createGain(),
    comp = ctx.createDynamicsCompressor(),
    wet = ctx.createGain(),
    rev = ctx.createConvolver();
  comp.threshold.value = -9;
  comp.ratio.value = 4;
  comp.attack.value = 0.004;
  comp.release.value = 0.25;
  out.gain.value = 1.05;
  out.connect(comp);
  comp.connect(ctx.destination);
  wet.gain.value = 0.32;
  rev.connect(wet);
  wet.connect(out);
  const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  {
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  {
    const n = Math.floor(ctx.sampleRate * 2.8),
      b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      let l = 0;
      for (let i = 0; i < n; i++) {
        const t = i / n;
        l += (Math.random() * 2 - 1 - l) * (0.55 - 0.45 * t);
        d[i] = l * Math.pow(1 - t, 2.6);
      }
    }
    rev.buffer = b;
  }
  const chain = (pan = 0, send = 0.5) => {
    const g = ctx.createGain(),
      p = ctx.createStereoPanner();
    g.gain.value = 0;
    p.pan.value = Math.max(-1, Math.min(1, pan));
    g.connect(p);
    p.connect(out);
    if (send) {
      const s = ctx.createGain();
      s.gain.value = send;
      p.connect(s);
      s.connect(rev);
    }
    return g;
  };
  const osc = (type, f, to, t, end) => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.connect(to);
    o.start(t);
    o.stop(end);
    return o;
  };
  const hiss = (to, t, end) => {
    const n = ctx.createBufferSource();
    n.buffer = noise;
    n.loop = true;
    n.connect(to);
    n.start(t, Math.random());
    n.stop(end);
    return n;
  };
  const env = (g, t, a, peak, d) => {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  };
  const SCALE = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22, 24],
    note = (i) => 220 * Math.pow(2, SCALE[Math.max(0, Math.min(10, i))] / 12);
  /* the hum: lower and thicker in heavy months, thin and airy in the future */
  const hum = ctx.createGain(),
    lp = ctx.createBiquadFilter();
  hum.gain.value = 0;
  lp.type = "lowpass";
  lp.frequency.value = 220;
  lp.Q.value = 3;
  lp.connect(hum);
  hum.connect(out);
  const hs = ctx.createGain();
  hs.gain.value = 0.35;
  hum.connect(hs);
  hs.connect(rev);
  const voices = [
    ["sawtooth", 1, -6, 0.32],
    ["sawtooth", 1, 7, 0.32],
    ["sine", 0.5, 0, 0.3],
    ["triangle", 1.5, 3, 0.2],
  ].map(([type, m, det, v]) => {
    const o = ctx.createOscillator(),
      g = ctx.createGain();
    o.type = type;
    o.detune.value = det;
    o.frequency.value = 65 * m;
    g.gain.value = v;
    o.connect(g);
    g.connect(lp);
    o.start();
    return { o, m };
  });
  const lfo = ctx.createOscillator(),
    lg = ctx.createGain();
  lfo.frequency.value = 0.09;
  lg.gain.value = 60;
  lfo.connect(lg);
  lg.connect(lp.frequency);
  lfo.start();
  return {
    master: out,
    mood(v, future) {
      const t = now(),
        f = future ? 146.8 : 110 - 55 * v;
      for (const { o, m } of voices) o.frequency.setTargetAtTime(f * m, t, 0.5);
      lp.frequency.setTargetAtTime(future ? 760 : 260 + 260 * v, t, 0.6);
      hum.gain.setTargetAtTime(future ? 0.03 : 0.032 + 0.04 * v, t, 0.8);
    },
    pulse(i, pan, v) {
      const t = now(),
        g = chain(pan, 0.9),
        f = note(i) * 2,
        m = ctx.createGain();
      env(g, t, 0.006, 0.07 + 0.11 * v, 0.75);
      const c = osc("sine", f, g, t, t + 0.9),
        k = osc("sine", f * 2.76, m, t, t + 0.9);
      m.gain.setValueAtTime(f * 1.1, t);
      m.gain.exponentialRampToValueAtTime(1, t + 0.35);
      m.connect(c.frequency);
      void k;
    },
    tick(v) {
      const t = now(),
        g = chain(0, 0.25);
      env(g, t, 0.002, 0.09, 0.07);
      osc("triangle", 1250 - 750 * v, g, t, t + 0.1);
      const b = chain(0, 0.1);
      env(b, t, 0.003, 0.1 + 0.16 * v, 0.16);
      osc("sine", 130 - 50 * v, b, t, t + 0.2);
    },
    open(up = true) {
      const t = now(),
        g = chain(0, 0.6),
        f = ctx.createBiquadFilter();
      f.type = "bandpass";
      f.Q.value = 1.4;
      f.frequency.setValueAtTime(up ? 380 : 2600, t);
      f.frequency.exponentialRampToValueAtTime(up ? 3200 : 320, t + 0.28);
      f.connect(g);
      env(g, t, 0.08, 0.13, 0.28);
      hiss(f, t, t + 0.45);
      if (up)
        for (const [i, d] of [
          [5, 0.05],
          [8, 0.12],
        ]) {
          const h = chain(0, 0.8);
          env(h, t + d, 0.006, 0.035, 0.4);
          osc("sine", note(i) * 2, h, t + d, t + d + 0.5);
        }
    },
    fall(sec, pan) {
      const t = now(),
        g = chain(pan, 0.4),
        f = ctx.createBiquadFilter();
      f.type = "bandpass";
      f.Q.value = 2.2;
      f.frequency.setValueAtTime(3400, t);
      f.frequency.exponentialRampToValueAtTime(420, t + sec);
      f.connect(g);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.17, t + sec * 0.95);
      g.gain.exponentialRampToValueAtTime(0.0001, t + sec + 0.09);
      hiss(f, t, t + sec + 0.12);
    },
    thud(v, pan, inn) {
      const t = now(),
        g = chain(pan * 0.6, 0.35);
      env(g, t, 0.004, 0.4 + 0.75 * v, 0.35 + 0.6 * v);
      const o = osc("sine", 120, g, t, t + 1.1);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.32);
      const c = chain(pan, 0.7),
        f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = 900 + 1800 * v;
      f.connect(c);
      env(c, t, 0.002, 0.16 + 0.26 * v, 0.16);
      hiss(f, t, t + 0.25);
      if (inn)
        [5, 7, 10].forEach((n, i) => {
          const h = chain(pan, 1),
            q = t + 0.05 + i * 0.075;
          env(h, q, 0.006, 0.075, 0.8);
          osc("sine", note(n) * 2, h, q, q + 0.95);
        });
    },
    riser(sec) {
      const t = now(),
        g = chain(0, 0.7),
        f = ctx.createBiquadFilter();
      f.type = "bandpass";
      f.Q.value = 0.9;
      f.frequency.setValueAtTime(180, t);
      f.frequency.exponentialRampToValueAtTime(5200, t + sec);
      f.connect(g);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.16, t + sec * 0.97);
      g.gain.exponentialRampToValueAtTime(0.0001, t + sec + 0.06);
      hiss(f, t, t + sec + 0.1);
      const h = chain(0, 0.5),
        l = ctx.createBiquadFilter();
      l.type = "lowpass";
      l.frequency.setValueAtTime(140, t);
      l.frequency.exponentialRampToValueAtTime(2400, t + sec);
      l.connect(h);
      h.gain.setValueAtTime(0.0001, t);
      h.gain.exponentialRampToValueAtTime(0.09, t + sec * 0.97);
      h.gain.exponentialRampToValueAtTime(0.0001, t + sec + 0.08);
      for (const d of [-9, 0, 8]) {
        const o = osc("sawtooth", 55, l, t, t + sec + 0.1);
        o.detune.value = d;
        o.frequency.exponentialRampToValueAtTime(220, t + sec);
      }
      for (let i = 0; i < 26; i++) {
        const q = t + sec * Math.pow(i / 26, 0.6),
          b = chain(Math.random() * 2 - 1, 0.5);
        env(b, q, 0.002, 0.018, 0.05);
        osc("square", 900 + Math.random() * 2600, b, q, q + 0.07);
      }
    },
    snap() {
      const t = now();
      this.thud(1, 0);
      [0, 3, 5, 8, 10].forEach((n, i) => {
        const g = chain((i - 2) * 0.35, 1),
          q = t + i * 0.035;
        env(g, q, 0.01, 0.06, 2.2);
        osc("sine", note(n) * 2, g, q, q + 2.4);
      });
    },
  };
}
