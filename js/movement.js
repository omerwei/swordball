// Source-engine style player movement (after gamemovement.cpp) with Titanfall 2 style forgiveness:
// coyote time, jump buffering, double jump and mantling. Also a ground slam.
// No rendering dependencies. Units are Hammer units (roughly inches), Y is up,
// and player positions are at the feet.
(() => {
  const G1 = (window.G1 = window.G1 || {});

  const CONFIG = {
    tickRate: 66,
    gravity: 800,
    friction: 4,
    stopSpeed: 100,
    accelerate: 10,
    airAccelerate: 10,
    airSpeedCap: 60, // the small cap on air wish speed is what makes air strafing work
    airSteer: 2.5, // radians per second that forward input bends your flight path
    runSpeed: 250,
    sprintSpeed: 320,
    duckSpeedScale: 0.34,
    jumpHeight: 66,
    stepSize: 18,
    maxVelocity: 3500,
    halfWidth: 16,
    standHeight: 72,
    duckHeight: 54,
    standEye: 64,
    duckEye: 46,
    duckTime: 0.2,
    nonJumpVelocity: 140,
    walkableNormal: 0.7,
    // Forgiveness
    coyoteTime: 0.15, // can still jump this long after walking off a ledge
    jumpBufferTime: 0.15, // a jump pressed this early fires on landing
    landingGrace: 0.08, // no friction right after landing, so hops keep speed
    airJumps: 1,
    doubleJumpHeight: 100,
    slamSpeed: 1200, // downward speed of a ground slam
    mantleReach: 68, // highest ledge above your feet that you can climb
    mantleTime: 0.25,
  };

  const DIST_EPSILON = 0.03125;

  const vec = (x = 0, y = 0, z = 0) => ({ x, y, z });
  const copy = (a) => vec(a.x, a.y, a.z);
  const add = (a, b, s = 1) => vec(a.x + b.x * s, a.y + b.y * s, a.z + b.z * s);
  const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
  const cross = (a, b) => vec(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
  const length = (a) => Math.hypot(a.x, a.y, a.z);

  /* ---------- Brushes: convex solids described by their planes ---------- */

  // A counter-clockwise convex (x, y) profile extruded from z0 to z1.
  function prism(profile, z0, z1, material) {
    const xs = profile.map((p) => p[0]);
    const ys = profile.map((p) => p[1]);
    const min = vec(Math.min(...xs), Math.min(...ys), z0);
    const max = vec(Math.max(...xs), Math.max(...ys), z1);
    // The axial planes double as the bevels that box-vs-brush clipping needs.
    const planes = [
      { n: vec(1, 0, 0), d: max.x }, { n: vec(-1, 0, 0), d: -min.x },
      { n: vec(0, 1, 0), d: max.y }, { n: vec(0, -1, 0), d: -min.y },
      { n: vec(0, 0, 1), d: max.z }, { n: vec(0, 0, -1), d: -min.z },
    ];
    profile.forEach(([ax, ay], i) => {
      const [bx, by] = profile[(i + 1) % profile.length];
      const len = Math.hypot(bx - ax, by - ay);
      const n = vec((by - ay) / len, (ax - bx) / len, 0);
      if (Math.abs(n.x) > 1e-6 && Math.abs(n.y) > 1e-6) planes.push({ n, d: n.x * ax + n.y * ay });
    });
    return { profile, z0, z1, min, max, planes, material };
  }

  const box = (x0, y0, z0, x1, y1, z1, material) =>
    prism([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], z0, z1, material);

  // Sweeps a shape's center from start to end against brushes grown by expand(normal).
  function sweep(brushes, from, to, expand) {
    let fraction = 1;
    let normal = null;
    let startSolid = false;

    for (const brush of brushes) {
      let enter = -1;
      let leave = 1;
      let hit = null;
      let startsOutside = false;
      let missed = false;
      for (const { n, d } of brush.planes) {
        const dist = d + expand(n);
        const d1 = dot(n, from) - dist;
        const d2 = dot(n, to) - dist;
        if (d1 > 0) startsOutside = true;
        if (d1 > 0 && (d2 >= DIST_EPSILON || d2 >= d1)) { missed = true; break; }
        if (d1 <= 0 && d2 <= 0) continue;
        if (d1 > d2) {
          const f = Math.max(0, (d1 - DIST_EPSILON) / (d1 - d2));
          if (f > enter) { enter = f; hit = n; }
        } else {
          leave = Math.min(leave, (d1 + DIST_EPSILON) / (d1 - d2), 1);
        }
      }
      if (missed) continue;
      if (!startsOutside) {
        startSolid = true;
        fraction = 0;
        normal = null;
        break;
      }
      if (hit && enter < leave && enter < fraction) {
        fraction = enter;
        normal = hit;
      }
    }
    return { fraction, normal, startSolid };
  }

  const along = (start, end, hit) => ({ ...hit, end: add(start, add(end, start, -1), hit.fraction) });

  // Sweeps the player hull (positions at the feet) and reports the first thing it hits.
  function trace(brushes, start, end, height, cfg = CONFIG) {
    const half = vec(cfg.halfWidth, height / 2, cfg.halfWidth);
    const hit = sweep(brushes, add(start, vec(0, half.y, 0)), add(end, vec(0, half.y, 0)),
      (n) => Math.abs(n.x) * half.x + Math.abs(n.y) * half.y + Math.abs(n.z) * half.z);
    return along(start, end, hit);
  }

  const sphereTrace = (brushes, start, end, radius) =>
    along(start, end, sweep(brushes, start, end, () => radius));

  /* ---------- Player ---------- */

  const createPlayer = (spawn, cfg = CONFIG) => ({
    pos: copy(spawn),
    vel: vec(),
    onGround: false,
    ducked: false,
    eye: cfg.standEye,
    oldJump: false,
    coyote: 0,
    jumpBuffer: 0,
    airJumps: cfg.airJumps,
    groundTime: 0,
    mantle: null,
    oldSlam: false,
    slamming: false,
    slamLanded: false, // true for the one tick a slam hits the ground
    knocked: 0, // seconds left of being knocked back
  });

  // Fling a player. Friction and steering barely act while knocked, so the hit carries.
  function knock(p, impulse, time = 0.5) {
    p.vel = add(p.vel, impulse);
    p.onGround = false;
    p.knocked = time;
    p.mantle = null;
    p.slamming = false;
    p.coyote = 0;
  }

  const height = (p, cfg) => (p.ducked ? cfg.duckHeight : cfg.standHeight);
  const flatSpeed = (v) => Math.hypot(v.x, v.z);
  const blocked = (brushes, pos, h, cfg) => trace(brushes, pos, pos, h, cfg).startSolid;
  const isWall = (tr) => !!tr.normal && Math.abs(tr.normal.y) < 0.1;

  function duck(p, cmd, brushes, dt, cfg) {
    const lift = cfg.standHeight - cfg.duckHeight;
    if (cmd.duck && !p.ducked) {
      p.ducked = true;
      if (!p.onGround) p.pos.y += lift; // pull the feet up: this is the crouch-jump
    } else if (!cmd.duck && p.ducked) {
      const target = p.onGround ? p.pos : add(p.pos, vec(0, -lift, 0));
      if (!trace(brushes, target, target, cfg.standHeight, cfg).startSolid) {
        p.ducked = false;
        p.pos = copy(target);
      }
    }
    const eye = p.ducked ? cfg.duckEye : cfg.standEye;
    const step = ((cfg.standEye - cfg.duckEye) / cfg.duckTime) * dt;
    // In the air the view changes instantly, cancelling out the hull shift above.
    p.eye = p.onGround ? p.eye + Math.max(-step, Math.min(step, eye - p.eye)) : eye;
  }

  function applyFriction(p, dt, cfg) {
    const speed = length(p.vel);
    if (speed < 0.1) return;
    const drop = Math.max(speed, cfg.stopSpeed) * cfg.friction * dt;
    const scale = Math.max(0, speed - drop) / speed;
    p.vel.x *= scale;
    p.vel.y *= scale;
    p.vel.z *= scale;
  }

  function accelerate(p, wishDir, wishSpeed, accel, speedCap, dt) {
    const addSpeed = Math.min(wishSpeed, speedCap) - dot(p.vel, wishDir);
    if (addSpeed <= 0) return;
    p.vel = add(p.vel, wishDir, Math.min(accel * wishSpeed * dt, addSpeed));
  }

  function clipVelocity(v, normal) {
    const out = add(v, normal, -dot(v, normal));
    const adjust = dot(out, normal);
    return adjust < 0 ? add(out, normal, -adjust) : out;
  }

  // Move along the velocity, sliding over whatever gets in the way.
  function slideMove(p, brushes, dt, cfg) {
    const primal = copy(p.vel);
    let original = copy(p.vel);
    let planes = [];
    let timeLeft = dt;

    for (let bump = 0; bump < 4 && length(p.vel) > 0; bump++) {
      const tr = trace(brushes, p.pos, add(p.pos, p.vel, timeLeft), height(p, cfg), cfg);
      if (tr.startSolid) { p.vel = vec(); return; }
      if (tr.fraction > 0) {
        p.pos = tr.end;
        original = copy(p.vel);
        planes = [];
      }
      if (tr.fraction === 1) break;
      timeLeft -= timeLeft * tr.fraction;
      planes.push(tr.normal);

      if (planes.length === 1 && !p.onGround) {
        p.vel = clipVelocity(original, planes[0]);
        original = copy(p.vel);
      } else {
        const fits = planes
          .map((n) => clipVelocity(original, n))
          .find((v, i) => planes.every((n, j) => i === j || dot(v, n) >= 0));
        if (fits) {
          p.vel = fits;
        } else if (planes.length === 2) {
          const crease = cross(planes[0], planes[1]);
          const len = length(crease) || 1;
          const along = dot(crease, p.vel) / len;
          p.vel = vec((crease.x / len) * along, (crease.y / len) * along, (crease.z / len) * along);
        } else {
          p.vel = vec();
        }
        // Stop rather than jitter backwards in corners.
        if (dot(p.vel, primal) <= 0) { p.vel = vec(); break; }
      }
    }
  }

  // Try the move both flat and from one step up, and keep whichever gets further.
  function stepMove(p, brushes, dt, cfg) {
    const start = copy(p.pos);
    const startVel = copy(p.vel);
    const h = height(p, cfg);
    const stepUp = vec(0, cfg.stepSize + DIST_EPSILON, 0);

    slideMove(p, brushes, dt, cfg);
    const flatPos = p.pos;
    const flatVel = p.vel;

    p.pos = trace(brushes, start, add(start, stepUp), h, cfg).end;
    p.vel = startVel;
    slideMove(p, brushes, dt, cfg);
    const down = trace(brushes, p.pos, add(p.pos, stepUp, -1), h, cfg);

    const travelled = (to) => Math.hypot(to.x - start.x, to.z - start.z);
    if (!down.normal || down.normal.y < cfg.walkableNormal || travelled(flatPos) > travelled(down.end)) {
      p.pos = flatPos;
      p.vel = flatVel;
    } else {
      p.pos = down.end;
      p.vel.y = flatVel.y;
    }
  }

  // Keeps the player glued to stairs and ramps on the way down.
  function stayOnGround(p, brushes, cfg) {
    const h = height(p, cfg);
    const up = trace(brushes, p.pos, add(p.pos, vec(0, 2, 0)), h, cfg).end;
    const down = trace(brushes, up, add(p.pos, vec(0, -cfg.stepSize, 0)), h, cfg);
    if (down.fraction > 0 && down.fraction < 1 && down.normal.y >= cfg.walkableNormal) p.pos = down.end;
  }

  function walkMove(p, brushes, wishDir, wishSpeed, dt, cfg) {
    p.vel.y = 0;
    accelerate(p, wishDir, wishSpeed, cfg.accelerate, Infinity, dt);
    p.vel.y = 0;
    if (length(p.vel) < 1) { p.vel = vec(); return; }

    const dest = add(p.pos, p.vel, dt);
    const tr = trace(brushes, p.pos, dest, height(p, cfg), cfg);
    if (tr.fraction === 1) p.pos = dest;
    else stepMove(p, brushes, dt, cfg);
    stayOnGround(p, brushes, cfg);
  }

  function categorize(p, brushes, cfg) {
    const tr = p.vel.y > cfg.nonJumpVelocity
      ? null
      : trace(brushes, p.pos, add(p.pos, vec(0, -2, 0)), height(p, cfg), cfg);
    p.onGround = !!tr?.normal && tr.normal.y >= cfg.walkableNormal;
    if (p.onGround) p.pos = tr.end;
  }

  /* ---------- Jumping and mantling ---------- */

  // True if falling would touch down within the next instant, so a press should buffer instead.
  function aboutToLand(p, brushes, cfg) {
    if (p.vel.y >= 0) return false;
    const tr = trace(brushes, p.pos, add(p.pos, vec(0, p.vel.y * 0.08, 0)), height(p, cfg), cfg);
    return !!tr.normal && tr.normal.y >= cfg.walkableNormal;
  }

  function jump(p, cmd, wishDir, brushes, pressed, halfGravity, cfg) {
    const jumpSpeed = Math.sqrt(2 * cfg.gravity * cfg.jumpHeight);
    const fromGround = () => {
      p.onGround = false;
      p.coyote = 0;
      p.jumpBuffer = 0;
      p.vel.y = jumpSpeed - halfGravity;
    };
    // Jumping before friction is applied is what preserves speed when bunny hopping.
    if (p.onGround) {
      if (p.jumpBuffer > 0 || (cmd.autoHop && cmd.jump)) fromGround();
    } else if (!pressed || p.slamming) {
      return; // a slam is committed; an early press still buffers for the landing
    } else if (p.coyote > 0) {
      fromGround();
    } else if (p.airJumps > 0 && !cmd.noAirJump && !aboutToLand(p, brushes, cfg)) {
      p.airJumps--;
      p.jumpBuffer = 0;
      // Adds exactly its height to where you were heading, even if you are still rising.
      const rising = Math.max(0, p.vel.y);
      p.vel.y = Math.sqrt(rising * rising + 2 * cfg.gravity * cfg.doubleJumpHeight) - halfGravity;
      if (p.knocked > 0) {
        // Recovering from a hit sheds some speed, but can't simply reverse it.
        p.vel.x *= 0.6;
        p.vel.z *= 0.6;
      } else if (length(wishDir) > 0) {
        // The second jump can change direction, keeping momentum that already points that way.
        const keep = Math.max(dot(p.vel, wishDir), Math.min(flatSpeed(p.vel), cfg.runSpeed));
        p.vel.x = wishDir.x * keep;
        p.vel.z = wishDir.z * keep;
      }
    }
  }

  // Bend the horizontal velocity toward a direction without changing speed.
  function steer(p, dir, amount) {
    const speed = flatSpeed(p.vel);
    if (speed < 1) return;
    const x = p.vel.x / speed + dir.x * amount;
    const z = p.vel.z / speed + dir.z * amount;
    const len = Math.hypot(x, z) || 1;
    p.vel.x = (x / len) * speed;
    p.vel.z = (z / len) * speed;
  }

  // Climb onto a ledge in front of you that a jump only partly cleared.
  function startMantle(p, cmd, speed, brushes, cfg) {
    if (cmd.forward <= 0) return false;
    const forward = vec(-Math.sin(cmd.yaw), 0, -Math.cos(cmd.yaw));
    const h = height(p, cfg);
    const front = trace(brushes, p.pos, add(p.pos, forward, 12), h, cfg);
    if (!isWall(front) || dot(forward, front.normal) > -0.5) return false;

    const over = add(front.end, front.normal, -(cfg.halfWidth + 1));
    const above = add(over, vec(0, cfg.mantleReach, 0));
    const down = trace(brushes, above, over, cfg.duckHeight, cfg);
    if (down.startSolid || !down.normal || down.normal.y < cfg.walkableNormal) return false;

    const top = down.end.y;
    const up = vec(p.pos.x, top + 0.1, p.pos.z);
    const to = vec(over.x, top + 0.1, over.z);
    if (top - p.pos.y < 2
      || trace(brushes, p.pos, up, cfg.duckHeight, cfg).fraction < 1
      || trace(brushes, up, to, cfg.duckHeight, cfg).fraction < 1) return false;

    const exit = Math.max(150, Math.min(speed, cfg.sprintSpeed));
    p.mantle = { t: 0, from: copy(p.pos), up, to, exit: vec(forward.x * exit, 0, forward.z * exit) };
    p.vel = vec();
    p.ducked = true;
    return true;
  }

  function mantleMove(p, brushes, dt, cfg) {
    const m = p.mantle;
    m.t = Math.min(1, m.t + dt / cfg.mantleTime);
    const [from, to, k] = m.t < 0.6 ? [m.from, m.up, m.t / 0.6] : [m.up, m.to, (m.t - 0.6) / 0.4];
    p.pos = add(from, add(to, from, -1), k);
    if (m.t < 1) return;
    p.mantle = null;
    p.vel = m.exit;
    p.ducked = blocked(brushes, p.pos, cfg.standHeight, cfg);
    p.airJumps = cfg.airJumps;
    categorize(p, brushes, cfg);
  }

  // Advance one fixed tick.
  // cmd: { forward, side (-1..1), yaw, jump, duck, slam, sprint, autoHop, noAirJump }
  function move(p, cmd, brushes, dt, cfg = CONFIG) {
    const pressed = cmd.jump && !p.oldJump;
    p.oldJump = cmd.jump;
    const slamPressed = cmd.slam && !p.oldSlam;
    p.oldSlam = cmd.slam;
    p.slamLanded = false;
    p.jumpBuffer = pressed ? cfg.jumpBufferTime : Math.max(0, p.jumpBuffer - dt);
    p.coyote = p.onGround ? cfg.coyoteTime : Math.max(0, p.coyote - dt);
    if (p.mantle) { mantleMove(p, brushes, dt, cfg); return; }

    if (slamPressed && !p.onGround) {
      p.slamming = true;
      p.coyote = 0;
      p.vel.y = Math.min(p.vel.y, -cfg.slamSpeed);
    }
    // The slam key is also crouch; skipping this mid-slam stops it pulling the feet up.
    if (!p.slamming) duck(p, cmd, brushes, dt, cfg);

    const sin = Math.sin(cmd.yaw);
    const cos = Math.cos(cmd.yaw);
    let wishDir = vec(-sin * cmd.forward + cos * cmd.side, 0, -cos * cmd.forward - sin * cmd.side);
    const len = length(wishDir);
    let wishSpeed = 0;
    if (len > 0) {
      wishDir = vec(wishDir.x / len, 0, wishDir.z / len);
      wishSpeed = cmd.sprint && !p.ducked ? cfg.sprintSpeed : cfg.runSpeed;
      if (p.ducked && p.onGround) wishSpeed *= cfg.duckSpeedScale;
    }

    const halfGravity = cfg.gravity * dt * 0.5;
    p.vel.y -= halfGravity;
    jump(p, cmd, wishDir, brushes, pressed, halfGravity, cfg);

    p.groundTime = p.onGround ? p.groundTime + dt : 0;
    p.knocked = Math.max(0, p.knocked - dt);
    if (p.knocked > 0) wishSpeed *= 0.25;
    if (p.onGround) {
      p.vel.y = 0;
      if (p.groundTime > cfg.landingGrace && p.knocked === 0) applyFriction(p, dt, cfg);
      walkMove(p, brushes, wishDir, wishSpeed, dt, cfg);
    } else {
      accelerate(p, wishDir, wishSpeed, cfg.airAccelerate, cfg.airSpeedCap, dt);
      // Only roughly-forward input bends the path, so air strafing behaves as before.
      const speed = flatSpeed(p.vel);
      if (len > 0 && dot(p.vel, wishDir) > 0.5 * speed) steer(p, wishDir, cfg.airSteer * dt);
      slideMove(p, brushes, dt, cfg);
      if (!p.slamming && startMantle(p, cmd, speed, brushes, cfg)) return;
    }

    categorize(p, brushes, cfg);
    if (p.onGround) {
      p.vel.y = 0;
      p.airJumps = cfg.airJumps;
      p.slamLanded = p.slamming;
      p.slamming = false;
    } else {
      p.vel.y -= halfGravity;
    }
    for (const axis of ['x', 'y', 'z']) {
      p.vel[axis] = Math.max(-cfg.maxVelocity, Math.min(cfg.maxVelocity, p.vel[axis]));
    }
  }

  G1.movement = { CONFIG, vec, add, dot, length, prism, box, trace, sphereTrace, createPlayer, knock, move };
})();
