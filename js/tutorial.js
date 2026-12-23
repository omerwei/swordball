// A guided tour of the moves on the practice map. No rendering dependencies.
(() => {
  const G1 = (window.G1 = window.G1 || {});

  // goal: the game event that counts toward a step; amount: how many (or how far) it takes.
  const STEPS = [
    { goal: 'walk', amount: 350, title: 'Move', text: 'WASD to move, mouse to look. Shift sprints.' },
    { goal: 'doubleJump', amount: 1, title: 'Double jump', text: 'Jump, then press Space again in mid-air.' },
    { goal: 'slam', amount: 1, title: 'Ground slam', text: 'Jump and press Ctrl to drive yourself down.' },
    { goal: 'swing', amount: 3, title: 'Swing', text: 'Flick the mouse to choose a direction, then left click.' },
    { goal: 'heavy', amount: 1, title: 'Heavy attack', text: 'Hold left click until the bar is full.' },
    { goal: 'feint', amount: 1, title: 'Feint', text: 'Start a swing, then right click to cancel it.' },
    { goal: 'strike', amount: 2, title: 'Strike the ball', text: 'It goes the way your sword is moving. The base hits hardest.' },
    { goal: 'curve', amount: 1, title: 'Curveball', text: 'Clip it with the outer half: it bends back to your crosshair.' },
    { goal: 'parry', amount: 2, title: 'Parry', text: 'The dummy serves. Right click just before it reaches you.' },
  ];
  const DONE = { title: 'Training complete', text: 'Step on a glowing pad, or press Esc for the menu.' };

  const createTutorial = () => ({ index: 0, count: 0 });
  const current = (t) => STEPS[t.index] ?? DONE;
  const finished = (t) => t.index >= STEPS.length;

  // Returns true when this event completes the current step.
  function advance(t, goal, amount = 1) {
    const step = STEPS[t.index];
    if (!step || step.goal !== goal) return false;
    t.count += amount;
    if (t.count < step.amount) return false;
    t.index++;
    t.count = 0;
    return true;
  }

  G1.tutorial = { STEPS, createTutorial, current, finished, advance };
})();
