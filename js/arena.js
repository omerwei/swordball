// Arena match rules: knockback, percentages, falls and score. No rendering dependencies.
(() => {
  const G1 = (window.G1 = window.G1 || {});
  const { vec } = G1.movement;

  const RULES = {
    winScore: 5,
    strikeSpeed: 420, // a slower ball just bumps you
    ownerImmunity: 0.6, // seconds a ball you just sent (or just bounced off you) can't hit you
    bodyRadius: 16,
  };

  const createMatch = (winScore = RULES.winScore) => ({
    winScore,
    score: { you: 0, bot: 0 },
    percent: { you: 0, bot: 0 }, // grows with each ball hit and makes the next one launch further
    winner: null,
  });

  // Is a fast ball (not your own fresh shot) touching this fighter?
  function ballStrikes(ball, fighter, id, height, radius, clock, cfg = RULES) {
    if (ball.held || Math.hypot(ball.vel.x, ball.vel.y, ball.vel.z) < cfg.strikeSpeed) return false;
    if (ball.owner === id && clock - ball.ownerTime < cfg.ownerImmunity) return false;
    const y = Math.max(fighter.pos.y + cfg.bodyRadius, Math.min(fighter.pos.y + height - cfg.bodyRadius, ball.pos.y));
    return Math.hypot(ball.pos.x - fighter.pos.x, ball.pos.y - y, ball.pos.z - fighter.pos.z) < cfg.bodyRadius + radius + 4;
  }

  // The impulse from a ball at this speed, and the damage it adds.
  function knockback(match, victim, velocity) {
    const speed = Math.hypot(velocity.x, velocity.y, velocity.z);
    const flat = Math.hypot(velocity.x, velocity.z) || 1;
    const power = (60 + speed * 0.5) * (1 + match.percent[victim] / 100);
    match.percent[victim] += Math.round(8 + speed / 60);
    return vec((velocity.x / flat) * power, 170 + power * 0.2, (velocity.z / flat) * power);
  }

  // A fighter fell off: the other one scores.
  function fall(match, id) {
    const other = id === 'you' ? 'bot' : 'you';
    match.score[other]++;
    match.percent.you = 0;
    match.percent.bot = 0;
    if (match.score[other] >= match.winScore) match.winner = other;
    return other;
  }

  G1.arena = { RULES, createMatch, ballStrikes, knockback, fall };
})();
