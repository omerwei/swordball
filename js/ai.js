// The AI opponent's decisions, with no rendering dependencies.
// It works out where to stand, when to swing and where to send the ball; game.js carries it out.
(() => {
  const G1 = (window.G1 = window.G1 || {});
  const { vec, add, dot, length } = G1.movement;

  const DIFFICULTY = {
    easy: {
      reaction: 0.45, accuracy: 0.55, aimError: 0.28, speed: 0.7, windup: 0.65, cooldown: 1.2,
      weights: [0.75, 0.25, 0], curve: 0, jump: 0.3, parry: 0.2, drive: 600,
    },
    normal: {
      reaction: 0.28, accuracy: 0.75, aimError: 0.14, speed: 0.88, windup: 0.45, cooldown: 0.75,
      weights: [0.4, 0.45, 0.15], curve: 0.15, jump: 0.6, parry: 0.5, drive: 780,
    },
    hard: {
      reaction: 0.14, accuracy: 0.92, aimError: 0.05, speed: 1.02, windup: 0.32, cooldown: 0.45,
      weights: [0.2, 0.45, 0.35], curve: 0.35, jump: 0.9, parry: 0.72, drive: 920,
    },
  };
  const SWING_REACH = 105; // ball within this of the chest can be struck
  const MELEE_REACH = 90;

  const flat = (v) => vec(v.x, 0, v.z);
  const flatDistance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const normalize = (a) => {
    const len = length(a) || 1;
    return vec(a.x / len, a.y / len, a.z / len);
  };
  const yawToward = (from, to) => Math.atan2(-(to.x - from.x), -(to.z - from.z));

  // overrides give an opponent its own style on top of a difficulty.
  function createBrain(level, random = Math.random, overrides = {}) {
    return { level, params: { ...DIFFICULTY[level], ...overrides }, random, history: [], swing: null, cooldown: 1 };
  }

  // A reflex block for a ball about to hit. Decided once per approach; faster balls are harder.
  function tryParry(brain, ball, chest) {
    const speed = length(ball.vel);
    const to = add(chest, ball.pos, -1);
    const t = dot(to, ball.vel) / (speed * speed || 1);
    const closing = speed > 420 && t > 0 && length(add(to, ball.vel, -t)) < 45;
    if (!closing || ball.owner === 'bot') {
      if (!closing) brain.judged = false;
      return false;
    }
    if (t > 0.07 || brain.judged || ball.held) return false;
    brain.judged = true;
    const chance = brain.params.parry * Math.max(0.3, Math.min(1.2, 1.6 - speed / 1500));
    return brain.random() < chance;
  }

  const pickWeight = (weights, r) => (r < weights[0] ? 0 : r < weights[0] + weights[1] ? 1 : 2);

  // Keep a point on the floor, away from the edges.
  function onStage(point, arena, margin) {
    const limit = arena.half - margin;
    return vec(
      Math.max(arena.center.x - limit, Math.min(arena.center.x + limit, point.x)), point.y,
      Math.max(arena.center.z - limit, Math.min(arena.center.z + limit, point.z)));
  }

  // One tick. Returns { cmd, event }; event is a swing starting or landing.
  function think(brain, bot, ball, target, arena, dt) {
    const p = brain.params;
    const cmd = {
      forward: 0, side: 0, yaw: brain.yaw ?? 0, jump: false, duck: false, slam: false,
      sprint: false, autoHop: false, noAirJump: false,
    };

    // React to where the ball was a moment ago.
    brain.history.push({ pos: { ...ball.pos }, vel: { ...ball.vel } });
    while (brain.history.length > Math.ceil(p.reaction / dt) + 1) brain.history.shift();
    const seen = brain.history[0];
    const chest = add(bot.pos, vec(0, 40, 0));

    const off = Math.abs(bot.pos.x - arena.center.x) > arena.half || Math.abs(bot.pos.z - arena.center.z) > arena.half;
    // With a net, the AI stays on its own side of it.
    const { net } = arena;
    brain.side ??= net ? Math.sign(bot.pos.x - net.x) || 1 : 0;
    const mine = (point) => !net || (point.x - net.x) * brain.side >= 0;
    if (off || bot.pos.y < arena.center.y - 5) {
      // Recover: head back to its own half, double jump and grab the edge.
      const home = vec(arena.center.x + (brain.side * arena.half) / 2, 0, arena.center.z);
      cmd.yaw = yawToward(bot.pos, home);
      cmd.forward = 1;
      cmd.jump = bot.vel.y < 0 && brain.random() < 0.5;
      brain.yaw = cmd.yaw;
      return { cmd, event: null };
    }

    if (tryParry(brain, ball, chest)) {
      // Shown as the tail of a quick swipe.
      brain.swing = { t: p.windup, kind: 'parry', weight: 0, side: brain.random() < 0.5 ? -1 : 1, done: true };
      brain.cooldown = Math.min(brain.cooldown, p.cooldown * 0.5);
      return { cmd, event: { type: 'parry' } };
    }

    const toBot = add(chest, seen.pos, -1);
    const ballSpeed = length(seen.vel);
    const incoming = ballSpeed > 250 && dot(normalize(seen.vel), normalize(toBot)) > 0.75;

    // Where a lob will come down to chest height.
    const landing = () => {
      const drop = seen.vel.y * seen.vel.y + 2 * 450 * (seen.pos.y - chest.y);
      const t = drop > 0 ? Math.max(0, (seen.vel.y + Math.sqrt(drop)) / 450) : 0;
      return add(seen.pos, flat(seen.vel), Math.min(t, 2.5));
    };

    let goal;
    if (net && !mine(seen.pos)) {
      // Wait for it: under where it's coming down, or ready in the middle of the court.
      const lands = seen.vel.x * brain.side > 0 ? landing() : null;
      goal = lands && mine(lands) ? lands : vec(net.x + brain.side * 300, 0, seen.pos.z);
    } else if (incoming) {
      // Stand where the ball is heading.
      const t = Math.max(0, dot(toBot, seen.vel) / (ballSpeed * ballSpeed));
      goal = add(seen.pos, seen.vel, Math.min(t, 1.5));
    } else {
      // Get behind the ball, relative to the opponent.
      const aim = normalize(flat(add(target.pos, seen.pos, -1)));
      goal = add(add(seen.pos, aim, -55), flat(seen.vel), 0.2);
    }
    goal = onStage(goal, arena, 90);
    if (net && (goal.x - net.x) * brain.side < 40) goal.x = net.x + brain.side * 40;

    const distance = flatDistance(bot.pos, goal);
    const ballAway = flatDistance(bot.pos, ball.pos);
    cmd.yaw = yawToward(bot.pos, ballAway < 250 ? ball.pos : target.pos);
    brain.yaw = cmd.yaw;
    if (distance > 12) {
      const d = normalize(flat(add(goal, bot.pos, -1)));
      cmd.forward = -Math.sin(cmd.yaw) * d.x - Math.cos(cmd.yaw) * d.z;
      cmd.side = Math.cos(cmd.yaw) * d.x - Math.sin(cmd.yaw) * d.z;
      cmd.sprint = distance > 220;
    }
    if (bot.onGround && ballAway < 110 && seen.pos.y - bot.pos.y > 90 && brain.random() < p.jump * dt * 6) {
      cmd.jump = true;
    }
    // Spikers leap early at anything floating near the net.
    if (p.spike && net && bot.onGround && ballAway < 220 && mine(seen.pos) && seen.pos.y > net.top + 40
      && brain.random() < p.spike * dt * 5) {
      cmd.jump = true;
    }

    let event = null;
    brain.cooldown -= dt;
    const gap = (point) => length(add(point, chest, -1));
    // It can't reach under the net, only over it.
    const reachable = mine(ball.pos) || ball.pos.y > (net?.top ?? 0);
    if (!brain.swing && brain.cooldown <= 0 && !ball.held) {
      const soon = add(seen.pos, seen.vel, p.windup);
      if (reachable && (gap(soon) < SWING_REACH || gap(ball.pos) < SWING_REACH * 0.8)) {
        brain.swing = {
          t: 0, kind: 'ball', weight: pickWeight(p.weights, brain.random()),
          side: brain.random() < 0.5 ? -1 : 1, miss: brain.random() > p.accuracy, done: false,
        };
      } else if (mine(target.pos) && flatDistance(bot.pos, target.pos) < MELEE_REACH && brain.random() < dt * 2) {
        brain.swing = { t: 0, kind: 'melee', weight: 0, side: 1, miss: false, done: false };
      }
      if (brain.swing) event = { type: 'windup', swing: brain.swing };
    }

    const swing = brain.swing;
    if (swing) {
      swing.t += dt;
      if (!swing.done && swing.t >= p.windup) {
        swing.done = true;
        if (swing.kind === 'ball' && !swing.miss && !ball.held && reachable && gap(ball.pos) < SWING_REACH + 10) {
          const curve = brain.random() < p.curve;
          const aimAt = add(add(target.pos, vec(0, 36, 0)), flat(target.vel), 0.25);
          const error = (brain.random() - 0.5) * 2 * p.aimError;
          const from = flat(add(aimAt, ball.pos, -1));
          const cos = Math.cos(error);
          const sin = Math.sin(error);
          event = {
            type: 'hit', weight: swing.weight, side: swing.side,
            u: curve ? 0.5 + brain.random() * 0.5 : brain.random() * 0.45,
            aim: vec(ball.pos.x + from.x * cos - from.z * sin, aimAt.y, ball.pos.z + from.x * sin + from.z * cos),
          };
        } else if (swing.kind === 'melee' && flatDistance(bot.pos, target.pos) < MELEE_REACH + 10
          && Math.abs(bot.pos.y - target.pos.y) < 60) {
          event = { type: 'melee' };
        }
      }
      if (swing.t >= p.windup + 0.35) {
        brain.swing = null;
        brain.cooldown = p.cooldown;
      }
    }
    return { cmd, event };
  }

  G1.ai = { DIFFICULTY, createBrain, think };
})();
