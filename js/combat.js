// Parries, rally heat and spikes. No rendering dependencies.
(() => {
  const G1 = (window.G1 = window.G1 || {});
  const { vec, add, dot, length } = G1.movement;

  const CONFIG = {
    parryReach: 85, // how far from your chest a ball can be turned back
    parryArc: 1.45, // radians either side of where you face
    parryMinSpeed: 250,
    perfectTime: 0.13, // parry raised this soon before contact is perfect
    heatStep: 0.07, // each deflect in a rally makes your swing send it faster...
    heatMax: 0.56, // ...up to this much
    maxParrySpeed: 1900,
    spikeBoost: 1.2,
    chest: 40,
  };

  // Can a guard facing `yaw` turn this ball back? Looks a tick ahead so a fast one can't slip by.
  function canParry(ball, pos, yaw, dt, cfg = CONFIG) {
    if (ball.held || length(ball.vel) < cfg.parryMinSpeed) return false;
    const to = add(ball.pos, add(pos, vec(0, cfg.chest, 0)), -1);
    if (Math.min(length(to), length(add(to, ball.vel, dt))) > cfg.parryReach || dot(ball.vel, to) >= 0) return false;
    const flat = Math.hypot(to.x, to.z);
    if (flat < 20) return true; // straight from above
    const facing = (-Math.sin(yaw) * to.x - Math.cos(yaw) * to.z) / flat;
    return Math.acos(Math.max(-1, Math.min(1, facing))) <= cfg.parryArc;
  }

  // A rally grows with each hit on a moving ball, and starts over on a slow one.
  const countDeflect = (count, incoming, slowSpeed) => (incoming > slowSpeed ? count + 1 : 1);

  const heat = (count, cfg = CONFIG) => 1 + Math.min(cfg.heatMax, cfg.heatStep * Math.max(0, count - 1));

  const parrySpeed = (incoming, perfect, count, cfg = CONFIG) =>
    Math.min(cfg.maxParrySpeed, Math.max(650, incoming) * (perfect ? 1.18 : 1.02) + 20 * count);

  // Seconds until the ball reaches this fighter, or Infinity if it isn't heading there.
  function timeToImpact(ball, pos, cfg = CONFIG) {
    const speed = length(ball.vel);
    if (ball.held || speed < cfg.parryMinSpeed) return Infinity;
    const to = add(add(pos, vec(0, cfg.chest, 0)), ball.pos, -1);
    const t = dot(to, ball.vel) / (speed * speed);
    if (t <= 0 || length(add(to, ball.vel, -t)) > 70) return Infinity;
    return t;
  }

  G1.combat = { CONFIG, canParry, countDeflect, heat, parrySpeed, timeToImpact };
})();
