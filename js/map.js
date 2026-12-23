// Map layout: collision brushes that world.js also turns into meshes.
(() => {
  const G1 = (window.G1 = window.G1 || {});
  const { box, prism, vec } = G1.movement;
  const dummy = vec(-680, 0, 60);
  // The combat arena: a volleyball court in the sky, far from the practice map. You serve from
  // -x, the AI from +x. Invisible walls keep the ball in, but not the players.
  const arenaCenter = vec(0, 1600, 6500);
  const arena = {
    center: arenaCenter,
    half: 700,
    net: { x: arenaCenter.x, top: arenaCenter.y + 110 },
    playerSpawn: vec(-350, arenaCenter.y + 1, arenaCenter.z),
    botSpawn: vec(350, arenaCenter.y + 1, arenaCenter.z),
    serve: {
      you: vec(-200, arenaCenter.y + 120, arenaCenter.z),
      bot: vec(200, arenaCenter.y + 120, arenaCenter.z),
    },
    killY: arenaCenter.y - 450,
  };
  // Teleporter pads on the practice map, one per AI difficulty.
  const pads = [
    { difficulty: 'easy', at: vec(-520, 0, -60), color: 0x46d96b },
    { difficulty: 'normal', at: vec(-520, 0, 40), color: 0xffc23d },
    { difficulty: 'hard', at: vec(-520, 0, 140), color: 0xff4545 },
  ];

  const stairs = Array.from({ length: 12 }, (_, i) =>
    box(-134 + i * 32, 0, 414, -102 + i * 32, (i + 1) * 16, 542, 'concrete'));

  const brushes = [
    // The floating rectangle, plus two islands: one jumpable at a run, one that needs a sprint.
    box(-1200, -64, -800, 1200, 0, 800, 'floor'),
    box(1340, -64, -200, 1740, 0, 200, 'floor'),
    box(1940, -64, -120, 2180, 0, 120, 'floor'),

    // Crates: 40 and 56 can be jumped onto, 72 is mantled or crouch-jumped.
    box(-500, 0, -200, -404, 40, -104, 'crate'),
    box(-340, 0, -200, -244, 56, -104, 'crate'),
    box(-180, 0, -200, -84, 72, -104, 'crate'),

    // Crouch tunnel.
    box(-660, 0, 200, -420, 60, 216, 'concrete'),
    box(-660, 0, 344, -420, 60, 360, 'concrete'),
    box(-660, 60, 200, -420, 76, 360, 'concrete'),

    // Stairs up to the deck.
    ...stairs,
    box(250, 0, 350, 506, 192, 606, 'concrete'),

    // Walkable ramp and ledge.
    prism([[-600, 0], [-280, 0], [-280, 128]], -620, -440, 'concrete'),
    box(-280, 0, -620, -24, 128, -440, 'concrete'),

    // Surf ramp, too steep to stand on. Drop onto it from the deck.
    prism([[238, 0], [518, 0], [378, 192]], -640, 300, 'surf'),

    // The practice dummy's solid body (drawn by props.js).
    box(dummy.x - 12, 0, dummy.z - 12, dummy.x + 12, 76, dummy.z + 12, 'hidden'),

    box(arenaCenter.x - arena.half, arenaCenter.y - 64, arenaCenter.z - arena.half,
      arenaCenter.x + arena.half, arenaCenter.y, arenaCenter.z + arena.half, 'arena'),
  ];

  const { x: cx, y: floorY, z: cz } = arenaCenter;
  const h = arena.half;
  const wall = (x0, z0, x1, z1) => box(x0, floorY - 64, z0, x1, floorY + 2000, z1, 'hidden');
  // Around the court, for the ball (and for aiming) only.
  const ballWalls = [
    wall(cx - h - 64, cz - h - 64, cx - h, cz + h + 64),
    wall(cx + h, cz - h - 64, cx + h + 64, cz + h + 64),
    wall(cx - h, cz - h - 64, cx + h, cz - h),
    wall(cx - h, cz + h, cx + h, cz + h + 64),
  ];
  // The ball can clear the net; players can't, so it goes up as high as they can jump.
  const net = box(cx - 3, floorY, cz - h, cx + 3, arena.net.top, cz + h, 'hidden');
  const barrier = box(cx - 4, floorY, cz - h - 200, cx + 4, floorY + 1000, cz + h + 200, 'hidden');

  G1.map = {
    brushes,
    playerBrushes: [...brushes, barrier],
    ballBrushes: [...brushes, ...ballWalls, net],
    aimBrushes: [...brushes, ...ballWalls],
    dummy,
    arena,
    pads,
    ballSpawn: vec(-760, 17, -60),
    spawn: vec(-900, 1, 0),
    spawnYaw: -Math.PI / 2,
    killY: -1200,
  };
})();
