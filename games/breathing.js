/* Breathing exercise.
   To add another game, create a file like this one in /games, push an object onto
   window.CravingGames, and add a <script> tag for it in index.html (and to sw.js). */
(window.CravingGames = window.CravingGames || []).push({
  id: 'breathing',
  name: 'Breathing',
  description: 'Follow the circle for about 90 seconds. It slows your body down and lets the urge pass.',

  start(stage, { exit }) {
    const PATTERNS = {
      box:  { label: 'Box 4-4-4-4', cycles: 6, phases: [['Breathe in', 4, 'grow'], ['Hold', 4, 'hold'], ['Breathe out', 4, 'shrink'], ['Hold', 4, 'hold']] },
      calm: { label: 'Calm 4-7-8',  cycles: 4, phases: [['Breathe in', 4, 'grow'], ['Hold', 7, 'hold'], ['Breathe out', 8, 'shrink']] },
    };
    let patternKey = 'box';
    let running = false;
    let phaseTimer = null;
    let tickTimer = null;
    let cycle = 0;

    stage.innerHTML = `
      <div class="breath">
        <div class="seg">
          ${Object.entries(PATTERNS).map(([k, p]) =>
            `<button data-p="${k}" class="${k === patternKey ? 'on' : ''}">${p.label}</button>`).join('')}
        </div>
        <div class="breath-area">
          <div class="breath-ring"></div>
          <div class="breath-circle"></div>
          <div class="breath-text"><div class="breath-phase">Ready?</div><div class="breath-count"></div></div>
        </div>
        <p class="breath-cycles muted"></p>
        <button class="btn breath-start">Start</button>
        <button class="btn secondary breath-done" hidden>I'm done</button>
      </div>`;

    const q = s => stage.querySelector(s);
    const circle = q('.breath-circle');
    const phaseEl = q('.breath-phase');
    const countEl = q('.breath-count');
    const cyclesEl = q('.breath-cycles');
    const startBtn = q('.breath-start');
    const doneBtn = q('.breath-done');

    function setScale(scale, seconds) {
      circle.style.transitionDuration = seconds + 's';
      circle.style.transform = `scale(${scale})`;
    }

    function stop() {
      running = false;
      clearTimeout(phaseTimer);
      clearInterval(tickTimer);
    }

    function reset(message) {
      stop();
      setScale(0.45, 0.8);
      phaseEl.textContent = message || 'Ready?';
      countEl.textContent = '';
      startBtn.textContent = 'Start';
    }

    function runPhase(i) {
      const p = PATTERNS[patternKey];
      if (i >= p.phases.length) {
        cycle++;
        cyclesEl.textContent = `${cycle} of ${p.cycles} breaths`;
        if (cycle >= p.cycles) {
          reset('Well done');
          cyclesEl.textContent = "How's the craving now?";
          startBtn.textContent = 'Go again';
          doneBtn.hidden = false;
          return;
        }
        i = 0;
      }
      const [label, secs, kind] = p.phases[i];
      phaseEl.textContent = label;
      if (kind === 'grow') setScale(1, secs);
      if (kind === 'shrink') setScale(0.45, secs);
      navigator.vibrate?.(25);

      let left = secs;
      countEl.textContent = left;
      clearInterval(tickTimer);
      tickTimer = setInterval(() => {
        left--;
        if (left > 0) countEl.textContent = left;
      }, 1000);
      phaseTimer = setTimeout(() => runPhase(i + 1), secs * 1000);
    }

    startBtn.addEventListener('click', () => {
      if (running) { reset('Paused'); return; }
      running = true;
      cycle = 0;
      doneBtn.hidden = true;
      cyclesEl.textContent = `0 of ${PATTERNS[patternKey].cycles} breaths`;
      startBtn.textContent = 'Stop';
      runPhase(0);
    });

    doneBtn.addEventListener('click', exit);

    q('.seg').addEventListener('click', e => {
      const b = e.target.closest('[data-p]');
      if (!b) return;
      patternKey = b.dataset.p;
      stage.querySelectorAll('.seg button').forEach(x => x.classList.toggle('on', x === b));
      cyclesEl.textContent = '';
      doneBtn.hidden = true;
      reset();
    });

    return stop;   // called when you leave the game
  },
});
