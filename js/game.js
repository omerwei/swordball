// Input, the game loop, camera, sword hits, parries and the screens that tie it together.
(() => {
  const G1 = (window.G1 = window.G1 || {});

  const M_YAW = 0.022; // degrees per mouse count at sensitivity 1, as in Source
  const FOV = 73.74; // vertical equivalent of Source's "fov 90" on 4:3
  const REACH = 180; // how far away something can be and still be hit by the blade crossing it
  const BLADE_HALF_WIDTH = 3;
  const BALL_FORGIVENESS = 8; // extra margin for hitting the ball
  const MIN_GRIP = 0.06; // seconds the struck ball rides the blade...
  const MAX_GRIP = 0.12; // ...at most, before it flies off
  const FOLLOW = 0.35; // share of the blade's sweep the ball follows while it rides
  const MAX_FOLLOW = 0.45; // radians
  const KONAMI = 'ArrowUp ArrowUp ArrowDown ArrowDown ArrowLeft ArrowRight ArrowLeft ArrowRight KeyB KeyA';

  const load = (key, fallback) => {
    try { return JSON.parse(localStorage.getItem(`game1.${key}`)) ?? fallback; }
    catch { return fallback; }
  };
  const save = (key, value) => {
    try { localStorage.setItem(`game1.${key}`, JSON.stringify(value)); }
    catch { /* storage can be unavailable; settings just won't persist */ }
  };

  G1.start = (THREE) => {
    const { CONFIG, createPlayer, knock, move, add, length, sphereTrace } = G1.movement;
    const swords = G1.sword;
    const balls = G1.ball;
    const combat = G1.combat;
    const arenas = G1.arena;
    const modes = G1.modes;
    const tutorials = G1.tutorial;
    const styles = G1.style;
    const ballRadius = balls.CONFIG.radius;
    const slowSpeed = balls.CONFIG.slowSpeed;
    const map = G1.map;
    const arena = map.arena;
    const tickTime = 1 / CONFIG.tickRate;
    const $ = (id) => document.getElementById(id);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.autoClear = false;
    const canvas = renderer.domElement;
    $('stage').appendChild(canvas);

    const { scene, sky, followShadows } = G1.buildWorld(THREE, renderer, map);
    const camera = new THREE.PerspectiveCamera(FOV, window.innerWidth / window.innerHeight, 1, 20000);
    camera.rotation.order = 'YXZ';
    const viewmodel = G1.buildViewmodel(THREE, renderer);
    viewmodel.resize(window.innerWidth / window.innerHeight);
    const ballView = G1.props.buildBall(THREE, ballRadius);
    const dummy = G1.props.buildDummy(THREE, map.dummy);
    const botView = G1.props.buildBot(THREE);
    botView.group.visible = false;
    const pads = map.pads.map((pad) => G1.props.buildPad(THREE, pad.at, pad.color, pad.difficulty.toUpperCase()));
    scene.add(ballView.group, ballView.trail, dummy.group, botView.group, ...pads.map((pad) => pad.group));

    const audio = G1.createAudio();
    const style = styles.createStyle();
    const rally = { count: 0 }; // strikes and parries in a row without the ball slowing down
    const keys = new Set();

    let player;
    let sword;
    let ball;
    let prevBall;
    let yaw;
    let pitch;
    let prevEye;
    let stepOffset = 0;
    let lastLook = { yaw: 0, pitch: 0 };
    let accumulator = 0;
    let clock = 0;
    let playing = false; // the pointer is locked
    let inGame = false; // past the title screen
    let jumpQueued = false;
    let wheelQueued = false;
    let slamQueued = false;
    let impact = 0; // 1 right after a slam lands, fading out
    let punch = 0; // camera jolt after a hit
    let hitStop = 0; // the sword freezes briefly when it connects
    let freezeAt = null; // where in the cut the blade is shown while frozen
    let slow = { scale: 1, time: 0 }; // slow motion for big moments
    let tracked = { swing: 0, progress: 0, live: false };
    let grip = null; // your strike, with the ball riding the blade until the cut ends
    let heard = { swing: 0, weight: 0 }; // the swing sounds already played
    let stride = 0; // distance walked since the last footstep
    let stats = modes.createStats();
    let tutorial = null;
    let serveTimer = 0;
    let lastResult = null;
    let selected = 0; // the opponent picked on the tournament ladder
    let devMode = false;
    let typed = [];
    let autoHop = false;
    let muted = false;
    let sensitivity = load('sensitivity', 2.5);
    let progress = load('progress', 0);
    let best = load('survivalBest', 0);
    const volumes = { sfx: load('sfxVolume', 0.8), music: load('musicVolume', 0.4) };

    const eyePosition = () => ({ x: player.pos.x, y: player.pos.y + player.eye, z: player.pos.z });
    const playerHeight = () => (player.ducked ? CONFIG.duckHeight : CONFIG.standHeight);
    const chestOf = (fighter) => ({ x: fighter.pos.x, y: fighter.pos.y + 36, z: fighter.pos.z });
    const inArena = () => arenaControl.active;

    // Left/right of a sound relative to the view, and how close it is (1 right here).
    function hearing(at) {
      const dx = at.x - camera.position.x;
      const dz = at.z - camera.position.z;
      const distance = Math.hypot(dx, at.y - camera.position.y, dz);
      const pan = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / (distance || 1);
      return { pan, near: 1 / (1 + distance / 500) };
    }

    function award(name, points) {
      styles.award(style, name, points);
      if (style.points > stats.peakStyle) {
        stats.peakStyle = style.points;
        stats.peakRank = styles.rank(style).letter;
      }
    }

    const slowMotion = (scale, time) => { slow = { scale, time }; };

    function tutorialEvent(goal, amount) {
      if (!tutorial || !tutorials.advance(tutorial, goal, amount)) return;
      audio.step();
      showObjective();
      serveTimer = 0.6;
    }

    function showObjective() {
      const step = tutorial && tutorials.current(tutorial);
      const number = tutorial && !tutorials.finished(tutorial) ? tutorial.index + 1 : 0;
      ui.objective(step, number, tutorials.STEPS.length);
    }

    function resetBall(at = inArena() ? arena.serve.you : map.ballSpawn) {
      ball = balls.createBall(at);
      prevBall = { ...ball.pos };
      grip = null;
      rally.count = 0;
      ballView.clear();
    }

    function respawn() {
      player = createPlayer(inArena() ? arena.playerSpawn : map.spawn);
      sword = swords.createSword();
      tracked = { swing: 0, progress: 0, live: false };
      heard = { swing: 0, weight: 0 };
      if (grip) {
        ball.held = null;
        grip = null;
      }
      yaw = map.spawnYaw;
      pitch = 0;
      stepOffset = 0;
      impact = 0;
      lastLook = { yaw, pitch };
      prevEye = eyePosition();
    }

    /* ---------- Modes ---------- */

    const quickSession = (level) => ({
      type: 'quick', level, params: {}, winScore: arenas.RULES.winScore,
      color: map.pads.find((pad) => pad.difficulty === level).color,
      name: `${level.toUpperCase()} AI`, intro: `${level.toUpperCase()} AI · FIRST TO ${arenas.RULES.winScore}`,
    });

    const tournamentSession = (index) => {
      const opponent = modes.OPPONENTS[index];
      return {
        ...opponent, type: 'tournament', index, winScore: modes.TOURNAMENT_SCORE,
        intro: `${opponent.name} ${opponent.title.toUpperCase()}`,
      };
    };

    const survivalSession = () => ({
      ...modes.SURVIVAL, type: 'survival', name: 'SENTINEL', intro: 'SURVIVE THE SENTINEL',
    });

    function enterGame() {
      inGame = true;
      slow.time = 0;
      punch = 0;
      stats = modes.createStats();
      Object.assign(style, styles.createStyle());
      $('hud').classList.remove('hidden');
      $('hit').classList.remove('show');
      $('banner').classList.remove('show');
    }

    function startArena(session) {
      enterGame();
      tutorial = null;
      showObjective();
      arenaControl.start(session);
      audio.teleport();
    }

    function startPractice(training) {
      enterGame();
      arenaControl.stop();
      tutorial = training ? tutorials.createTutorial() : null;
      showObjective();
      respawn();
      resetBall();
      ui.banner(training ? 'TRAINING' : 'PRACTICE');
    }

    function toTitle() {
      inGame = false;
      tutorial = null;
      arenaControl.stop();
      respawn();
      resetBall();
      $('hud').classList.add('hidden');
      audio.setHum(0, 0, 0);
      ui.show('main');
      $('best').textContent = best ? `best ${best}` : '';
      if (document.pointerLockElement) document.exitPointerLock();
    }

    function matchOver(result) {
      lastResult = result;
      const { session, won, score } = result;
      let title = won ? 'VICTORY' : 'DEFEAT';
      let subtitle = `${won ? 'You beat' : 'You lost to'} ${session.name}`;
      let next = false;
      if (session.type === 'tournament' && won) {
        progress = modes.record(progress, session.index);
        save('progress', progress);
        next = session.index + 1 < modes.OPPONENTS.length;
        if (!next) {
          title = 'CHAMPION';
          subtitle = 'The Skycourt is yours.';
        }
      }
      if (session.type === 'survival') {
        title = 'RUN OVER';
        subtitle = score > best ? 'A new best!' : `Best: ${best}`;
        best = Math.max(best, score);
        save('survivalBest', best);
      }
      if (won || session.type === 'survival') audio.win();
      else audio.lose();
      ui.results({
        title,
        subtitle,
        next,
        stats: [
          ['Score', score],
          ['Longest rally', stats.bestRally],
          ['Fastest return', `${stats.topSpeed} u/s`],
          ['Strikes', stats.strikes],
          ['Parries (perfect)', `${stats.parries} (${stats.perfects})`],
          ['Curveballs', stats.curves],
          ['Spikes', stats.spikes],
          ['Best style', stats.peakRank],
        ],
      });
      if (document.pointerLockElement) document.exitPointerLock();
    }

    const arenaControl = G1.createArenaController({
      map,
      botView,
      audio,
      rally,
      ui: { banner: (text) => ui.banner(text) },
      ball: () => ball,
      player: () => player,
      clock: () => clock,
      respawn,
      resetBall,
      ballBounce: (normal, speed) => ballView.bounce(normal, speed),
      blocking(from) {
        const dx = from.x - player.pos.x;
        const dz = from.z - player.pos.z;
        const facing = (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / (Math.hypot(dx, dz) || 1);
        return swords.parrying(sword) && facing > 0.1;
      },
      onBlocked() {
        swords.parried(sword);
        audio.parry(false);
        punch = 0.4;
        award('BLOCK', 30);
        ui.hit('BLOCKED');
      },
      onPush() {
        punch = 0.8;
        audio.land(700);
      },
      onBotReturn(kind) {
        stats.bestRally = Math.max(stats.bestRally, rally.count);
        if (kind === 'PARRY') audio.parry(false);
        else audio.strike(kind ? 2 : 1, length(ball.vel));
        if (kind) ui.hit(`${arenaControl.session.name} ${kind}`);
      },
      onHit(id, speed) {
        const { match, session } = arenaControl;
        rally.count = 0;
        audio.thud(id === 'bot');
        ballView.bounce({ x: 0, y: 1, z: 0 }, speed);
        if (id === 'bot') {
          award('BALL HIT', 180);
          ui.hit(`HIT! ${session.name} ${match.percent.bot}%`);
          punch = 0.6;
          slowMotion(0.35, 0.18);
        } else {
          award('OUCH', -200);
          ui.hit(`OUCH! ${match.percent.you}%`);
          ui.flash('hurt');
          impact = 0.8;
        }
      },
      onRingOut(id) {
        audio.ko();
        slowMotion(0.35, 1);
        if (id === 'bot') {
          stats.ringOuts++;
          award('RING OUT', 450);
        } else {
          stats.falls++;
          award('FELL', -300);
        }
      },
      onOver: matchOver,
    });

    /* ---------- Ticking ---------- */

    function summonBall() {
      const eye = eyePosition();
      const target = add(eye, { x: -Math.sin(yaw), y: -0.25, z: -Math.cos(yaw) }, 90);
      const tr = sphereTrace(map.ballBrushes, eye, target, ballRadius);
      resetBall(tr.startSolid ? eye : tr.end);
    }

    // Training keeps the ball at hand, and has the dummy serve for the parry step.
    function coach(dt) {
      const step = tutorial && tutorials.current(tutorial);
      if (!step || !['strike', 'curve', 'parry'].includes(step.goal)) return;
      serveTimer -= dt;
      if (serveTimer > 0 || grip || ball.held) return;
      if (step.goal === 'parry') {
        serveTimer = 2.8;
        resetBall({ x: map.dummy.x - 40, y: 70, z: map.dummy.z });
        balls.aimAt(ball, add(player.pos, { x: 0, y: 40, z: 0 }), 650);
        audio.strike(0, 650);
        dummy.hit({ x: 1, z: 0 }, 2);
      } else if (length(add(ball.pos, eyePosition(), -1)) > 350) {
        serveTimer = 2;
        summonBall();
      }
    }

    function movementSounds(before) {
      const { onGround, airJumps, velY, mantle } = before;
      if (player.mantle && !mantle) audio.mantle();
      if (player.airJumps < airJumps) {
        audio.doubleJump();
        tutorialEvent('doubleJump');
      } else if (onGround && !player.onGround && player.vel.y > 100) {
        audio.jump();
      }
      if (player.slamLanded) {
        audio.slam();
        tutorialEvent('slam');
      } else if (!onGround && player.onGround) {
        audio.land(-velY);
      }
      const moved = Math.hypot(player.vel.x, player.vel.z) * tickTime;
      tutorialEvent('walk', moved);
      if (!player.onGround) return;
      stride += moved;
      if (stride > 80) {
        stride = 0;
        audio.footstep();
      }
    }

    const held = (...codes) => codes.some((code) => keys.has(code));

    function tick() {
      clock += tickTime;
      prevEye = eyePosition();
      const { onGround } = player;
      const y = player.pos.y;
      const key = jumpQueued || held('Space');
      const before = { onGround, airJumps: player.airJumps, velY: player.vel.y, mantle: player.mantle };

      move(player, {
        forward: held('KeyW', 'ArrowUp') - held('KeyS', 'ArrowDown'),
        side: held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft'),
        yaw,
        jump: key || wheelQueued,
        noAirJump: !key, // one wheel flick fires many presses; don't let it spend the double jump
        duck: held('KeyC', 'ControlLeft', 'ControlRight'),
        slam: slamQueued || held('ControlLeft', 'ControlRight'),
        sprint: held('ShiftLeft', 'ShiftRight'),
        autoHop,
      }, map.playerBrushes, tickTime);
      jumpQueued = false;
      wheelQueued = false;
      slamQueued = false;
      if (player.slamLanded) impact = 1;
      movementSounds(before);

      if (inArena()) arenaControl.tick(tickTime);
      if (!inGame) return;
      coach(tickTime);
      prevBall = { ...ball.pos };
      const incoming = length(ball.vel);
      // The ball waits, hovering, until the round starts.
      const bounce = arenaControl.waiting ? 0 : balls.step(ball, map.ballBrushes, tickTime);
      if (bounce > 200) bounced(bounce);
      // The net soaks up pace when the ball smacks into it.
      const hitNet = bounce > 0 && Math.abs(ball.impactNormal.x) > 0.9
        && Math.abs(ball.pos.x - arena.net.x) < ballRadius + 6 && ball.pos.y < arena.net.top + ballRadius;
      if (inArena() && hitNet) {
        ball.vel.x *= 0.45;
        audio.net(hearing(ball.pos).pan);
      }
      tryParry();
      if (!inArena() || !arenaControl.ballHits(player, 'you', playerHeight())) {
        balls.push(ball, player, playerHeight(), map.ballBrushes);
      }
      const { bot } = arenaControl;
      if (bot && !arenaControl.ballHits(bot, 'bot', CONFIG.standHeight)) {
        balls.push(ball, bot, CONFIG.standHeight, map.ballBrushes);
      }

      if (!inArena()) {
        // Only strikes against its side count, not floor bounces beside it.
        const nearDummy = Math.hypot(ball.pos.x - map.dummy.x, ball.pos.z - map.dummy.z) < ballRadius + 26;
        if (bounce > 100 && nearDummy && Math.abs(ball.impactNormal.y) < 0.5 && ball.pos.y < 76 + ballRadius) {
          dummy.hit({ x: map.dummy.x - ball.pos.x, z: map.dummy.z - ball.pos.z }, Math.min(bounce, 1500) / 12000);
          // Dodgeball rally: a fast ball that strikes the dummy comes back at you.
          if (incoming > slowSpeed) {
            balls.sendBack(ball, add(eyePosition(), { x: 0, y: -16, z: 0 }), incoming);
          }
        }
      }
      if (ball.onGround && length(ball.vel) < slowSpeed) rally.count = 0;
      const floor = inArena() ? arena.center.y : 0;
      if (ball.pos.y < floor - 300) resetBall();

      // Ease the camera over stair steps instead of snapping.
      const rise = player.pos.y - y;
      if (onGround && player.onGround && Math.abs(rise) > 4) {
        stepOffset = Math.max(-CONFIG.stepSize, Math.min(CONFIG.stepSize, stepOffset - rise));
        prevEye.y += rise;
      }

      if (!inArena()) {
        if (player.pos.y < map.killY) respawn();
        const pad = map.pads.find((p) => player.onGround && Math.abs(player.pos.y - p.at.y) < 8
          && Math.hypot(player.pos.x - p.at.x, player.pos.z - p.at.z) < 34);
        if (pad) startArena(quickSession(pad.difficulty));
      }
    }

    /* ---------- Sword hits ---------- */

    function connect(weight, s) {
      hitStop = 0.035 + 0.03 * weight;
      freezeAt = s ?? null;
      punch = 0.5 + 0.35 * weight;
    }

    const aimQuaternion = () => new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));

    // World direction, from the camera, of a point on the drawn blade (pass the identity to get it
    // in view space). The sword has its own field of view, so widen it to match the world's.
    function bladeSight(angle, weight, s, u, quaternion = camera.quaternion) {
      const widen = Math.tan((FOV * Math.PI) / 360) / Math.tan((viewmodel.camera.fov * Math.PI) / 360);
      const { base, tip } = viewmodel.bladeSegment(angle, weight, s);
      const point = base.lerp(tip, u);
      point.set(point.x * widen, point.y * widen, point.z);
      const depth = point.length() / widen;
      return { direction: point.normalize().applyQuaternion(quaternion), depth };
    }

    // The closest the drawn blade comes to a target on screen. gap is what's left after allowing
    // for the blade's visible width; u is where on the blade.
    function touch(angle, weight, s, center, measure) {
      const eye = camera.position;
      const away = length(add(center, eye, -1));
      let best = null;
      for (let i = 0; i <= 16; i++) {
        const u = i / 16;
        const { direction, depth } = bladeSight(angle, weight, s, u);
        const { distance } = measure(eye, add(eye, direction, REACH));
        const gap = distance - (BLADE_HALF_WIDTH * away) / depth;
        if (!best || gap < best.gap) best = { u, s, gap };
      }
      return best;
    }

    const touchBall = (angle, weight, s) =>
      touch(angle, weight, s, ball.pos, (a, b) => balls.closestOnSegment(ball.pos, a, b));

    const touchBody = (angle, weight, s, at, low, high) =>
      touch(angle, weight, s, { x: at.x, y: at.y + (low + high) / 2, z: at.z }, (a, b) =>
        balls.segmentDistance(a, b, { x: at.x, y: at.y + low, z: at.z }, { x: at.x, y: at.y + high, z: at.z }));

    const where = (u) => (u < 0.33 ? 'BASE' : u < balls.CONFIG.tipStart ? 'MIDDLE' : 'TIP');

    const foeChest = () => (inArena() ? chestOf(arenaControl.bot) : { x: map.dummy.x, y: 46, z: map.dummy.z });

    // Where a curveball comes back to: what you're looking at. Facing an opponent counts as
    // looking at them, even if your view is tilted down at the ball.
    function lookTarget(aim) {
      const eye = camera.position;
      const look = new THREE.Vector3(0, 0, -1).applyQuaternion(aim);
      const far = add(eye, look, 1400);
      const tr = sphereTrace(map.aimBrushes, eye, far, 1);
      const point = tr.fraction < 1 ? { ...tr.end } : add(eye, look, 900);
      if (tr.normal && tr.normal.y > 0.7) point.y += ballRadius;

      const foe = foeChest();
      const toFoe = new THREE.Vector2(foe.x - eye.x, foe.z - eye.z);
      const facing = Math.abs(toFoe.angle() - new THREE.Vector2(look.x, look.z).angle());
      return Math.min(facing, Math.PI * 2 - facing) < 0.2 ? foe : point;
    }

    const IDENTITY = new THREE.Quaternion();

    // The strike. Where the ball will go is settled now: the swing's direction, angled forward
    // from where you're facing. Looking around afterwards doesn't change it.
    function strikeBall(first, angle, weight) {
      // Judge where on the blade it was struck by how squarely the rest of the cut crosses it.
      let best = first;
      for (let s = first.s + 0.03; s <= Math.min(1, first.s + 0.25); s += 0.03) {
        const contact = touchBall(angle, weight, s);
        if (contact.gap < best.gap) best = contact;
      }
      const s0 = Math.min(best.s, swords.progress(sword));
      const eye = camera.position;
      const aim = aimQuaternion();
      const facing = new THREE.Vector3(0, 0, -1).applyQuaternion(aim);
      // You look down to reach a grounded ball; that shouldn't drive it into the floor.
      if (ball.onGround) facing.y = Math.max(0, facing.y);
      const sideways = Math.cos(angle);
      const swingWay = { x: Math.cos(yaw) * sideways, y: Math.sin(angle), z: -Math.sin(yaw) * sideways };
      grip = {
        u: best.u,
        angle,
        weight,
        swing: sword.swings,
        time: 0,
        swingWay,
        facing,
        target: lookTarget(aim),
        from: { ...ball.pos },
        offset: new THREE.Vector3(ball.pos.x - eye.x, ball.pos.y - eye.y, ball.pos.z - eye.z),
        view: camera.quaternion.clone(),
        sight: bladeSight(angle, weight, s0, best.u, IDENTITY).direction,
        onGround: ball.onGround,
      };
      const incoming = length(ball.vel);
      rally.count = combat.countDeflect(rally.count, incoming, slowSpeed);
      balls.grab(ball);
      ballView.bounce({ x: -swingWay.x, y: -swingWay.y, z: -swingWay.z }, 500 + 150 * weight);
      connect(weight, s0);
      audio.strike(weight, incoming);

      stats.strikes++;
      arenaControl.returned();
      tutorialEvent('strike');
      award('STRIKE', 60);
      if (incoming > slowSpeed) award('DEFLECT', 90);
      if (!player.onGround) award('AIRBORNE', 45);
      if (weight === 2) award('HEAVY', 25);
    }

    // For a moment the struck ball gives with the blade, keeping the offset it was struck at. It
    // follows the sword's motion only, not your view.
    function updateGrip(dt) {
      if (!grip) return;
      grip.time += dt;
      const cutting = sword.swings === grip.swing && sword.phase === 'release';
      const s = freezeAt ?? (cutting ? swords.progress(sword) : 1);
      const now = bladeSight(grip.angle, grip.weight, s, grip.u, IDENTITY).direction;
      const swept = new THREE.Quaternion().setFromUnitVectors(grip.sight, now);
      const amount = 2 * Math.acos(Math.min(1, Math.abs(swept.w)));
      const k = Math.min(1, grip.time / 0.08);
      const share = FOLLOW * k * k * (3 - 2 * k) * Math.min(1, MAX_FOLLOW / Math.max(amount, 1e-6));
      const turn = grip.view.clone().multiply(IDENTITY.clone().slerp(swept, share)).multiply(grip.view.clone().invert());
      const target = add(camera.position, grip.offset.clone().applyQuaternion(turn));
      if (grip.onGround) target.y = Math.max(target.y, grip.from.y);
      const tr = sphereTrace(map.ballBrushes, ball.pos, target, ballRadius);
      if (!tr.startSolid) ball.pos = tr.end;
      prevBall = { ...ball.pos };

      if ((!cutting && grip.time >= MIN_GRIP) || grip.time >= MAX_GRIP) launchBall();
    }

    function launchBall() {
      const { u, weight, swingWay, facing, target } = grip;
      const below = sphereTrace(map.brushes, ball.pos, add(ball.pos, { x: 0, y: -1000, z: 0 }), ballRadius);
      const clearance = below.fraction < 1 ? ball.pos.y - below.end.y : Infinity;
      const power = balls.CONFIG.power.map((p) => p * combat.heat(rally.count));
      let speed = balls.launch(ball, swingWay, facing, weight, u, target, clearance, { ...balls.CONFIG, power });
      // Straight shots get a subtle nudge toward an opponent they're already heading for.
      const curve = !!ball.curve;
      if (!curve) balls.assist(ball, foeChest(), inArena() ? arenaControl.bot.vel : undefined);
      // A downward blow from high in the air is a spike.
      const spike = !curve && !player.onGround && ball.pos.y > (inArena() ? arena.net.top : 90) + 8 && pitch < -0.05;
      if (spike) {
        ball.vel = { x: ball.vel.x * 1.2, y: ball.vel.y * 1.2, z: ball.vel.z * 1.2 };
        speed *= combat.CONFIG.spikeBoost;
        stats.spikes++;
        award('SPIKE', 120);
        punch = 1;
      }
      // From below the net, a hit is lofted over it. From above it, you can spike (or fault).
      if (inArena() && ball.pos.y < arena.net.top) balls.clearNet(ball, arena.net);
      ball.owner = 'you';
      ball.ownerTime = clock;
      grip = null;
      punch = Math.max(punch, 0.4 + 0.3 * weight);

      stats.bestRally = Math.max(stats.bestRally, rally.count);
      stats.topSpeed = Math.max(stats.topSpeed, Math.round(speed));
      if (curve) {
        stats.curves++;
        award('CURVEBALL', 60);
        tutorialEvent('curve');
      }
      ui.hit([
        swords.WEIGHTS[weight].toUpperCase(),
        where(u),
        `${Math.round(speed)} u/s`,
        curve && 'CURVEBALL',
        spike && 'SPIKE',
      ].filter(Boolean).join(' · '));
    }

    // Right-click timing: turn an incoming ball back without swinging.
    function tryParry() {
      const fresh = ball.owner === 'you' && clock - ball.ownerTime < 0.35;
      if (grip || fresh || !swords.parrying(sword)) return;
      const across = inArena() && ball.pos.y < arena.net.top
        && (ball.pos.x - arena.net.x) * (player.pos.x - arena.net.x) < 0;
      if (across || !combat.canParry(ball, player.pos, yaw, tickTime)) return;

      const incoming = length(ball.vel);
      const perfect = sword.time <= combat.CONFIG.perfectTime;
      rally.count = combat.countDeflect(rally.count, incoming, slowSpeed);
      // Send it back at the opponent if you're roughly facing them, else where you look.
      const foe = foeChest();
      const facing = (-Math.sin(yaw) * (foe.x - player.pos.x) - Math.cos(yaw) * (foe.z - player.pos.z))
        / (Math.hypot(foe.x - player.pos.x, foe.z - player.pos.z) || 1);
      const lead = inArena() ? arenaControl.bot.vel : { x: 0, z: 0 };
      const target = facing > Math.cos(0.6)
        ? { x: foe.x + lead.x * 0.2, y: foe.y, z: foe.z + lead.z * 0.2 }
        : lookTarget(aimQuaternion());
      const speed = combat.parrySpeed(incoming, perfect, rally.count);
      balls.drive(ball, target, speed, inArena() ? arena.net : null);
      ball.owner = 'you';
      ball.ownerTime = clock;

      swords.parried(sword);
      hitStop = perfect ? 0.09 : 0.05;
      freezeAt = null;
      punch = perfect ? 1 : 0.6;
      audio.parry(perfect);
      ballView.bounce({ x: -Math.sin(yaw), y: 0, z: -Math.cos(yaw) }, 700);
      if (perfect) {
        ui.flash('perfect');
        slowMotion(0.3, 0.2);
      }
      stats.parries++;
      if (perfect) stats.perfects++;
      stats.bestRally = Math.max(stats.bestRally, rally.count);
      stats.topSpeed = Math.max(stats.topSpeed, Math.round(length(ball.vel)));
      award(perfect ? 'PERFECT PARRY' : 'PARRY', perfect ? 140 : 70);
      ui.hit(`${perfect ? 'PERFECT PARRY' : 'PARRY'} · ${Math.round(speed)} u/s`);
      arenaControl.returned();
      tutorialEvent('parry');
    }

    function bounced(speed) {
      ballView.bounce(ball.impactNormal, speed);
      const { pan, near } = hearing(ball.pos);
      const wall = inArena() && Math.abs(ball.impactNormal.y) < 0.5;
      audio.bounce(speed, pan, near, wall);
      const distance = length(add(ball.pos, eyePosition(), -1));
      punch = Math.max(punch, Math.min(1, speed / 1200) * Math.max(0, 1 - distance / 900));
    }

    // While the blade is cutting, sweep it through everything it passed since the last frame.
    function checkHits() {
      if (sword.swings !== tracked.swing) tracked = { swing: sword.swings, progress: 0, live: false };
      const releasing = sword.phase === 'release';
      if (!releasing && !tracked.live) return;
      const from = tracked.progress;
      const to = releasing ? swords.progress(sword) : 1;
      tracked.progress = to;
      tracked.live = releasing;

      const { angle, weight } = sword;
      const name = swords.WEIGHTS[weight].toUpperCase();
      const forward = () => new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      const steps = Math.max(1, Math.ceil((to - from) / 0.03));

      for (let i = 0; i <= steps; i++) {
        const s = from + ((to - from) * i) / steps;

        // You can't reach under the net, only over it.
        const across = inArena() && ball.pos.y < arena.net.top
          && (ball.pos.x - arena.net.x) * (player.pos.x - arena.net.x) < 0;
        if (!tracked.ball && !grip && !ball.held && !across) {
          const contact = touchBall(angle, weight, s);
          if (contact.gap <= ballRadius + BALL_FORGIVENESS) {
            tracked.ball = true;
            strikeBall(contact, angle, weight);
          }
        }

        // Swords only shove; the ball does the real damage.
        if (!tracked.body && inArena() && camera.position.y > arena.net.top) {
          const { bot } = arenaControl;
          const contact = touchBody(angle, weight, s, bot.pos, 8, 72);
          if (contact.gap <= 18) {
            tracked.body = true;
            const push = forward().setY(0).normalize();
            knock(bot, { x: push.x * (180 + 60 * weight), y: 130, z: push.z * (180 + 60 * weight) }, 0.25);
            connect(weight, contact.s);
            audio.land(700);
            award('SHOVE', 35);
            ui.hit(`${name} SHOVE`);
          }
        } else if (!tracked.body && !inArena()) {
          const contact = touchBody(angle, weight, s, map.dummy, 30, 70);
          if (contact.gap <= 14) {
            tracked.body = true;
            dummy.hit(forward(), 2 + 2 * weight);
            connect(weight, contact.s);
            audio.land(400 + 300 * weight);
            award('SWORDPLAY', 15);
            const damage = Math.round([30, 50, 80][weight] * (1.35 - 0.65 * contact.u));
            ui.hit(`DUMMY · ${name} · ${where(contact.u)} · ${damage} damage`);
          }
        }
      }
    }

    // Swing and charge sounds, and the tutorial's swing steps.
    function swordSounds() {
      if (sword.phase === 'release' && heard.swing !== sword.swings) {
        heard.swing = sword.swings;
        audio.swing(sword.weight);
        tutorialEvent('swing');
        if (sword.weight === 2) tutorialEvent('heavy');
      }
      const weight = sword.phase === 'windup' && sword.charging ? sword.weight : 0;
      if (weight > heard.weight) audio.charge(weight);
      heard.weight = weight;
    }

    /* ---------- HUD ---------- */

    function updateHud() {
      const swinging = sword.phase === 'windup' || sword.phase === 'release';
      // Fills while the button is held, past the medium mark up to heavy.
      const charging = sword.phase === 'windup' && sword.charging;
      let charge = null;
      if (charging) charge = Math.min(1, sword.time / swords.HOLDS[2]);
      else if (swinging && sword.weight) charge = sword.weight / 2;

      let board = null;
      const { match, survival, session } = arenaControl;
      if (survival) {
        board = {
          nameYou: 'LIVES', you: '♥'.repeat(survival.lives) || '—', percentYou: `${match.percent.you}%`,
          nameBot: 'SCORE', bot: survival.score, percentBot: `BEST ${best}`,
        };
      } else if (match) {
        board = {
          nameYou: 'YOU', you: match.score.you, percentYou: `${match.percent.you}%`,
          nameBot: session.name, bot: match.score.bot, percentBot: `${match.percent.bot}%`,
        };
      }

      const rank = styles.rank(style);
      ui.hud({
        speed: Math.round(Math.hypot(player.vel.x, player.vel.z)),
        state: [
          (player.mantle && 'mantle') || (player.slamming && 'slam') || (player.onGround ? 'ground' : 'air'),
          player.ducked && !player.mantle && 'crouched',
          !player.onGround && !player.mantle && player.airJumps > 0 && 'double jump ready',
          autoHop && 'auto-hop',
          muted && 'muted',
        ].filter(Boolean).join(' · '),
        aimAngle: swinging ? sword.angle : sword.aim,
        swinging,
        weight: sword.weight,
        weightName: swords.WEIGHTS[sword.weight],
        charge,
        guarding: swords.parrying(sword),
        arena: board,
        rally: rally.count,
        ballSpeed: Math.round(length(ball.vel)),
        style: { ...rank, points: style.points, recent: style.recent },
      });
    }

    const ndc = new THREE.Vector3();
    const inverse = new THREE.Quaternion();

    // Point at an off-screen ball, and close a ring on the crosshair as one comes at you.
    function ballCues() {
      const time = combat.timeToImpact(ball, player.pos);
      const mine = ball.owner === 'you' && clock - ball.ownerTime < 0.5;
      const ring = !mine && !grip && time < 0.8 ? { scale: 1 + time * 3, now: time < 0.22 } : null;

      let arrow = null;
      const speed = length(ball.vel);
      if (inArena() || speed > 200) {
        inverse.copy(camera.quaternion).invert();
        ndc.set(ball.pos.x, ball.pos.y, ball.pos.z).sub(camera.position).applyQuaternion(inverse);
        const behind = ndc.z > 0;
        const half = Math.tan((camera.fov * Math.PI) / 360);
        const x = ndc.x / (Math.abs(ndc.z) * half * camera.aspect || 1);
        const y = ndc.y / (Math.abs(ndc.z) * half || 1);
        if (behind || Math.abs(x) > 1 || Math.abs(y) > 1) {
          const angle = Math.atan2(behind && Math.abs(ndc.y) < Math.abs(ndc.x) ? -ndc.y * 0.3 : -ndc.y, ndc.x);
          arrow = {
            x: window.innerWidth * (0.5 + Math.cos(angle) * 0.42),
            y: window.innerHeight * (0.5 + Math.sin(angle) * 0.4),
            angle,
            danger: time < 1.2,
          };
        }
      }
      ui.indicator(arrow, ring);
    }

    /* ---------- Frame ---------- */

    // Put a little body into each cut, more for a heavier one, and shake on hits and slams.
    function cameraAngles() {
      const kick = sword.phase === 'release'
        ? Math.sin(swords.progress(sword) * Math.PI) * [1, 1.5, 2.2][sword.weight]
        : 0;
      const shake = Math.sin(performance.now() * 0.075) * (impact * 0.035 + punch * 0.015);
      camera.rotation.set(
        pitch + Math.sin(sword.angle) * kick * 0.035 - impact * 0.06,
        yaw,
        -Math.cos(sword.angle) * kick * 0.03 + shake,
      );
    }

    // Behind the menus, circle the court.
    function titleCamera(time) {
      const { center, net } = arena;
      const angle = time * 0.06 + 2.4;
      camera.position.set(center.x + Math.cos(angle) * 1100, center.y + 430, center.z + Math.sin(angle) * 1100);
      camera.lookAt(center.x, center.y + 40, center.z);
      sky.position.copy(camera.position);
      followShadows(center);
      pads.forEach((pad) => pad.update(time));
      ballView.update({
        position: { x: center.x, y: net.top + 70 + Math.sin(time * 1.4) * 14, z: center.z },
        velocity: { x: 0, y: 0, z: 0 },
        onGround: false,
      }, camera, 0);
    }

    let last = performance.now();
    function frame(now) {
      const dt = Math.max(0, Math.min((now - last) / 1000, 0.25));
      last = now;

      if (!inGame) {
        titleCamera(now / 1000);
        audio.setIntensity(0);
        audio.setHum(0, 0, 0);
        renderer.clear();
        renderer.render(scene, camera);
        requestAnimationFrame(frame);
        return;
      }

      let scaled = dt;
      if (playing) {
        if (slow.time > 0) {
          slow.time -= dt;
          scaled = dt * slow.scale;
        }
        accumulator += scaled;
        for (; accumulator >= tickTime; accumulator -= tickTime) tick();
        stepOffset -= stepOffset * Math.min(1, scaled * 14);
        if (hitStop > 0) {
          hitStop -= scaled;
        } else {
          freezeAt = null;
          swords.update(sword, scaled);
        }
        swordSounds();
        if (inArena()) arenaControl.update(dt);
        styles.update(style, scaled);
        impact *= Math.exp(-9 * scaled);
        punch *= Math.exp(-10 * scaled);
      }
      if (!inGame) {
        requestAnimationFrame(frame);
        return;
      }

      const alpha = accumulator / tickTime;
      const eye = eyePosition();
      camera.position.set(
        prevEye.x + (eye.x - prevEye.x) * alpha,
        prevEye.y + (eye.y - prevEye.y) * alpha + stepOffset - impact * 18,
        prevEye.z + (eye.z - prevEye.z) * alpha,
      );
      cameraAngles();
      // Hits are judged after the camera is placed, so they match exactly what is drawn.
      if (playing) {
        checkHits();
        updateGrip(scaled);
        dummy.update(scaled);
        pads.forEach((pad) => pad.update(clock));
      }
      sky.position.copy(camera.position);
      followShadows(camera.position);
      ballView.update({
        position: {
          x: prevBall.x + (ball.pos.x - prevBall.x) * alpha,
          y: prevBall.y + (ball.pos.y - prevBall.y) * alpha,
          z: prevBall.z + (ball.pos.z - prevBall.z) * alpha,
        },
        velocity: ball.vel,
        onGround: ball.onGround,
        curving: !!ball.curve && !ball.curve.dip,
        held: !!ball.held,
      }, camera, playing ? scaled : 0);
      const { bot, brain, match } = arenaControl;
      if (bot) botView.update(bot, brain.yaw ?? Math.PI / 2, brain.swing, brain.params.windup, playing ? scaled : 0);
      viewmodel.update(sword, {
        speed: Math.hypot(player.vel.x, player.vel.z),
        velY: player.vel.y,
        onGround: player.onGround,
        mantling: !!player.mantle,
        impact,
        freeze: freezeAt,
        turnX: yaw - lastLook.yaw,
        turnY: lastLook.pitch - pitch,
        cameraQuaternion: camera.quaternion,
      }, playing && hitStop <= 0 ? scaled : 0);
      lastLook = { yaw, pitch };
      updateHud();
      ballCues();

      const { pan, near } = hearing(ball.pos);
      audio.setHum(playing && !ball.held ? length(ball.vel) : 0, near, pan);
      const heated = rally.count >= 5 || (match && Math.max(match.score.you, match.score.bot) === match.winScore - 1);
      audio.setIntensity(inArena() ? (heated ? 2 : 1) : 0);

      renderer.clear();
      renderer.render(scene, camera);
      renderer.clearDepth();
      renderer.render(viewmodel.scene, viewmodel.camera);
      requestAnimationFrame(frame);
    }

    /* ---------- Input ---------- */

    async function lockPointer() {
      ui.error('');
      try {
        try {
          await canvas.requestPointerLock({ unadjustedMovement: true }); // raw mouse input
        } catch (e) {
          if (e.name !== 'NotSupportedError') throw e;
          await canvas.requestPointerLock();
        }
      } catch {
        if (inGame) ui.show('pause');
        ui.error('Could not capture the mouse. Wait a second and click again, or open index.html in Edge or Chrome.');
      }
    }

    function play(action) {
      action();
      ui.show(null);
      lockPointer();
    }

    const ui = G1.createUI({
      click() {
        audio.unlock();
        audio.startMusic();
        audio.click();
      },
      tournament() {
        selected = Math.min(progress, modes.OPPONENTS.length - 1);
        ui.ladder(modes.OPPONENTS, progress, selected);
        ui.show('tournament');
      },
      pick(index) {
        selected = Number(index);
        ui.ladder(modes.OPPONENTS, progress, selected);
      },
      fight: () => play(() => startArena(tournamentSession(selected))),
      quick: (level) => play(() => startArena(quickSession(level))),
      survival: () => play(() => startArena(survivalSession())),
      tutorial: () => play(() => startPractice(true)),
      practice: () => play(() => startPractice(false)),
      resume: () => play(() => {}),
      restart: () => play(() => (inArena() ? startArena(arenaControl.session) : startPractice(!!tutorial))),
      next: () => play(() => startArena(tournamentSession(lastResult.session.index + 1))),
      rematch: () => play(() => startArena(lastResult.session)),
      quit: toTitle,
    });

    document.addEventListener('pointerlockchange', () => {
      playing = document.pointerLockElement === canvas;
      keys.clear();
      jumpQueued = false;
      wheelQueued = false;
      slamQueued = false;
      swords.letGo(sword); // a release outside the lock would never arrive
      if (playing) {
        ui.show(null);
        // A focused button or slider would otherwise react to Space and the arrow keys.
        document.activeElement.blur();
      } else if (inGame && ui.screen === null) {
        $('restart').textContent = inArena() ? 'Restart match' : 'Restart';
        audio.setHum(0, 0, 0);
        ui.show('pause');
      }
    });

    document.addEventListener('mousemove', (e) => {
      if (!playing) return;
      const scale = (sensitivity * M_YAW * Math.PI) / 180;
      yaw -= e.movementX * scale;
      pitch = Math.max(-1.55, Math.min(1.55, pitch - e.movementY * scale));
      swords.look(sword, e.movementX, e.movementY, scale);
    });

    document.addEventListener('mousedown', (e) => {
      if (!playing) return;
      if (e.button === 0) swords.attack(sword);
      if (e.button !== 2) return;
      const action = swords.guard(sword);
      if (action === 'feint') {
        audio.feint();
        tutorialEvent('feint');
      } else if (action === 'parry') {
        audio.guard();
      }
    });
    document.addEventListener('mouseup', (e) => { if (e.button === 0) swords.letGo(sword); });
    document.addEventListener('contextmenu', (e) => { if (playing) e.preventDefault(); });

    function setMuted(on) {
      muted = on;
      audio.setVolume('sfx', on ? 0 : volumes.sfx);
      audio.setVolume('music', on ? 0 : volumes.music);
    }

    function setDevMode(on) {
      devMode = on;
      autoHop = false;
      $('dev').classList.toggle('hidden', !on);
      updateDev();
      ui.hit(on ? 'DEV MODE UNLOCKED' : 'DEV MODE OFF');
    }

    function updateDev() {
      $('dev').textContent = `DEV · B auto-hop ${autoHop ? 'on' : 'off'} · R respawn · G summon ball`;
    }

    document.addEventListener('keydown', (e) => {
      if (!e.repeat) {
        typed = [...typed, e.code].slice(-10);
        if (typed.join(' ') === KONAMI) {
          typed = [];
          setDevMode(!devMode);
        }
      }
      if (!playing) return;
      e.preventDefault();
      keys.add(e.code);
      if (e.repeat) return;
      if (e.code === 'Space') jumpQueued = true; // don't lose taps shorter than a tick
      if (e.code === 'ControlLeft' || e.code === 'ControlRight') slamQueued = true;
      if (e.code === 'KeyM') setMuted(!muted);
      if (!devMode) return;
      if (e.code === 'KeyR') respawn();
      if (e.code === 'KeyG') summonBall();
      if (e.code === 'KeyB') {
        autoHop = !autoHop;
        updateDev();
      }
    });
    document.addEventListener('keyup', (e) => keys.delete(e.code));
    window.addEventListener('blur', () => keys.clear());

    document.addEventListener('wheel', () => { if (playing) wheelQueued = true; }, { passive: true });

    // Crouch-walking with Ctrl+W would otherwise close the tab without warning.
    window.addEventListener('beforeunload', (e) => { if (playing) e.preventDefault(); });

    window.addEventListener('resize', () => {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
      viewmodel.resize(window.innerWidth / window.innerHeight);
    });

    const bindSlider = (id, value, apply) => {
      const slider = $(id);
      const output = $(`${id}-value`);
      slider.value = value;
      output.textContent = value;
      slider.addEventListener('input', () => {
        const next = Number(slider.value);
        output.textContent = next;
        apply(next);
      });
    };
    bindSlider('sensitivity', sensitivity, (value) => {
      sensitivity = value;
      save('sensitivity', value);
    });
    for (const kind of ['sfx', 'music']) {
      audio.setVolume(kind, volumes[kind]);
      bindSlider(`${kind}-volume`, volumes[kind], (value) => {
        volumes[kind] = value;
        muted = false;
        audio.setVolume(kind, value);
        save(`${kind}Volume`, value);
      });
    }

    respawn();
    resetBall();
    $('loading').remove();
    toTitle();
    requestAnimationFrame(frame);
  };
})();
