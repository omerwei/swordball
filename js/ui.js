// Menus, screens and the heads-up display.
(() => {
  const G1 = (window.G1 = window.G1 || {});

  G1.createUI = (handlers) => {
    const $ = (id) => document.getElementById(id);
    const screens = [...document.querySelectorAll('[data-screen]')];
    let screen = 'main';
    let returnTo = 'main'; // where Back goes from controls and settings

    const toggle = (id, show) => $(id).classList.toggle('hidden', !show);
    const restart = (element, className) => {
      element.classList.remove(className);
      void element.offsetWidth; // restart the animation
      element.classList.add(className);
    };
    const setText = (id, text) => {
      const element = $(id);
      if (element.textContent !== String(text)) element.textContent = text;
    };

    function show(name) {
      screen = name;
      if (name === 'main' || name === 'pause') returnTo = name;
      $('menu').classList.toggle('hidden', !name);
      $('menu').classList.toggle('title', returnTo === 'main');
      screens.forEach((s) => s.classList.toggle('hidden', s.dataset.screen !== name));
      $('error').textContent = '';
      $('pause-error').textContent = '';
    }

    $('menu').addEventListener('click', (e) => {
      const button = e.target.closest('button[data-action]');
      if (!button || button.disabled) return;
      handlers.click();
      const { action, arg } = button.dataset;
      if (action === 'screen') show(arg);
      else if (action === 'back') show(returnTo);
      else handlers[action](arg);
    });

    function ladder(opponents, progress, selected) {
      $('ladder').replaceChildren(...opponents.map((opponent, i) => {
        const item = document.createElement('li');
        const state = i < progress ? 'beaten' : i === progress ? 'next' : 'locked';
        const button = document.createElement('button');
        button.dataset.action = 'pick';
        button.dataset.arg = i;
        button.disabled = state === 'locked';
        button.className = `${state}${i === selected ? ' selected' : ''}`;
        const swatch = document.createElement('i');
        swatch.style.background = `#${opponent.color.toString(16).padStart(6, '0')}`;
        const name = document.createElement('b');
        name.textContent = `${opponent.name} ${opponent.title}`;
        const blurb = document.createElement('small');
        blurb.textContent = state === 'locked' ? 'Beat the one above to unlock.' : opponent.blurb;
        button.append(swatch, name, blurb);
        if (state === 'beaten') button.append(Object.assign(document.createElement('em'), { textContent: '✔' }));
        item.append(button);
        return item;
      }));
      setText('champion', progress >= opponents.length ? '★ You are the Skycourt Champion ★' : '');
    }

    function results({ title, subtitle, stats, next }) {
      setText('result-title', title);
      setText('result-sub', subtitle);
      $('result-stats').replaceChildren(...stats.flatMap(([label, value]) => [
        Object.assign(document.createElement('dt'), { textContent: label }),
        Object.assign(document.createElement('dd'), { textContent: value }),
      ]));
      toggle('result-next', next);
      show('results');
    }

    function objective(step, number, total) {
      toggle('objective', !!step);
      if (!step) return;
      setText('objective-step', number ? `TRAINING ${number}/${total}` : 'TRAINING');
      setText('objective-title', step.title);
      setText('objective-text', step.text);
    }

    function hud(data) {
      setText('speed', data.speed);
      setText('state', data.state);

      const aim = $('aim');
      aim.style.transform = `rotate(${-data.aimAngle}rad)`;
      aim.classList.toggle('swinging', data.swinging);
      aim.classList.toggle('heavy', data.swinging && data.weight === 2);
      $('charge').className = `${data.charge === null ? 'hidden ' : ''}${data.weightName}`;
      setText('charge-label', `${data.weightName.toUpperCase()} ATTACK`);
      $('charge-fill').style.width = `${(data.charge ?? 0) * 100}%`;
      toggle('guard', data.guarding);

      toggle('arena', !!data.arena);
      if (data.arena) {
        setText('score-you', data.arena.you);
        setText('score-bot', data.arena.bot);
        setText('percent-you', data.arena.percentYou);
        setText('percent-bot', data.arena.percentBot);
        setText('name-you', data.arena.nameYou);
        setText('bot-label', data.arena.nameBot);
      }

      toggle('rally', data.rally >= 2);
      if (data.rally >= 2) {
        setText('rally-count', `×${data.rally}`);
        setText('rally-speed', `${data.ballSpeed} u/s`);
        $('rally').dataset.heat = data.rally >= 9 ? 'white' : data.rally >= 5 ? 'red' : 'orange';
      }

      toggle('style', data.style.points > 0 || data.style.recent.length > 0);
      setText('style-rank', data.style.letter);
      $('style-rank').dataset.rank = data.style.letter;
      $('style-fill').style.width = `${data.style.progress * 100}%`;
      setText('style-list', [...data.style.recent].reverse()
        .map((r) => `${r.points > 0 ? '+' : ''}${r.points} ${r.name}`).join('\n'));
    }

    // An arrow at the edge of the screen toward a ball you can't see, and a ring that closes as
    // one comes at you.
    function indicator(arrow, ring) {
      toggle('ball-arrow', !!arrow);
      if (arrow) {
        $('ball-arrow').style.transform = `translate(${arrow.x}px, ${arrow.y}px) rotate(${arrow.angle}rad)`;
        $('ball-arrow').classList.toggle('danger', arrow.danger);
      }
      toggle('warning', !!ring);
      if (ring) {
        $('warning').style.transform = `translate(-50%, -50%) scale(${ring.scale})`;
        $('warning').classList.toggle('now', ring.now);
      }
    }

    return {
      show,
      ladder,
      results,
      objective,
      hud,
      indicator,
      banner(text) {
        setText('banner', text);
        restart($('banner'), 'show');
      },
      hit(text) {
        $('hit').textContent = text;
        restart($('hit'), 'show');
      },
      flash(kind) {
        $('flash').className = kind;
        restart($('flash'), 'show');
      },
      error(text) {
        setText(screen === 'pause' ? 'pause-error' : 'error', text);
      },
      get screen() { return screen; },
    };
  };
})();
