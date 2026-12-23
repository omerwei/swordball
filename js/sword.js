// Mordhau / Chivalry 2 style swing control, with no rendering dependencies.
// An angle is the direction the blade travels across the screen: 0 = rightward, PI/2 = upward.
(() => {
  const G1 = (window.G1 = window.G1 || {});

  // Seconds per phase. Holding the button longer turns a light swing into a medium, then a heavy.
  // A cut whips into the slicing position, carries the blade through it, then snaps out.
  const WEIGHTS = ['light', 'medium', 'heavy'];
  const TIMING = {
    light: { windup: 0.3, whip: 0.07, slice: 0.07, follow: 0.1, recovery: 0.38 },
    medium: { windup: 0.65, whip: 0.075, slice: 0.08, follow: 0.115, recovery: 0.45 },
    heavy: { windup: 1.15, whip: 0.08, slice: 0.09, follow: 0.13, recovery: 0.55 },
  };
  const HOLDS = [0, 0.2, 0.55]; // button held this long reaches each weight
  const SLICE_START = 0.3; // how far along the cut the slicing position begins and ends
  const SLICE_END = 0.7;
  const AIM_GRACE = 0.18; // mouse movement this soon after a click still picks the direction
  const AIM_COUNTS = 8; // movement since the click needed to override the aim
  const DRAG_TIME = 0.25; // longest time dragging can add to the slicing position
  const DRAG_ANGLE = Math.PI / 2; // turning this far with the swing adds all of it
  const FLICK_COUNTS = 6; // recent mouse movement needed to pick a new direction
  const FLICK_MEMORY = 0.08; // seconds
  // Guard: the parry window, the full commitment of a missed one, and what follows a feint.
  const PARRY = { window: 0.3, whiff: 0.45, feint: 0.2, riposte: 0.7, riposteWindup: 0.13 };

  const createSword = () => ({
    phase: 'idle',
    time: 0, // seconds in this phase (in release: in this stage of the cut)
    progress: 0, // 0..1 through this phase; never goes backwards
    stage: 0, // of the cut: 0 = whip, 1 = slice, 2 = follow-through
    aim: Math.PI, // direction the next swing will take
    angle: Math.PI, // direction of the current swing
    weight: 0, // 0 light, 1 medium, 2 heavy
    charging: false, // button held since the click that started this swing
    queued: null,
    queuedCharging: false,
    grace: 0, // time left to aim after the latest click
    graceX: 0,
    graceY: 0,
    travel: 0, // radians turned along the swing since it started
    drag: 0, // furthest that travel has reached
    swings: 0,
    flickX: 0,
    flickY: 0,
    riposte: 0, // time left, after a successful parry, for a quick counter-attack
    riposting: false,
    recovery: null, // overrides the weight's recovery time
  });

  // radiansPerCount converts mouse counts into how far the view turns.
  function look(s, dx, dy, radiansPerCount) {
    s.flickX += dx;
    s.flickY -= dy;
    if (Math.hypot(s.flickX, s.flickY) >= FLICK_COUNTS) s.aim = Math.atan2(s.flickY, s.flickX);
    if (s.grace > 0) {
      // Still aiming: this movement steers the swing just clicked and doesn't count as drag.
      s.graceX += dx;
      s.graceY -= dy;
      if (Math.hypot(s.graceX, s.graceY) < AIM_COUNTS) return;
      const angle = Math.atan2(s.graceY, s.graceX);
      if (s.queued !== null) s.queued = angle;
      else if (s.phase === 'windup') s.angle = angle;
    } else if (s.phase === 'windup' || s.phase === 'release') {
      s.travel += (dx * Math.cos(s.angle) - dy * Math.sin(s.angle)) * radiansPerCount;
      s.drag = Math.max(s.drag, s.travel); // net distance, so shaking the mouse adds nothing
    }
  }

  function enter(s, phase) {
    s.phase = phase;
    s.time = 0;
    s.progress = 0;
    s.stage = 0;
  }

  function start(s, angle, charging) {
    enter(s, 'windup');
    s.angle = angle;
    s.weight = 0;
    s.charging = charging;
    s.queued = null;
    s.travel = 0;
    s.drag = 0;
    s.swings++;
    s.riposting = s.riposte > 0;
    s.riposte = 0;
    s.recovery = null;
  }

  function openGrace(s) {
    s.grace = AIM_GRACE;
    s.graceX = 0;
    s.graceY = 0;
  }

  function recover(s, time) {
    enter(s, 'recovery');
    s.recovery = time;
    s.charging = false;
    s.queued = null;
  }

  // Right click: cancel a windup (feint), or raise the sword to parry.
  function guard(s) {
    if (s.phase === 'windup') {
      recover(s, PARRY.feint);
      return 'feint';
    }
    if (s.phase === 'idle' || (s.phase === 'recovery' && s.riposte > 0)) {
      enter(s, 'parry');
      s.recovery = null;
      return 'parry';
    }
    return null;
  }

  const parrying = (s) => s.phase === 'parry' && s.time < PARRY.window;

  // The parry landed: you can attack or guard again at once, and a quick attack comes out fast.
  function parried(s) {
    recover(s, 0.25);
    s.riposte = PARRY.riposte;
  }

  // Button pressed.
  function attack(s) {
    if (s.phase === 'parry' && parrying(s)) return;
    if (s.phase === 'idle' || s.phase === 'recovery' || s.phase === 'parry') {
      start(s, s.aim, true);
      openGrace(s);
    } else if (s.phase === 'release') {
      s.queued = s.aim; // combo: chains as soon as this cut ends
      s.queuedCharging = true;
      openGrace(s);
    }
  }

  // Button let go.
  function letGo(s) {
    s.charging = false;
    s.queuedCharging = false;
  }

  const timing = (s) => TIMING[WEIGHTS[s.weight]];

  // Seconds the current phase (or stage of the cut) lasts.
  function duration(s) {
    const t = timing(s);
    if (s.phase === 'parry') return PARRY.whiff;
    if (s.phase === 'recovery') return s.recovery ?? t.recovery;
    // A tapped riposte skips most of the windup.
    if (s.phase === 'windup' && s.riposting && !s.charging && s.weight === 0) {
      return Math.max(PARRY.riposteWindup, s.time + 1e-6);
    }
    if (s.phase !== 'release') return t[s.phase];
    if (s.stage === 0) return t.whip;
    if (s.stage === 2) return t.follow;
    return t.slice + DRAG_TIME * Math.min(1, s.drag / DRAG_ANGLE);
  }

  // Advance within the current stage. In release, progress is how far the blade is along the cut.
  function advance(s, step, length) {
    const fraction = step / (length - s.time);
    s.time += step;
    const k = Math.min(1, s.time / length);
    if (s.phase !== 'release') s.progress += (1 - s.progress) * fraction;
    else if (s.stage === 0) s.progress = SLICE_START * k * k; // accelerate into the strike
    else if (s.stage === 1) s.progress += (SLICE_END - s.progress) * fraction;
    else s.progress = SLICE_END + (1 - SLICE_END) * (1 - (1 - k) * (1 - k));
  }

  function update(s, dt) {
    const fade = Math.exp(-dt / FLICK_MEMORY);
    s.flickX *= fade;
    s.flickY *= fade;
    s.grace = Math.max(0, s.grace - dt);
    s.riposte = Math.max(0, s.riposte - dt);
    let left = dt;
    while (left > 0 && s.phase !== 'idle') {
      // Each threshold comes before the previous weight's windup ends, so charging never misses.
      while (s.phase === 'windup' && s.charging && s.weight < 2 && s.time + left >= HOLDS[s.weight + 1]) s.weight++;
      const length = duration(s);
      const remaining = length - s.time;
      if (left < remaining) {
        advance(s, left, length);
        return;
      }
      left -= remaining;
      if (s.phase === 'windup') enter(s, 'release');
      else if (s.phase === 'recovery') enter(s, 'idle');
      else if (s.phase === 'parry') recover(s, 0.2);
      else if (s.stage < 2) {
        advance(s, remaining, length);
        s.stage++;
        s.time = 0;
      } else if (s.queued !== null) start(s, s.queued, s.queuedCharging);
      else {
        enter(s, 'recovery');
        s.recovery = null;
      }
    }
  }

  const progress = (s) => s.progress;

  G1.sword = {
    WEIGHTS, TIMING, HOLDS, AIM_GRACE, DRAG_TIME, PARRY,
    createSword, look, attack, letGo, guard, parrying, parried, update, progress,
  };
})();
