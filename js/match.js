// Runs the arena: matches, the tournament, survival, the AI's actions and ring-outs.
(() => {
  const G1 = (window.G1 = window.G1 || {});

  // g is the game: { map, botView, audio, ui, rally, ball(), player(), clock(), respawn(),
  // resetBall(at), ballBounce(normal, speed), blocking(from), onHit(id, speed), onBlocked(),
  // onPush(), onBotReturn(), onRingOut(id), onOver(result) }
  G1.createArenaController = (g) => {
    const { CONFIG, createPlayer, knock, move, add, length } = G1.movement;
    const arenas = G1.arena;
    const ai = G1.ai;
    const balls = G1.ball;
    const combat = G1.combat;
    const modes = G1.modes;
    const arena = g.map.arena;
    const radius = balls.CONFIG.radius;

    let session = null; // { type, level, params, color, winScore, name, intro }
    let match = null;
    let survival = null;
    let bot = null;
    let brain = null;
    let botStrike = null; // the AI's ball, held for a moment before launch
    let countdown = 0;
    let beat = 0;
    let pending = null; // what happens after a ring-out or lost life
    let over = false;

    function start(next) {
      session = next;
      over = false;
      match = arenas.createMatch(next.winScore);
      survival = next.type === 'survival' ? modes.createSurvival() : null;
      g.botView.setColor(next.color);
      g.botView.group.visible = true;
      startRound(next.intro, survival ? 'bot' : 'you');
    }

    function stop() {
      session = match = survival = bot = brain = botStrike = pending = null;
      countdown = 0;
      over = false;
      g.botView.group.visible = false;
    }

    function startRound(text, server) {
      g.respawn();
      bot = createPlayer(arena.botSpawn);
      brain = ai.createBrain(session.level, Math.random, session.params);
      botStrike = pending = null;
      g.resetBall(arena.serve[server]);
      countdown = 1.8;
      beat = 4;
      g.ui.banner(text);
    }

    function loseLife(text) {
      survival.lives--;
      g.rally.count = 0;
      if (survival.lives <= 0) {
        over = true;
        pending = { time: 1.6, over: true };
        g.ui.banner('OUT OF LIVES');
        return;
      }
      pending = { time: 1.2, text: `${survival.lives} ${survival.lives === 1 ? 'LIFE' : 'LIVES'} LEFT`, server: 'bot' };
      g.ui.banner(text);
    }

    function onFall(id) {
      if (pending || over || match.winner) return;
      g.onRingOut(id);
      if (survival) {
        if (id === 'you') {
          loseLife('YOU FELL');
        } else {
          survival.score += 5;
          pending = { time: 1.2, text: 'KNOCKOUT! +5', server: 'bot' };
          g.ui.banner('KNOCKOUT!');
        }
        return;
      }
      const scorer = arenas.fall(match, id);
      g.ui.banner(scorer === 'you' ? 'RING OUT!' : 'YOU FELL');
      if (match.winner) {
        over = true;
        pending = { time: 1.8, over: true };
        return;
      }
      const point = Math.max(match.score.you, match.score.bot) === match.winScore - 1 ? 'MATCH POINT' : null;
      // Whoever fell gets the next serve.
      pending = { time: 1.2, text: point ?? (scorer === 'you' ? `${match.score.you} – ${match.score.bot}` : 'YOUR SERVE'), server: id };
    }

    // A fast ball knocks fighters around; this is where the real knockback comes from.
    function ballHits(fighter, id, height) {
      const ball = g.ball();
      if (!arenas.ballStrikes(ball, fighter, id, height, radius, g.clock())) return false;
      const speed = length(ball.vel);
      knock(fighter, arenas.knockback(match, id, ball.vel));
      ball.vel = { x: -ball.vel.x * 0.25, y: 220, z: -ball.vel.z * 0.25 };
      ball.curve = null;
      // The rebound can't hit the same fighter again while it's still touching them.
      ball.owner = id;
      ball.ownerTime = g.clock();
      g.onHit(id, speed);
      if (survival && id === 'you' && !pending && !over) loseLife('HIT!');
      return true;
    }

    function sentByBot(ball) {
      ball.owner = 'bot';
      ball.ownerTime = g.clock();
    }

    function botLaunch() {
      const ball = g.ball();
      const { weight, side, u, aim } = botStrike.event;
      botStrike = null;
      const incoming = length(ball.held?.velocity ?? ball.vel);
      g.rally.count = combat.countDeflect(g.rally.count, incoming, balls.CONFIG.slowSpeed);
      const to = add(aim, ball.pos, -1);
      const flat = Math.hypot(to.x, to.z) || 1;
      const look = { x: to.x / flat, y: 0, z: to.z / flat };
      const swing = { x: -look.z * side, y: 0, z: look.x * side };
      const power = balls.CONFIG.power.map((p) => p * combat.heat(g.rally.count));
      const speed = balls.launch(ball, swing, look, weight, u, aim, Infinity, { ...balls.CONFIG, power });
      const spike = !bot.onGround && ball.pos.y > arena.net.top + 8;
      if (spike) {
        balls.aimAt(ball, aim, Math.min(combat.CONFIG.maxParrySpeed, speed * combat.CONFIG.spikeBoost));
        balls.clearNet(ball, arena.net);
      } else if (ball.curve) {
        balls.clearNet(ball, arena.net);
      } else {
        balls.drive(ball, aim, Math.max(speed, brain.params.drive), arena.net);
      }
      sentByBot(ball);
      g.onBotReturn(spike ? 'SPIKE' : null);
    }

    function botParry() {
      const ball = g.ball();
      const player = g.player();
      const incoming = length(ball.vel);
      g.rally.count = combat.countDeflect(g.rally.count, incoming, balls.CONFIG.slowSpeed);
      const aim = { x: player.pos.x + player.vel.x * 0.2, y: player.pos.y + 40, z: player.pos.z + player.vel.z * 0.2 };
      const error = (Math.random() - 0.5) * 2 * brain.params.aimError;
      const to = add(aim, ball.pos, -1);
      const cos = Math.cos(error);
      const sin = Math.sin(error);
      const target = { x: ball.pos.x + to.x * cos - to.z * sin, y: aim.y, z: ball.pos.z + to.x * sin + to.z * cos };
      balls.drive(ball, target, combat.parrySpeed(incoming, false, g.rally.count), arena.net);
      sentByBot(ball);
      g.ballBounce({ x: -Math.sign(to.x) || 1, y: 0, z: 0 }, 700);
      g.onBotReturn('PARRY');
    }

    // One fixed tick of the AI.
    function tick(dt) {
      const ball = g.ball();
      const player = g.player();
      let cmd = { forward: 0, side: 0, yaw: brain.yaw ?? Math.PI / 2 };
      let event = null;
      if (countdown <= 0 && !pending && !over) ({ cmd, event } = ai.think(brain, bot, ball, player, arena, dt));
      const { speed } = brain.params;
      move(bot, cmd, g.map.playerBrushes, dt, { ...CONFIG, runSpeed: CONFIG.runSpeed * speed, sprintSpeed: CONFIG.sprintSpeed * speed });

      if (event?.type === 'hit' && !ball.held) {
        balls.grab(ball);
        botStrike = { time: 0, event };
        g.audio.swing(event.weight);
        g.ballBounce({ x: 0, y: 1, z: 0 }, 500);
      } else if (event?.type === 'parry' && !ball.held) {
        botParry();
      } else if (event?.type === 'melee') {
        if (g.blocking(bot.pos)) {
          g.onBlocked();
        } else {
          const dx = player.pos.x - bot.pos.x;
          const dz = player.pos.z - bot.pos.z;
          const flat = Math.hypot(dx, dz) || 1;
          knock(player, { x: (dx / flat) * 220, y: 130, z: (dz / flat) * 220 }, 0.25);
          g.onPush();
        }
      }
      if (botStrike) {
        botStrike.time += dt;
        if (botStrike.time >= 0.12) botLaunch();
      }
      if (bot.pos.y < arena.killY) onFall('bot');
      if (player.pos.y < arena.killY) onFall('you');
    }

    let deadTime = 0;

    // A ball left lying around is handed to the other side, so no one can stall.
    function deadBall(dt) {
      const ball = g.ball();
      const resting = countdown <= 0 && !pending && !over && ball.onGround && !ball.held && length(ball.vel) < 60;
      deadTime = resting ? deadTime + dt : 0;
      if (deadTime < 4) return;
      deadTime = 0;
      const server = ball.pos.x < arena.net.x ? 'bot' : 'you';
      g.resetBall(arena.serve[server]);
      countdown = 0.9;
      beat = 1;
      g.ui.banner('TURNOVER');
    }

    // Real time, so slow motion doesn't stretch countdowns.
    function update(dt) {
      deadBall(dt);
      if (countdown > 0) {
        countdown -= dt;
        const next = Math.ceil(countdown / 0.6);
        if (next < beat && next > 0) {
          beat = next;
          g.audio.beep(false);
        }
        if (countdown <= 0) {
          g.ui.banner('FIGHT!');
          g.audio.beep(true);
        }
      }
      if (!pending) return;
      pending.time -= dt;
      if (pending.time > 0) return;
      if (!pending.over) {
        startRound(pending.text, pending.server);
        return;
      }
      pending = null;
      g.onOver({
        session,
        won: !survival && match.winner === 'you',
        score: survival ? survival.score : `${match.score.you} – ${match.score.bot}`,
      });
    }

    return {
      start,
      stop,
      tick,
      update,
      ballHits,
      // You sent the ball back.
      returned() {
        if (survival && !over) survival.score++;
      },
      get active() { return !!session; },
      get session() { return session; },
      get match() { return match; },
      get survival() { return survival; },
      get bot() { return bot; },
      get brain() { return brain; },
      get waiting() { return countdown > 0; },
      get over() { return over; },
    };
  };
})();
