/* Pathways: connect each pair of matching dots with a line.
   Lines can't cross, and every square must be filled.
   Puzzles come from games/pathways-puzzles.js (made by tools/make_pathways.py);
   each one has exactly one solution. */
(window.CravingGames = window.CravingGames || []).push({
  id: 'pathways',
  name: 'Pathways',
  description: 'Connect matching dots with lines that don\'t cross, and fill every square. A calm puzzle that needs just enough focus.',

  start(stage, { exit }) {
    const ALL = window.PATHWAYS_PUZZLES || {};
    const SIZES = Object.keys(ALL).map(Number).sort((a, b) => a - b);
    const COLORS = ['#409bbe', '#e4572e', '#3fa34d', '#d6c200', '#8e5bd6', '#f08a24', '#e85d9c', '#1f7a7a', '#9b6a3c', '#2b4c7e'];
    const STORE_KEY = 'pausa.pathways';

    if (!SIZES.length) {
      stage.innerHTML = '<div class="card empty">Puzzles failed to load.</div>';
      return () => {};
    }

    // Per-viewer convenience only: remembered size and how far you got.
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch (e) { /* ignore */ }
    let size = ALL[saved.size] ? Number(saved.size) : SIZES[0];
    const progress = saved.progress || {};
    const persist = () => {
      try { localStorage.setItem(STORE_KEY, JSON.stringify({ size, progress })); } catch (e) { /* ignore */ }
    };

    stage.innerHTML = `
      <div class="pw">
        <div class="seg pw-sizes">
          ${SIZES.map(s => `<button data-size="${s}">${s}×${s}</button>`).join('')}
        </div>
        <div class="pw-info">
          <span class="pw-label muted"></span>
          <span class="pw-status"></span>
        </div>
        <div class="pw-board"><canvas></canvas></div>
        <div class="pw-solved" hidden>
          <strong>Solved</strong>
          <span class="muted">Nice focus. How's the craving now?</span>
        </div>
        <div class="pw-actions">
          <button class="btn secondary pw-reset">Reset</button>
          <button class="btn secondary pw-next">Skip</button>
        </div>
        <button class="btn secondary pw-done" hidden>I'm done</button>
      </div>`;

    const q = s => stage.querySelector(s);
    const canvas = q('canvas');
    const ctx = canvas.getContext('2d');
    const labelEl = q('.pw-label');
    const statusEl = q('.pw-status');
    const solvedEl = q('.pw-solved');
    const nextBtn = q('.pw-next');
    const doneBtn = q('.pw-done');

    let n = 5;          // grid size
    let k = 0;          // number of colours
    let dots = [];      // cell -> colour index or -1
    let ends = [];      // colour -> [cellA, cellB]
    let paths = [];     // colour -> array of cells, starting at one of its dots
    let solved = false;
    let drag = null;    // { c, path, snap }
    let cellPx = 0;     // cell size in CSS pixels

    function puzzleIndex() {
      return (progress[size] || 0) % ALL[size].length;
    }

    function load() {
      const str = ALL[size][puzzleIndex()];
      n = size;
      dots = new Array(n * n).fill(-1);
      ends = [];
      for (let i = 0; i < str.length; i++) {
        const ch = str[i];
        if (ch === '.') continue;
        const c = ch.charCodeAt(0) - 65;
        dots[i] = c;
        (ends[c] ||= []).push(i);
      }
      k = ends.length;
      paths = Array.from({ length: k }, () => []);
      solved = false;
      drag = null;
      stage.querySelectorAll('.pw-sizes button').forEach(b => b.classList.toggle('on', Number(b.dataset.size) === size));
      labelEl.textContent = `Puzzle ${puzzleIndex() + 1} of ${ALL[size].length}`;
      solvedEl.hidden = true;
      doneBtn.hidden = true;
      nextBtn.textContent = 'Skip';
      layout();
    }

    /* ---------- state helpers ---------- */
    function ownerGrid() {
      const own = new Array(n * n).fill(-1);
      paths.forEach((p, c) => p.forEach(i => { own[i] = c; }));
      return own;
    }
    function isComplete(c) {
      const p = paths[c];
      if (p.length < 2) return false;
      const [a, b] = ends[c];
      const s = p[0], e = p[p.length - 1];
      return (s === a && e === b) || (s === b && e === a);
    }
    function stats() {
      const own = ownerGrid();
      let filled = 0;
      for (let i = 0; i < n * n; i++) if (own[i] !== -1 || dots[i] !== -1) filled++;
      let connected = 0;
      for (let c = 0; c < k; c++) if (isComplete(c)) connected++;
      return { filled, connected };
    }

    /* ---------- drawing ---------- */
    function layout() {
      const avail = Math.min(stage.clientWidth || 340, 460);
      const css = Math.floor(avail / n) * n;
      cellPx = css / n;
      const dpr = window.devicePixelRatio || 1;
      canvas.style.width = css + 'px';
      canvas.style.height = css + 'px';
      canvas.width = Math.round(css * dpr);
      canvas.height = Math.round(css * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw();
    }

    function center(i) {
      const r = Math.floor(i / n), c = i % n;
      return [(c + 0.5) * cellPx, (r + 0.5) * cellPx];
    }

    function draw() {
      const css = getComputedStyle(document.documentElement);
      const surface = css.getPropertyValue('--surface').trim() || '#fff';
      const border = css.getPropertyValue('--border').trim() || '#ddd';
      const size = cellPx * n;

      ctx.clearRect(0, 0, size, size);
      ctx.fillStyle = surface;
      ctx.fillRect(0, 0, size, size);

      // tint of filled cells
      paths.forEach((p, c) => {
        ctx.fillStyle = COLORS[c % COLORS.length] + '2e';
        p.forEach(i => {
          const r = Math.floor(i / n), col = i % n;
          ctx.fillRect(col * cellPx, r * cellPx, cellPx, cellPx);
        });
      });

      // grid
      ctx.strokeStyle = border;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let g = 0; g <= n; g++) {
        const x = Math.min(g * cellPx, size - 0.5) + (g === 0 ? 0.5 : 0);
        ctx.moveTo(x, 0); ctx.lineTo(x, size);
        ctx.moveTo(0, x); ctx.lineTo(size, x);
      }
      ctx.stroke();

      // lines
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = cellPx * 0.3;
      paths.forEach((p, c) => {
        if (p.length < 2) return;
        ctx.strokeStyle = COLORS[c % COLORS.length];
        ctx.beginPath();
        p.forEach((i, idx) => {
          const [x, y] = center(i);
          if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        });
        ctx.stroke();
      });

      // dots
      for (let i = 0; i < n * n; i++) {
        if (dots[i] === -1) continue;
        const [x, y] = center(i);
        ctx.fillStyle = COLORS[dots[i] % COLORS.length];
        ctx.beginPath();
        ctx.arc(x, y, cellPx * 0.34, 0, Math.PI * 2);
        ctx.fill();
        if (isComplete(dots[i])) {
          ctx.strokeStyle = 'rgba(255,255,255,0.85)';
          ctx.lineWidth = Math.max(2, cellPx * 0.06);
          ctx.beginPath();
          ctx.arc(x, y, cellPx * 0.17, 0, Math.PI * 2);
          ctx.stroke();
          ctx.lineWidth = cellPx * 0.3;
        }
      }

      const { filled, connected } = stats();
      if (!solved) {
        statusEl.textContent = connected === k && filled < n * n
          ? 'All connected. Now fill every square.'
          : `Connected ${connected}/${k} · Filled ${Math.round((filled / (n * n)) * 100)}%`;
      }
    }

    /* ---------- input ---------- */
    function cellAt(e) {
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left, y = e.clientY - rect.top;
      if (x < 0 || y < 0 || x >= rect.width || y >= rect.height) return -1;
      const col = Math.floor(x / (rect.width / n));
      const row = Math.floor(y / (rect.height / n));
      return row * n + col;
    }

    function applyDrag() {
      const { c, path, snap } = drag;
      const used = new Set(path);
      paths[c] = path.slice();
      // Lines you cross get cut; they come back if you back off during the same drag.
      for (let o = 0; o < k; o++) {
        if (o === c) continue;
        const p = snap[o];
        const cut = p.findIndex(i => used.has(i));
        paths[o] = cut === -1 ? p.slice() : p.slice(0, cut);
        if (paths[o].length === 1 && cut !== -1) paths[o] = [];
      }
    }

    function step(j) {
      const { c } = drag;
      const path = drag.path;
      const head = path[path.length - 1];
      const at = path.indexOf(j);
      if (at !== -1) {                       // backtrack
        drag.path = path.slice(0, at + 1);
        return true;
      }
      const otherEnd = ends[c][0] === path[0] ? ends[c][1] : ends[c][0];
      if (head === otherEnd) return false;   // already connected
      if (dots[j] !== -1 && dots[j] !== c) return false;   // someone else's dot
      if (dots[j] === c && j !== otherEnd) return false;
      path.push(j);
      if (j === otherEnd) navigator.vibrate?.(15);
      return true;
    }

    function moveTo(target) {
      // Walk one square at a time so fast swipes don't skip squares.
      let guard = 0;
      while (guard++ < 2 * n) {
        const head = drag.path[drag.path.length - 1];
        if (head === target) break;
        const hr = Math.floor(head / n), hc = head % n;
        const tr = Math.floor(target / n), tc = target % n;
        const dr = tr - hr, dc = tc - hc;
        const next = Math.abs(dr) >= Math.abs(dc)
          ? head + Math.sign(dr) * n
          : head + Math.sign(dc);
        if (!step(next)) break;
      }
      applyDrag();
      draw();
    }

    function onDown(e) {
      if (solved) return;
      const i = cellAt(e);
      if (i === -1) return;
      let c, path;
      if (dots[i] !== -1) {
        c = dots[i];
        path = [i];
      } else {
        c = ownerGrid()[i];
        if (c === -1) return;
        path = paths[c].slice(0, paths[c].indexOf(i) + 1);
      }
      e.preventDefault();
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* not critical */ }
      const snap = paths.map((p, idx) => (idx === c ? [] : p.slice()));
      drag = { c, path, snap };
      applyDrag();
      draw();
    }

    function onMove(e) {
      if (!drag) return;
      e.preventDefault();
      const i = cellAt(e);
      if (i !== -1) moveTo(i);
    }

    function onUp() {
      if (!drag) return;
      const c = drag.c;
      // A lone dot with no line isn't a path.
      if (paths[c].length === 1) paths[c] = [];
      drag = null;
      draw();
      checkWin();
    }

    function checkWin() {
      const { filled, connected } = stats();
      if (connected === k && filled === n * n) {
        solved = true;
        progress[size] = (progress[size] || 0) + 1;
        persist();
        navigator.vibrate?.([30, 60, 30]);
        statusEl.textContent = '';
        solvedEl.hidden = false;
        doneBtn.hidden = false;
        nextBtn.textContent = 'Next puzzle';
      }
    }

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);

    q('.pw-reset').addEventListener('click', () => {
      paths = Array.from({ length: k }, () => []);
      solved = false;
      solvedEl.hidden = true;
      doneBtn.hidden = true;
      nextBtn.textContent = 'Skip';
      draw();
    });
    nextBtn.addEventListener('click', () => {
      if (!solved) { progress[size] = (progress[size] || 0) + 1; persist(); }
      load();
    });
    doneBtn.addEventListener('click', exit);
    q('.pw-sizes').addEventListener('click', e => {
      const b = e.target.closest('[data-size]');
      if (!b) return;
      size = Number(b.dataset.size);
      persist();
      load();
    });

    const ro = new ResizeObserver(() => layout());
    ro.observe(stage);

    load();

    return () => { ro.disconnect(); };
  },
});
