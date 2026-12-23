// Game modes: the tournament ladder, survival and match statistics. No rendering dependencies.
(() => {
  const G1 = (window.G1 = window.G1 || {});

  // Each opponent is a difficulty with a personality on top.
  const OPPONENTS = [
    {
      name: 'PIP', title: 'the Squire', level: 'easy', color: 0x46d96b, params: {},
      blurb: 'Still learning which end of the sword is sharp.',
    },
    {
      name: 'BRANNOC', title: 'the Wall', level: 'normal', color: 0xaab4c8,
      params: { parry: 0.9, speed: 0.8, curve: 0, weights: [0.7, 0.3, 0], aimError: 0.18 },
      blurb: 'Blocks almost everything. Make him chase it.',
    },
    {
      name: 'SABLE', title: 'the Trickster', level: 'normal', color: 0xa45cff,
      params: { curve: 0.85, parry: 0.45, weights: [0.3, 0.5, 0.2] },
      blurb: 'Nearly every shot bends. Watch the trail.',
    },
    {
      name: 'VEX', title: 'the Hawk', level: 'hard', color: 0xff8a1f,
      params: { jump: 1, spike: 1, parry: 0.5, windup: 0.4, reaction: 0.2 },
      blurb: 'Leaps at the net and hammers it down on you.',
    },
    {
      name: 'AURELIA', title: 'the Champion', level: 'hard', color: 0xff4545,
      params: { parry: 0.82, curve: 0.45, spike: 0.5 },
      blurb: 'Undefeated. Until now?',
    },
  ];
  const TOURNAMENT_SCORE = 3;
  const SURVIVAL_LIVES = 3;
  // The survival opponent never misses a block; it's the ball that gets you.
  const SURVIVAL = { level: 'normal', color: 0x3ad1ff, params: { parry: 10, curve: 0.25, aimError: 0.08, speed: 1 } };

  // progress: number of opponents beaten, in ladder order.
  const unlocked = (progress, index) => index <= progress;
  const record = (progress, index) => Math.max(progress, index + 1);

  const createSurvival = () => ({ lives: SURVIVAL_LIVES, score: 0 });

  const createStats = () => ({
    strikes: 0, parries: 0, perfects: 0, curves: 0, spikes: 0,
    bestRally: 0, topSpeed: 0, ringOuts: 0, falls: 0, peakStyle: 0, peakRank: 'D',
  });

  G1.modes = {
    OPPONENTS, TOURNAMENT_SCORE, SURVIVAL_LIVES, SURVIVAL,
    unlocked, record, createSurvival, createStats,
  };
})();
