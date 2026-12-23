// Ball physics and sword hits, with no rendering dependencies.
// Arcade feel: floaty rise, heavier fall, curveballs, and a dodgeball-style rally with the dummy.
(() => {
  const G1 = (window.G1 = window.G1 || {});
  const { vec, add, dot, length, sphereTrace } = G1.movement;

  const CONFIG = {
    radius: 16,
    gravity: 380, // while rising...
    fallGravity: 540, // ...and heavier on the way down, so it lands with weight
    drag: 0.0001, // air resistance grows with speed
    linearDrag: 0.04,
    restitution: 0.72, // share of speed kept when bouncing straight off a surface
    bounceFriction: 0.14, // share of sliding speed lost on each bounce
    rollFriction: 0.5,
    rollStop: 30,
    restSpeed: 60, // slower impacts than this stop bouncing
    maxSpeed: 2200,
    power: [540, 700, 920], // light, medium, heavy
    baseBonus: 1.35, // multiplier for a hit right at the guard...
    tipBonus: 0.7, // ...fading to this at the tip
    incomingKeep: 0.6, // share of an incoming ball's speed that is sent back
    slowSpeed: 300, // below this the old velocity counts for less, down to nothing at rest
    tipStart: 0.5, // hits on the outer part of the blade curve
    curveBulge: 0.45, // sideways speed of a curveball, as a share of its speed
    assistAngle: 0.45, // radians: shots this close to a target get nudged toward it
    assistStrength: 0.6, // share of the error that aim assist removes
  };

  const scale = (a, s) => vec(a.x * s, a.y * s, a.z * s);
  const normalize = (a) => scale(a, 1 / (length(a) || 1));

  const createBall = (pos) => ({
    pos: vec(pos.x, pos.y, pos.z),
    vel: vec(),
    onGround: false,
    curve: null, // { accel, time } while curving
    held: null, // set while the sword is gripping it
    impactNormal: vec(0, 1, 0), // surface of the last hard bounce
  });

  // Advance one tick. Returns the hardest surface impact speed, if any.
  function step(ball, brushes, dt, cfg = CONFIG) {
    if (ball.held) return 0;
    ball.vel = scale(ball.vel, 1 / (1 + (cfg.drag * length(ball.vel) + cfg.linearDrag) * dt));
    const gravity = ball.curve?.gravity ?? (ball.vel.y > 0 ? cfg.gravity : cfg.fallGravity);
    ball.vel.y -= gravity * dt;
    if (ball.curve) {
      const t = Math.min(dt, ball.curve.time);
      ball.vel = add(ball.vel, ball.curve.accel, t);
      ball.curve.time -= t;
      if (ball.curve.time <= 0) ball.curve = null;
    }

    let timeLeft = dt;
    let impact = 0;
    for (let bounce = 0; bounce < 4 && timeLeft > 0; bounce++) {
      const tr = sphereTrace(brushes, ball.pos, add(ball.pos, ball.vel, timeLeft), cfg.radius);
      if (tr.startSolid) { ball.pos.y += 1; ball.vel = vec(); break; }
      ball.pos = tr.end;
      if (!tr.normal) break;
      timeLeft *= 1 - tr.fraction;
      const into = dot(ball.vel, tr.normal);
      const sliding = add(ball.vel, tr.normal, -into);
      if (-into > cfg.restSpeed) {
        impact = Math.max(impact, -into);
        ball.impactNormal = tr.normal;
        ball.vel = add(scale(sliding, 1 - cfg.bounceFriction), tr.normal, -into * cfg.restitution);
        ball.curve = null;
      } else {
        ball.vel = sliding;
      }
    }

    const below = sphereTrace(brushes, ball.pos, add(ball.pos, vec(0, -1, 0)), cfg.radius);
    ball.onGround = !!below.normal && below.normal.y > 0.7 && ball.vel.y <= cfg.restSpeed;
    const speed = length(ball.vel);
    if (ball.onGround) {
      ball.curve = null;
      if (speed > 0) {
        ball.vel = scale(ball.vel, Math.max(0, speed - (cfg.rollFriction * speed + cfg.rollStop) * dt) / speed);
      }
    }
    if (speed > cfg.maxSpeed) ball.vel = scale(ball.vel, cfg.maxSpeed / speed);
    return impact;
  }

  // Closest point to p on the segment a-b; u is how far along it that is.
  function closestOnSegment(p, a, b) {
    const ab = add(b, a, -1);
    const u = Math.max(0, Math.min(1, dot(add(p, a, -1), ab) / (dot(ab, ab) || 1)));
    const point = add(a, ab, u);
    return { point, u, distance: length(add(p, point, -1)) };
  }

  // Closest approach of segments a-b and c-d, with u measured along a-b.
  function segmentDistance(a, b, c, d) {
    let best = null;
    let on = closestOnSegment(a, c, d).point;
    for (let i = 0; i < 4; i++) {
      const first = closestOnSegment(on, a, b);
      const second = closestOnSegment(first.point, c, d);
      on = second.point;
      best = { u: first.u, distance: second.distance };
    }
    return best;
  }

  // The player's body shoves the ball instead of passing through it.
  function push(ball, player, height, brushes, cfg = CONFIG) {
    if (ball.held) return;
    const half = 16;
    const { point } = closestOnSegment(ball.pos,
      add(player.pos, vec(0, half, 0)), add(player.pos, vec(0, height - half, 0)));
    const away = add(ball.pos, point, -1);
    if (length(away) >= half + cfg.radius) return;
    away.y = Math.max(0, away.y);
    if (length(away) === 0) return;
    const n = normalize(away);
    ball.pos = sphereTrace(brushes, ball.pos, add(point, n, half + cfg.radius), cfg.radius).end;
    const closing = dot(add(ball.vel, player.vel, -1), n);
    if (closing < 0) ball.vel = add(ball.vel, n, -closing * 1.1);
  }

  // The ball flies where the sword was going, blended with where you are looking.
  const hitDirection = (swing, look) =>
    normalize(add(add(scale(normalize(swing), 0.75), look, 0.65), vec(0, 1, 0), 0.1));

  // weight: 0 light, 1 medium, 2 heavy. u: where on the blade, 0 = base, 1 = tip.
  function hit(ball, direction, weight, u, cfg = CONFIG) {
    const strength = cfg.power[weight] * (cfg.baseBonus + (cfg.tipBonus - cfg.baseBonus) * u);
    // A slow ball's own motion matters less, and a still one is completely overridden.
    const old = scale(ball.vel, Math.min(1, length(ball.vel) / cfg.slowSpeed));
    const current = dot(old, direction);
    const sideways = add(old, direction, -current);
    const speed = strength + (current < 0 ? -current * cfg.incomingKeep : current * 0.4);
    ball.vel = add(scale(direction, speed), sideways, 0.25);
    const total = length(ball.vel);
    if (total > cfg.maxSpeed) ball.vel = scale(ball.vel, cfg.maxSpeed / total);
    ball.onGround = false;
    ball.curve = null;
    return length(ball.vel);
  }

  // The sword checks the ball for a moment before it is launched.
  function grab(ball) {
    ball.held = { velocity: ball.vel, onGround: ball.onGround };
    ball.vel = vec();
    ball.curve = null;
  }

  // Send a gripped ball off, using the velocity it had when caught. With a target (where you were
  // looking when you struck it), an outer-blade hit curves out the way you swung and back onto it.
  // clearance is the room below the ball.
  function launch(ball, swing, look, weight, u, target, clearance = Infinity, cfg = CONFIG) {
    if (ball.held) ball.vel = ball.held.velocity;
    ball.held = null;
    const speed = hit(ball, hitDirection(swing, look), weight, u, cfg);
    if (target && u >= cfg.tipStart) curveTo(ball, target, speed, swing, clearance, cfg);
    return speed;
  }

  // Vertical speed that climbs dy in `time`, under the two different gravities.
  function riseSpeed(dy, time, cfg) {
    const heightAt = (vy) => {
      if (vy <= 0) return vy * time - (cfg.fallGravity * time * time) / 2;
      const apex = vy / cfg.gravity;
      if (time <= apex) return vy * time - (cfg.gravity * time * time) / 2;
      return (vy * vy) / (2 * cfg.gravity) - (cfg.fallGravity * (time - apex) ** 2) / 2;
    };
    let low = -5000;
    let high = 5000;
    for (let i = 0; i < 40; i++) {
      const middle = (low + high) / 2;
      if (heightAt(middle) < dy) low = middle;
      else high = middle;
    }
    return low;
  }

  const flightTime = (from, to, speed) => Math.max(0.2, length(add(to, from, -1)) / speed);

  // Set the velocity so the ball arrives at target, allowing for gravity and drag.
  function aimAt(ball, target, speed, cfg = CONFIG) {
    const to = add(target, ball.pos, -1);
    const time = flightTime(ball.pos, target, speed);
    const boost = 1 + ((cfg.drag * speed + cfg.linearDrag) * time) / 2;
    ball.vel = vec((to.x / time) * boost, riseSpeed(to.y, time, cfg) * boost, (to.z / time) * boost);
    ball.curve = null;
    ball.onGround = false;
  }

  // The ball bulges out in the swing's direction, then bends back onto the target.
  function curveTo(ball, target, speed, swing, clearance, cfg = CONFIG) {
    const to = add(target, ball.pos, -1);
    const along = normalize(to);
    let side = add(swing, along, -dot(swing, along));
    if (length(side) < 0.2) side = vec(-along.z, 0, along.x); // swung straight at the target
    side = normalize(side);
    const time = flightTime(ball.pos, target, speed);
    const sideSpeed = cfg.curveBulge * speed;
    // No room to dip underneath (e.g. an overhead on a ball on the floor): arc over the top.
    if ((-side.y * sideSpeed * time) / 4 > clearance) side.y = -side.y;
    // While curving, one gravity for rising and falling so it comes back exactly. Vertical curves
    // drop it, or gravity's own arc would hide the dip or loft.
    const gravity = ((cfg.gravity + cfg.fallGravity) / 2) * (1 - Math.abs(side.y));
    const boost = 1 + ((cfg.drag * speed + cfg.linearDrag) * time) / 2;
    const straight = vec(to.x / time, to.y / time + (gravity * time) / 2, to.z / time);
    ball.vel = add(scale(straight, boost), side, sideSpeed);
    ball.curve = { accel: scale(side, (-2 * sideSpeed) / time), time, gravity };
    ball.onGround = false;
  }

  // Subtle help: a shot already heading roughly at the target is nudged toward it.
  function assist(ball, target, targetVel = vec(), cfg = CONFIG) {
    const flat = Math.hypot(ball.vel.x, ball.vel.z);
    if (flat < 100) return false;
    const time = Math.hypot(target.x - ball.pos.x, target.z - ball.pos.z) / flat;
    const lead = add(target, vec(targetVel.x, 0, targetVel.z), Math.min(time, 1) * 0.5);
    const heading = Math.atan2(ball.vel.z, ball.vel.x);
    const wanted = Math.atan2(lead.z - ball.pos.z, lead.x - ball.pos.x);
    const error = Math.atan2(Math.sin(wanted - heading), Math.cos(wanted - heading));
    if (Math.abs(error) > cfg.assistAngle || time > 3) return false;
    const turned = heading + error * cfg.assistStrength;
    ball.vel.x = Math.cos(turned) * flat;
    ball.vel.z = Math.sin(turned) * flat;
    ball.vel.y += (riseSpeed(lead.y - ball.pos.y, Math.max(0.1, time), cfg) - ball.vel.y) * cfg.assistStrength;
    return true;
  }

  // Height at which the ball will cross the net's plane, or Infinity if it won't.
  function crossingHeight(ball, netX, cfg = CONFIG) {
    const trial = {
      ...ball, pos: { ...ball.pos }, vel: { ...ball.vel }, held: null,
      curve: ball.curve && { ...ball.curve },
    };
    const start = trial.pos.x - netX;
    for (let i = 0; i < 300; i++) {
      step(trial, [], 1 / 66, cfg);
      if ((trial.pos.x - netX) * start <= 0) return trial.pos.y;
    }
    return Infinity;
  }

  // Clear where the ball's near side would first touch the net, and across the top of it.
  function clearsNet(ball, net, cfg) {
    const side = Math.sign(ball.pos.x - net.x);
    const face = net.x + side * (cfg.radius + 3);
    const touches = (ball.pos.x - face) * side > 0 && crossingHeight(ball, face, cfg) < net.top + cfg.radius;
    return !touches && crossingHeight(ball, net.x, cfg) >= net.top + cfg.radius + 12;
  }

  // Add just enough loft to get over the net, keeping the direction it was hit. A curve still
  // comes back down to its target.
  function clearNet(ball, net, cfg = CONFIG) {
    if (clearsNet(ball, net, cfg)) return false;
    const vy = ball.vel.y;
    const { curve } = ball;
    const loft = (extra) => {
      ball.vel.y = vy + extra;
      if (curve) ball.curve = { ...curve, accel: add(curve.accel, vec(0, 1, 0), (-2 * extra) / curve.time) };
    };
    let low = 0;
    let high = 900; // right up against the net it may still clip it
    for (let i = 0; i < 12; i++) {
      const middle = (low + high) / 2;
      loft(middle);
      if (clearsNet(ball, net, cfg)) high = middle;
      else low = middle;
    }
    loft(high);
    ball.onGround = false;
    return true;
  }

  // A hard return onto a target: straight if that clears the net, otherwise a topspin drive that
  // loops over it and dives. Near the net it hangs longer, so the dive isn't impossibly steep.
  function drive(ball, target, speed, net, cfg = CONFIG) {
    aimAt(ball, target, speed, cfg);
    if (!net || (ball.pos.x - net.x) * (target.x - net.x) >= 0 || clearsNet(ball, net, cfg)) return;
    const side = Math.sign(ball.pos.x - net.x) || 1;
    // Right up against the net there's no room to get over: scoop it back off first.
    if (Math.abs(ball.pos.x - net.x) < 80) ball.pos.x = net.x + side * 80;
    const to = add(target, ball.pos, -1);
    const face = net.x + side * (cfg.radius + 3);
    const f = Math.max(0.05, Math.min(0.95, (face - ball.pos.x) / to.x)); // share of the way to the net
    const rise = Math.max(0, net.top + cfg.radius + 16 - ball.pos.y - f * to.y);
    const time = Math.max(flightTime(ball.pos, target, speed), Math.sqrt((2 * rise) / (4000 * f * (1 - f))));
    const gravity = Math.max(cfg.fallGravity, (2 * rise) / (time * time * f * (1 - f)));
    const boost = 1 + ((cfg.drag * speed + cfg.linearDrag) * time) / 2;
    ball.vel = vec((to.x / time) * boost, (to.y / time + (gravity * time) / 2) * boost, (to.z / time) * boost);
    ball.curve = { accel: vec(0, -gravity, 0), time, gravity: 0, dip: true };
    ball.onGround = false;
    clearNet(ball, net, cfg);
  }

  // Lob the ball back at a target, as the dummy does in a rally.
  function sendBack(ball, target, incoming, cfg = CONFIG) {
    aimAt(ball, target, Math.max(500, Math.min(1100, incoming)), cfg);
  }

  G1.ball = {
    CONFIG, createBall, step, push, hit, grab, launch, aimAt, drive, clearNet, crossingHeight,
    assist, sendBack, hitDirection, closestOnSegment, segmentDistance,
  };
})();
