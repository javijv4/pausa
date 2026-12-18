'use strict';

/* =========================================================
   Storage (IndexedDB) — all data stays on this device
   ========================================================= */
const DB_NAME = 'cravings';   // keep this name: changing it would hide existing entries
const STORE = 'entries';
let dbPromise;

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

async function withStore(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

const store = {
  all: () => withStore('readonly', s => s.getAll()),
  put: entry => withStore('readwrite', s => s.put(entry)),
  remove: id => withStore('readwrite', s => s.delete(id)),
  putMany: list => withStore('readwrite', s => { list.forEach(e => s.put(e)); }),
};

/* Entry shape:
   { id, ts (ms since epoch), what, intensity (1-5|null), note, outcome ('resisted'|'gave-in'|null) } */
let entries = [];
async function reload() {
  entries = (await store.all()).sort((a, b) => b.ts - a.ts);
}

/* =========================================================
   Helpers
   ========================================================= */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const newId = () => (crypto.randomUUID
  ? crypto.randomUUID()
  : Date.now().toString(36) + Math.random().toString(36).slice(2));

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;

function startOfDay(ts) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}
function fmtTime(ts) {
  return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
function fmtHour(h) {
  return new Date(2000, 0, 1, h % 24).toLocaleTimeString([], { hour: 'numeric' });
}
function fmtDuration(ms) {
  if (ms < MIN) return 'just now';
  const d = Math.floor(ms / DAY), h = Math.floor((ms % DAY) / HOUR), m = Math.floor((ms % HOUR) / MIN);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return `${m}m`;
}
function dayLabel(ts) {
  const diff = Math.round((startOfDay(Date.now()) - startOfDay(ts)) / DAY);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  const opts = { weekday: 'long', month: 'short', day: 'numeric' };
  if (new Date(ts).getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
  return new Date(ts).toLocaleDateString([], opts);
}
// Monday-first weekday names, localised
const WEEKDAYS_SHORT = [...Array(7)].map((_, i) =>
  new Date(2024, 0, 1 + i).toLocaleDateString([], { weekday: 'short' }));   // 2024-01-01 is a Monday
const WEEKDAYS_LONG = [...Array(7)].map((_, i) =>
  new Date(2024, 0, 1 + i).toLocaleDateString([], { weekday: 'long' }));

let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

/* =========================================================
   Navigation — uses browser history so Android's back
   button/gesture works the way you'd expect.
   ========================================================= */
const VIEWS = ['home', 'log', 'done', 'games', 'game', 'history', 'settings'];
let currentView = 'home';
let pendingGame = null;
let gameCleanup = null;

function depth() { return history.state?.depth || 0; }

function navigate(name) {
  history.pushState({ view: name, depth: depth() + 1 }, '', '#' + name);
  render(name);
}
function replaceView(name) {
  history.replaceState({ view: name, depth: depth() }, '', '#' + name);
  render(name);
}
function goBack() {
  if (depth() > 0) history.back(); else replaceView('home');
}
function goHome() {
  if (depth() > 0) history.go(-depth()); else replaceView('home');
}

window.addEventListener('popstate', e => {
  // Inside the log flow, "back" steps backwards through the questions first.
  if (currentView === 'log' && logStep > 0) {
    setStep(logStep - 1);
    history.pushState({ view: 'log', depth: (e.state?.depth || 0) + 1 }, '', '#log');
    return;
  }
  const v = e.state?.view;
  render(VIEWS.includes(v) ? v : 'home');
});

function render(name) {
  if (name === 'game' && !pendingGame) name = 'games';
  if (gameCleanup) { gameCleanup(); gameCleanup = null; }

  currentView = name;
  VIEWS.forEach(v => { $('#view-' + v).hidden = v !== name; });
  window.scrollTo(0, 0);

  switch (name) {
    case 'home': renderHome(); break;
    case 'games': renderGames(); break;
    case 'game': mountGame(); break;
    case 'history': renderHistory(); break;
    case 'settings': renderSettings(); break;
  }
}

document.addEventListener('click', e => {
  const nav = e.target.closest('[data-nav]');
  if (nav) { navigate(nav.dataset.nav); return; }
  if (e.target.closest('[data-back]')) { goBack(); return; }
  if (e.target.closest('[data-home]')) { goHome(); }
});

/* =========================================================
   Logging a craving
   ========================================================= */
let draft = null;
let logStep = 0;

function startLog() {
  draft = { ts: Date.now(), what: '', intensity: null, note: '' };
  $('#custom-what').value = '';
  $('#note').value = '';
  $('#intensity').innerHTML = [1, 2, 3, 4, 5]
    .map(n => `<button data-int="${n}" aria-label="Intensity ${n} of 5">${n}</button>`).join('');
  updateWhatUI();
  setStep(0);
  navigate('log');
}

function setStep(n) {
  logStep = n;
  $$('#view-log .step').forEach(s => { s.hidden = Number(s.dataset.step) !== n; });
  $$('#view-log .progress span').forEach((s, i) => s.classList.toggle('on', i <= n));
  window.scrollTo(0, 0);
  if (n === 0) setTimeout(() => $('#custom-what').focus(), 50);
  if (n === 2) setTimeout(() => $('#note').focus(), 50);
}

function nextStep() {
  setStep(logStep + 1);
  history.pushState({ view: 'log', depth: depth() + 1 }, '', '#log');
}

function updateWhatUI() {
  $('#what-next').disabled = !draft.what.trim();
}

$('#btn-craving').addEventListener('click', startLog);

$('#custom-what').addEventListener('input', e => {
  draft.what = e.target.value.trim();
  updateWhatUI();
});
$('#custom-what').addEventListener('keydown', e => {
  if (e.key === 'Enter' && draft.what) { e.preventDefault(); e.target.blur(); nextStep(); }
});
$('#what-next').addEventListener('click', () => draft.what && nextStep());

$('#intensity').addEventListener('click', e => {
  const b = e.target.closest('[data-int]');
  if (!b) return;
  draft.intensity = Number(b.dataset.int);
  $$('#intensity button').forEach(x => x.classList.toggle('on', x === b));
  setTimeout(nextStep, 150);
});
$('#intensity-skip').addEventListener('click', () => { draft.intensity = null; nextStep(); });

$('#log-back').addEventListener('click', () => history.back());
$('#log-cancel').addEventListener('click', () => {
  const steps = logStep;
  logStep = 0;                     // so the popstate handler doesn't treat this as "previous question"
  history.go(-(steps + 1));        // back to where the log flow started
});

$('#save').addEventListener('click', async () => {
  const entry = {
    id: newId(),
    ts: draft.ts,
    what: draft.what.trim(),
    intensity: draft.intensity,
    note: $('#note').value.trim(),
    outcome: null,
  };
  try {
    await store.put(entry);
  } catch (err) {
    toast('Could not save: ' + err.message);
    return;
  }
  await reload();
  // Ask the browser not to evict our data under storage pressure.
  navigator.storage?.persist?.().catch(() => {});

  $('#done-time').textContent = `${entry.what} · ${dayLabel(entry.ts)} at ${fmtTime(entry.ts)}`;
  // Collapse the log steps out of history: [..., start] -> done
  const steps = logStep;
  logStep = 0;
  if (steps > 0) {
    history.go(-steps);
    window.addEventListener('popstate', () => replaceView('done'), { once: true });
  } else {
    replaceView('done');
  }
});

/* =========================================================
   Home: trends
   ========================================================= */
function renderHome() {
  const since = $('#since-last');
  if (entries.length) {
    const gaps = entries.slice(0, -1).map((e, i) => e.ts - entries[i + 1].ts);
    const longest = Math.max(Date.now() - entries[0].ts, ...gaps);
    const ago = Date.now() - entries[0].ts;
    since.textContent = (ago < MIN ? 'Last craving just now' : `Last craving ${fmtDuration(ago)} ago`) +
      (entries.length > 1 ? ` · Longest gap ${fmtDuration(longest)}` : '');
  } else {
    since.textContent = '';
  }
  renderTrends();
}

function vbars(values, labels, titles, sparse = false) {
  const max = Math.max(1, ...values);
  const peak = Math.max(...values);
  const cols = values.map((v, i) =>
    `<div class="bar-col" title="${esc(titles[i])}: ${v}"><div class="bar${v === peak && v > 0 ? ' peak' : ''}" style="height:${(v / max) * 100}%"></div></div>`
  ).join('');
  const labs = labels.map(l => `<span>${esc(l)}</span>`).join('');
  return `<div class="bars" role="img" aria-label="${esc(titles.map((t, i) => `${t}: ${values[i]}`).join(', '))}">${cols}</div>
          <div class="bar-labels${sparse ? ' sparse' : ''}">${labs}</div>`;
}

function renderTrends() {
  const el = $('#trends');
  if (!entries.length) {
    el.innerHTML = `<div class="card empty">Your trends will show up here once you've logged a few cravings.</div>`;
    return;
  }

  const now = Date.now();
  const last7 = entries.filter(e => now - e.ts < 7 * DAY).length;
  const prev7 = entries.filter(e => now - e.ts >= 7 * DAY && now - e.ts < 14 * DAY).length;
  const marked = entries.filter(e => e.outcome);
  const resisted = marked.filter(e => e.outcome === 'resisted').length;
  const rated = entries.filter(e => e.intensity);
  const avgInt = rated.length ? rated.reduce((s, e) => s + e.intensity, 0) / rated.length : null;

  const hours = Array(24).fill(0);
  const days = Array(7).fill(0);          // Monday = 0
  const whatCounts = new Map();
  for (const e of entries) {
    const d = new Date(e.ts);
    hours[d.getHours()]++;
    days[(d.getDay() + 6) % 7]++;
    const k = e.what || 'Unspecified';
    whatCounts.set(k, (whatCounts.get(k) || 0) + 1);
  }
  const today0 = startOfDay(now);
  const daily = Array(30).fill(0);
  for (const e of entries) {
    const idx = 29 - Math.round((today0 - startOfDay(e.ts)) / DAY);
    if (idx >= 0 && idx < 30) daily[idx]++;
  }
  const top = [...whatCounts.entries()].sort((a, b) => b[1] - a[1]);

  // --- Stat tiles
  const diff = last7 - prev7;
  let deltaHtml = '<div class="stat-sub">&nbsp;</div>';
  if (prev7 || last7) {
    if (diff === 0) deltaHtml = `<div class="stat-sub">Same as prior week</div>`;
    else deltaHtml = `<div class="stat-sub ${diff < 0 ? 'good' : 'bad'}">${diff < 0 ? '↓' : '↑'} ${Math.abs(diff)} vs prior week</div>`;
  }
  const stats = `
    <div class="stats">
      <div class="stat"><div class="stat-label">Last 7 days</div><div class="stat-value">${last7}</div>${deltaHtml}</div>
      <div class="stat"><div class="stat-label">All time</div><div class="stat-value">${entries.length}</div><div class="stat-sub">since ${new Date(entries[entries.length - 1].ts).toLocaleDateString([], { month: 'short', day: 'numeric' })}</div></div>
      <div class="stat"><div class="stat-label">Resisted</div><div class="stat-value">${marked.length ? Math.round((resisted / marked.length) * 100) + '%' : '–'}</div><div class="stat-sub">${marked.length ? `${resisted} of ${marked.length} marked` : 'Mark entries in History'}</div></div>
      <div class="stat"><div class="stat-label">Avg intensity</div><div class="stat-value">${avgInt ? avgInt.toFixed(1) : '–'}</div><div class="stat-sub">out of 5</div></div>
    </div>`;

  // --- Insights in plain words
  const insights = [];
  if (entries.length >= 3) {
    let bestH = 0, bestV = -1;
    for (let h = 0; h < 24; h++) {
      const v = hours[h] + hours[(h + 1) % 24];
      if (v > bestV) { bestV = v; bestH = h; }
    }
    if (bestV >= 2) {
      insights.push(`Your peak time is <strong>${fmtHour(bestH)}–${fmtHour(bestH + 2)}</strong> (${Math.round((bestV / entries.length) * 100)}% of cravings).`);
    }
    const maxDay = Math.max(...days);
    if (entries.length >= 5 && days.filter(d => d === maxDay).length === 1) {
      insights.push(`<strong>${WEEKDAYS_LONG[days.indexOf(maxDay)]}</strong> is your toughest day.`);
    }
    const [topWhat, topN] = top[0];
    if (top.length > 1) {
      insights.push(`<strong>${esc(topWhat)}</strong> makes up ${Math.round((topN / entries.length) * 100)}% of your cravings.`);
    }
    const lateNight = entries.filter(e => { const h = new Date(e.ts).getHours(); return h >= 21 || h < 4; }).length;
    if (lateNight / entries.length >= 0.4) {
      insights.push(`${Math.round((lateNight / entries.length) * 100)}% happen late at night (after 9pm).`);
    }
    // Strength by time of day, if rated enough
    if (rated.length >= 6) {
      const bucket = h => (h < 12 ? 'mornings' : h < 18 ? 'afternoons' : 'evenings');
      const agg = {};
      rated.forEach(e => {
        const b = bucket(new Date(e.ts).getHours());
        (agg[b] ||= []).push(e.intensity);
      });
      const avgs = Object.entries(agg).filter(([, v]) => v.length >= 2)
        .map(([k, v]) => [k, v.reduce((a, b) => a + b, 0) / v.length]).sort((a, b) => b[1] - a[1]);
      if (avgs.length >= 2 && avgs[0][1] - avgs[avgs.length - 1][1] >= 0.7) {
        insights.push(`Cravings feel strongest in the <strong>${avgs[0][0]}</strong> (avg ${avgs[0][1].toFixed(1)}).`);
      }
    }
  }
  const insightsHtml = insights.length
    ? `<div class="card"><h3>What stands out</h3><ul class="insights">${insights.map(i => `<li>${i}</li>`).join('')}</ul></div>`
    : '';

  // --- Charts
  const hourLabels = hours.map((_, h) => (h % 6 === 0 ? fmtHour(h) : ''));
  const hourTitles = hours.map((_, h) => fmtHour(h));
  const dailyTitles = daily.map((_, i) => dayLabel(today0 - (29 - i) * DAY));
  const dailyLabels = daily.map((_, i) => (i === 0 ? '30d ago' : i === 29 ? 'Today' : ''));

  el.innerHTML = `
    ${stats}
    ${insightsHtml}
    <div class="card"><h3>Time of day</h3>${vbars(hours, hourLabels, hourTitles, true)}</div>
    <div class="card"><h3>Day of week</h3>${vbars(days, WEEKDAYS_SHORT, WEEKDAYS_LONG)}</div>
    <div class="card"><h3>Last 30 days</h3>${vbars(daily, dailyLabels, dailyTitles, true)}</div>
    <div class="card"><h3>What you crave</h3>
      ${top.slice(0, 6).map(([w, n]) => `
        <div class="hbar-row">
          <span class="hbar-label">${esc(w)}</span>
          <div class="hbar-track"><div class="hbar" style="width:${(n / top[0][1]) * 100}%"></div></div>
          <span class="hbar-val">${n}</span>
        </div>`).join('')}
    </div>`;
}

/* =========================================================
   History
   ========================================================= */
function renderHistory() {
  const el = $('#history-list');
  if (!entries.length) {
    el.innerHTML = `<div class="card empty">Nothing logged yet.</div>`;
    return;
  }
  let html = '';
  let lastDay = '';
  for (const e of entries) {
    const label = dayLabel(e.ts);
    if (label !== lastDay) { html += `<h3 class="day-label">${esc(label)}</h3>`; lastDay = label; }
    const dots = e.intensity
      ? `<span class="dots" aria-label="Intensity ${e.intensity} of 5">${'●'.repeat(e.intensity)}${'○'.repeat(5 - e.intensity)}</span>`
      : '';
    html += `
      <article class="card entry" data-id="${esc(e.id)}">
        <div class="entry-head">
          <span class="entry-time">${fmtTime(e.ts)}</span>
          <span class="entry-what">${esc(e.what)}</span>
          ${dots}
        </div>
        ${e.note ? `<p class="entry-note">${esc(e.note)}</p>` : ''}
        <div class="entry-actions">
          <button class="chip small${e.outcome === 'resisted' ? ' on' : ''}" data-act="resisted">Resisted</button>
          <button class="chip small${e.outcome === 'gave-in' ? ' on' : ''}" data-act="gave-in">Gave in</button>
          <button class="text-btn danger" data-act="delete">Delete</button>
        </div>
      </article>`;
  }
  el.innerHTML = html;
}

$('#history-list').addEventListener('click', async e => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const id = btn.closest('[data-id]').dataset.id;
  const entry = entries.find(x => x.id === id);
  if (!entry) return;
  const act = btn.dataset.act;
  if (act === 'delete') {
    if (!confirm(`Delete this entry (${entry.what}, ${dayLabel(entry.ts)} ${fmtTime(entry.ts)})?`)) return;
    await store.remove(id);
  } else {
    await store.put({ ...entry, outcome: entry.outcome === act ? null : act });
  }
  await reload();
  renderHistory();
});

/* =========================================================
   Games — each game file registers itself in window.CravingGames:
   { id, name, description, start(stageEl, { exit }) -> cleanupFn }
   ========================================================= */
function renderGames() {
  const games = window.CravingGames || [];
  $('#games-list').innerHTML = games.length
    ? games.map(g => `<button class="game-card" data-game="${esc(g.id)}"><strong>${esc(g.name)}</strong><span>${esc(g.description)}</span></button>`).join('')
    : `<div class="card empty">No games yet.</div>`;
}
$('#games-list').addEventListener('click', e => {
  const card = e.target.closest('[data-game]');
  if (!card) return;
  pendingGame = (window.CravingGames || []).find(g => g.id === card.dataset.game);
  if (pendingGame) navigate('game');
});
function mountGame() {
  const g = pendingGame;
  pendingGame = null;
  $('#game-title').textContent = g.name;
  const stage = $('#game-stage');
  stage.innerHTML = '';
  gameCleanup = g.start(stage, { exit: goBack }) || null;
}

/* =========================================================
   Settings: export / import
   ========================================================= */
function renderSettings() {
  $('#data-count').textContent = `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'} stored.`;
}

$('#export').addEventListener('click', () => {
  const data = { app: 'pausa', version: 1, exportedAt: new Date().toISOString(), entries };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `pausa-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('Backup saved to Downloads');
});

$('#import-btn').addEventListener('click', () => $('#import-file').click());
$('#import-file').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let list;
  try {
    const parsed = JSON.parse(await file.text());
    list = Array.isArray(parsed) ? parsed : parsed.entries;
    if (!Array.isArray(list)) throw new Error('no entries found');
  } catch (err) {
    toast('That file is not a valid backup');
    return;
  }
  const clean = [];
  for (const x of list) {
    if (!x || typeof x.id !== 'string' || !Number.isFinite(x.ts) || typeof x.what !== 'string') continue;
    const intensity = Number.isInteger(x.intensity) && x.intensity >= 1 && x.intensity <= 5 ? x.intensity : null;
    clean.push({
      id: x.id,
      ts: x.ts,
      what: x.what.slice(0, 60),
      intensity,
      note: typeof x.note === 'string' ? x.note : '',
      outcome: x.outcome === 'resisted' || x.outcome === 'gave-in' ? x.outcome : null,
    });
  }
  await store.putMany(clean);
  await reload();
  renderSettings();
  const skipped = list.length - clean.length;
  toast(`Imported ${clean.length} ${clean.length === 1 ? 'entry' : 'entries'}${skipped ? ` (${skipped} skipped)` : ''}`);
});

/* =========================================================
   Boot
   ========================================================= */
(async function init() {
  try {
    await reload();
  } catch (err) {
    toast('Storage unavailable: ' + err.message);
  }
  history.replaceState({ view: 'home', depth: 0 }, '', '#home');
  render('home');
  // Refresh "time since last craving" when coming back to the app.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && currentView === 'home') renderHome();
  });
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
