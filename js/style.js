// Style meter: flashy, varied play fills it; repetition counts for less and it drains over time.
(() => {
  const G1 = (window.G1 = window.G1 || {});

  const RANKS = [
    ['D', 0], ['C', 120], ['B', 280], ['A', 480], ['S', 720], ['SS', 1000], ['SSS', 1350],
  ];
  const MAX = 1600;

  const createStyle = () => ({ points: 0, recent: [], idle: 0 });

  function award(style, name, points) {
    const repeats = style.recent.filter((r) => r.name === name).length;
    const gained = points > 0 ? Math.round(points * Math.max(0.3, 1 - 0.25 * repeats)) : points;
    style.points = Math.max(0, Math.min(MAX, style.points + gained));
    style.recent = [...style.recent, { name, points: gained }].slice(-5);
    style.idle = 0;
    return gained;
  }

  // Higher ranks drain faster, so you have to keep it up.
  function update(style, dt) {
    style.idle += dt;
    style.points = Math.max(0, style.points - (12 + style.points * 0.04) * dt);
    if (style.idle > 4) style.recent = [];
  }

  function rank(style) {
    let i = 0;
    while (i + 1 < RANKS.length && style.points >= RANKS[i + 1][1]) i++;
    const next = RANKS[i + 1]?.[1] ?? MAX;
    return { letter: RANKS[i][0], progress: Math.min(1, (style.points - RANKS[i][1]) / (next - RANKS[i][1])) };
  }

  G1.style = { createStyle, award, update, rank };
})();
