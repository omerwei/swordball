// Synthesized sound effects and music, so there are no audio files. Call unlock() from a click.
(() => {
  const G1 = (window.G1 = window.G1 || {});

  const BPM = 112;
  const STEP = 60 / BPM / 4; // sixteenth notes
  // One bar each of Am, F, C and G: bass note and chord.
  const BARS = [
    [55, [220, 261.6, 329.6]],
    [43.65, [174.6, 220, 261.6]],
    [65.41, [196, 261.6, 329.6]],
    [49, [196, 246.9, 293.7]],
  ];

  G1.createAudio = (Context = window.AudioContext || window.webkitAudioContext) => {
    let ctx = null;
    let sfx;
    let music;
    let noiseBuffer;
    let hum = null;
    let timer = null;
    let nextNote = 0;
    let step = 0;
    let intensity = 0;
    const levels = { sfx: 0.8, music: 0.4 };

    function build(context) {
      ctx = context;
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -12;
      limiter.ratio.value = 12;
      limiter.connect(ctx.destination);
      sfx = ctx.createGain();
      sfx.gain.value = levels.sfx;
      sfx.connect(limiter);
      music = ctx.createGain();
      music.gain.value = levels.music;
      music.connect(limiter);
      noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }

    function unlock() {
      if (!Context) return;
      if (!ctx) build(new Context());
      if (ctx.state === 'suspended') ctx.resume?.();
    }

    function output(pan, bus) {
      if (!pan || !ctx.createStereoPanner) return bus;
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      panner.connect(bus);
      return panner;
    }

    function envelope(peak, attack, duration, at) {
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), at + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
      return gain;
    }

    // A pitched voice that can glide from one frequency to another.
    function tone(freq, duration, { type = 'sine', to = freq, gain = 0.3, attack = 0.005, pan = 0, delay = 0, at, bus } = {}) {
      if (!ctx) return;
      const start = at ?? ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, start);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), start + duration);
      const amp = envelope(gain, attack, duration, start);
      osc.connect(amp);
      amp.connect(output(pan, bus ?? sfx));
      osc.start(start);
      osc.stop(start + duration + 0.05);
    }

    // Filtered noise for air, impacts and cymbals.
    function noise(duration, { filter = 'bandpass', from = 1000, to = from, q = 1, gain = 0.3, attack = 0.005, pan = 0, at, bus } = {}) {
      if (!ctx) return;
      const start = at ?? ctx.currentTime;
      const source = ctx.createBufferSource();
      source.buffer = noiseBuffer;
      source.loop = true;
      const biquad = ctx.createBiquadFilter();
      biquad.type = filter;
      biquad.Q.value = q;
      biquad.frequency.setValueAtTime(from, start);
      biquad.frequency.exponentialRampToValueAtTime(to, start + duration);
      const amp = envelope(gain, attack, duration, start);
      source.connect(biquad);
      biquad.connect(amp);
      amp.connect(output(pan, bus ?? sfx));
      source.start(start, Math.random() * 0.5);
      source.stop(start + duration + 0.05);
    }

    /* ---------- Effects ---------- */

    const sounds = {
      swing(weight) {
        noise(0.2 + 0.07 * weight, { from: 350, to: 1900 - 350 * weight, q: 1.4, gain: 0.3 + 0.12 * weight, attack: 0.07 });
        if (weight === 2) tone(130, 0.3, { to: 55, gain: 0.2, attack: 0.05 });
      },
      charge(weight) {
        tone(weight === 2 ? 392 : 294, 0.12, { type: 'triangle', gain: 0.07 });
      },
      feint() {
        noise(0.12, { from: 1400, to: 400, gain: 0.18, attack: 0.02 });
      },
      guard() {
        noise(0.08, { from: 2500, to: 1200, q: 3, gain: 0.12 });
      },
      strike(weight, speed) {
        tone(190 - 30 * weight, 0.22 + 0.05 * weight, { to: 45, gain: 0.55 + 0.1 * weight });
        noise(0.09, { filter: 'highpass', from: 1800, gain: 0.3 });
        tone(500 + speed * 0.45, 0.3, { type: 'triangle', to: 420 + speed * 0.4, gain: 0.1 });
      },
      parry(perfect) {
        for (const f of [1245, 1867, 2630]) tone(f, 0.35, { type: 'triangle', gain: 0.12, to: f * 0.98 });
        noise(0.06, { filter: 'highpass', from: 3000, gain: 0.35 });
        tone(160, 0.18, { to: 60, gain: 0.4 });
        if (perfect) {
          tone(1760, 0.5, { gain: 0.14, delay: 0.04 });
          tone(2637, 0.7, { gain: 0.12, delay: 0.1 });
        }
      },
      // Bounce off a surface; wall pings, floor thuds.
      bounce(speed, pan, near, wall) {
        const k = Math.min(1, speed / 1200) * near;
        if (k < 0.02) return;
        if (wall) tone(880, 0.16, { to: 560, gain: 0.3 * k, pan });
        tone(150, 0.11, { to: 65, gain: 0.5 * k, pan });
        noise(0.04, { filter: 'lowpass', from: 1200, gain: 0.3 * k, pan });
      },
      net(pan) {
        noise(0.25, { filter: 'lowpass', from: 1600, to: 300, gain: 0.3, pan });
      },
      // Someone takes the ball. yours: it was your hit that landed.
      thud(yours) {
        tone(95, 0.45, { to: 34, gain: 0.9 });
        noise(0.22, { filter: 'lowpass', from: 900, to: 200, gain: 0.55 });
        if (yours) tone(660, 0.18, { type: 'square', to: 990, gain: 0.08 });
      },
      ko() {
        tone(520, 0.7, { type: 'sawtooth', to: 90, gain: 0.14 });
        noise(1, { filter: 'lowpass', from: 2800, to: 180, gain: 0.4, attack: 0.02 });
        tone(55, 1, { to: 30, gain: 0.7 });
      },
      beep(go) {
        tone(go ? 880 : 440, go ? 0.45 : 0.13, { type: 'square', gain: 0.1 });
        if (go) tone(1320, 0.45, { type: 'square', gain: 0.05 });
      },
      jump() {
        noise(0.09, { from: 420, q: 0.8, gain: 0.09 });
      },
      doubleJump() {
        noise(0.22, { from: 600, to: 2000, gain: 0.2, attack: 0.03 });
      },
      land(fall) {
        const k = Math.min(1, fall / 700);
        if (k > 0.15) noise(0.1, { filter: 'lowpass', from: 500, gain: 0.45 * k });
      },
      slam() {
        tone(85, 0.55, { to: 28, gain: 0.9 });
        noise(0.4, { filter: 'lowpass', from: 1100, to: 150, gain: 0.55 });
      },
      footstep() {
        noise(0.05, { filter: 'lowpass', from: 320 + Math.random() * 120, gain: 0.1 });
      },
      mantle() {
        noise(0.18, { filter: 'lowpass', from: 800, to: 250, gain: 0.18, attack: 0.04 });
      },
      teleport() {
        tone(220, 0.6, { type: 'triangle', to: 1320, gain: 0.16, attack: 0.1 });
        noise(0.6, { from: 500, to: 4000, q: 2, gain: 0.15, attack: 0.2 });
      },
      click() {
        tone(720, 0.07, { type: 'triangle', gain: 0.1 });
      },
      step() {
        tone(660, 0.12, { type: 'triangle', gain: 0.12 });
        tone(990, 0.2, { type: 'triangle', gain: 0.12, delay: 0.09 });
      },
      win() {
        [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.55, { type: 'triangle', gain: 0.18, delay: i * 0.13 }));
      },
      lose() {
        [392, 330, 262, 196].forEach((f, i) => tone(f, 0.55, { type: 'triangle', gain: 0.18, delay: i * 0.17 }));
      },
    };

    /* ---------- The ball's hum: you can hear it coming ---------- */

    function setHum(speed, volume, pan) {
      if (!ctx) return;
      if (!hum) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.Q.value = 6;
        const gain = ctx.createGain();
        gain.gain.value = 0;
        const panner = ctx.createStereoPanner?.() ?? ctx.createGain();
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(panner);
        panner.connect(sfx);
        osc.start();
        hum = { osc, filter, gain, panner };
      }
      const now = ctx.currentTime;
      const loud = speed > 300 ? Math.min(0.16, ((speed - 300) / 6000) * volume * 2.4) : 0;
      hum.osc.frequency.setTargetAtTime(45 + speed * 0.09, now, 0.04);
      hum.filter.frequency.setTargetAtTime(180 + speed * 0.9, now, 0.04);
      hum.gain.gain.setTargetAtTime(loud, now, 0.05);
      hum.panner.pan?.setTargetAtTime(Math.max(-1, Math.min(1, pan)), now, 0.04);
    }

    /* ---------- Music: a looping groove that builds with the action ---------- */

    // intensity 0: menu, 1: match, 2: heated rally or match point.
    function playStep(at) {
      const [bass, chord] = BARS[Math.floor(step / 16) % BARS.length];
      const beat = step % 16;
      const bus = music;
      if (beat === 0) {
        for (const f of chord) tone(f, STEP * 15, { type: 'triangle', gain: 0.045, attack: 0.3, at, bus });
        tone(bass, STEP * 14, { gain: 0.22, attack: 0.02, at, bus });
      }
      if (intensity === 0) {
        if (beat % 4 === 2) tone(chord[(beat >> 2) % 3] * 2, STEP * 3, { type: 'sine', gain: 0.05, at, bus });
        return;
      }
      if (beat % 4 === 0) tone(120, 0.14, { to: 40, gain: 0.5, at, bus });
      if (beat % 4 === 2) noise(0.05, { filter: 'highpass', from: 7000, gain: 0.12, at, bus });
      if (beat % 2 === 0 && beat % 4 !== 0) tone(bass * 2, STEP * 1.6, { type: 'sawtooth', gain: 0.07, at, bus });
      if (intensity < 2) return;
      if (beat === 4 || beat === 12) noise(0.12, { from: 1500, q: 0.7, gain: 0.22, at, bus });
      if (beat % 2 === 1) noise(0.03, { filter: 'highpass', from: 9000, gain: 0.07, at, bus });
      tone(chord[[0, 1, 2, 1][beat % 4]] * 4, STEP * 0.9, { type: 'square', gain: 0.022, at, bus });
    }

    function schedule() {
      if (!ctx || ctx.state !== 'running') return;
      if (nextNote < ctx.currentTime) nextNote = ctx.currentTime + 0.05;
      while (nextNote < ctx.currentTime + 0.15) {
        playStep(nextNote);
        nextNote += STEP;
        step++;
      }
    }

    function startMusic() {
      if (ctx && !timer) timer = setInterval(schedule, 40);
    }

    function setVolume(kind, value) {
      levels[kind] = value;
      const bus = kind === 'sfx' ? sfx : music;
      if (bus) bus.gain.value = value;
    }

    return {
      ...sounds,
      unlock,
      startMusic,
      setHum,
      setVolume,
      setIntensity(value) { intensity = value; },
    };
  };
})();
