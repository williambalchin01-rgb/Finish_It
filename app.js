'use strict';

const KEY = 'finishit:v1';
const DAY = 86400000;
const STALE_DAYS = 14;
const RAISE_WAIT_DAYS = 7;
const SUGGEST_DAYS = 30;
const CATS = {
  game: { label: 'Games', one: 'game', unit: 'hours', limit: 4 },
  show: { label: 'Shows', one: 'show', unit: 'episodes', limit: 4 },
  book: { label: 'Books', one: 'book', unit: 'pages', limit: 3 },
  film: { label: 'Films', one: 'film', unit: 'minutes', limit: 3 },
};

let state = load();

// ---------- storage ----------
function fresh() {
  return { items: [], limits: {} };
}
function load() {
  let s;
  try { s = JSON.parse(localStorage.getItem(KEY)); } catch (e) { s = null; }
  if (!s || !Array.isArray(s.items)) s = fresh();
  return normalise(s);
}
function normalise(s) {
  const now = Date.now();
  s.limits = s.limits || {};
  for (const c in CATS) {
    s.limits[c] = Object.assign(
      { value: CATS[c].limit, pending: null, lastAtLimit: now, changedAt: now },
      s.limits[c] || {}
    );
  }
  return s;
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch (e) { alert('Could not save. Browser storage may be blocked or full.'); }
}

// ---------- rules ----------
const active = c => state.items.filter(i => i.status === 'active' && (!c || i.cat === c));
const canStart = c => active(c).length < state.limits[c].value;

function tick() {
  const now = Date.now();
  for (const c in CATS) {
    const L = state.limits[c];
    if (L.pending && L.pending.at <= now) {
      L.value = L.pending.value; L.pending = null; L.changedAt = now;
    }
    if (active(c).length >= L.value) L.lastAtLimit = now;
  }
}
function commit() { tick(); save(); render(); }

function addItem(title, cat, total) {
  state.items.push({
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()),
    title, cat, total: total || null, current: 0, status: 'queue',
    addedAt: Date.now(), startedAt: null, touchedAt: null, closedAt: null, reason: null,
  });
  commit();
}
function find(id) { return state.items.find(i => i.id === id); }
function start(id) {
  const it = find(id);
  if (!it || !canStart(it.cat)) return;
  it.status = 'active'; it.startedAt = it.touchedAt = Date.now();
  commit();
}
function setProgress(id, v) {
  const it = find(id); if (!it) return;
  v = Math.max(0, Number(v) || 0);
  if (it.total) v = Math.min(v, it.total);
  it.current = v; it.touchedAt = Date.now();
  commit();
}
function touch(id) { const it = find(id); if (it) { it.touchedAt = Date.now(); commit(); } }
function finish(id) {
  const it = find(id); if (!it) return;
  it.status = 'finished'; it.closedAt = Date.now();
  if (it.total) it.current = it.total;
  commit();
}
function drop(id, reason) {
  const it = find(id); if (!it) return;
  it.status = 'dropped'; it.reason = reason; it.closedAt = Date.now();
  commit();
}
function removeQueued(id) {
  state.items = state.items.filter(i => !(i.id === id && i.status === 'queue'));
  commit();
}
function setLimit(c, v) {
  const L = state.limits[c];
  v = Math.max(1, Math.floor(Number(v) || 1));
  if (v < L.value) { L.value = v; L.pending = null; L.changedAt = Date.now(); }
  else if (v > L.value) { L.pending = { value: v, at: Date.now() + RAISE_WAIT_DAYS * DAY }; }
  else L.pending = null;
  commit();
}

// ---------- helpers ----------
const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const fmtDate = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const daysSince = t => Math.floor((Date.now() - t) / DAY);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const isStale = it => it.status === 'active' && daysSince(it.touchedAt || it.startedAt) >= STALE_DAYS;

// ---------- render ----------
function renderStats() {
  const closed = state.items.filter(i => i.closedAt);
  const fin = closed.filter(i => i.status === 'finished').length;
  const rate = closed.length ? Math.round(fin / closed.length * 100) + '%' : '–';
  const m = new Date(); const monthStart = new Date(m.getFullYear(), m.getMonth(), 1).getTime();
  const thisMonth = closed.filter(i => i.closedAt >= monthStart).length;
  const act = active();
  const oldest = act.sort((a, b) => a.startedAt - b.startedAt)[0];
  document.getElementById('stats').innerHTML = [
    [act.length, 'in progress'],
    [fin, 'finished'],
    [rate, 'finish rate'],
    [thisMonth, 'closed this month'],
    [oldest ? plural(daysSince(oldest.startedAt), 'day') : '–', oldest ? 'oldest: ' + esc(oldest.title) : 'oldest in progress'],
  ].map(([b, s]) => `<div class="stat"><b>${b}</b><span>${s}</span></div>`).join('');
}

function renderAlerts() {
  const out = [];
  for (const it of state.items.filter(isStale)) {
    out.push(`<div class="alert"><b>${esc(it.title)}</b> hasn't been touched in ${plural(daysSince(it.touchedAt || it.startedAt), 'day')}. Still going, or drop it?
      <div class="row"><button data-act="touch" data-id="${it.id}">Still going</button>
      <button data-act="finish" data-id="${it.id}">Finished</button>
      <button class="danger" data-act="drop" data-id="${it.id}">Drop</button></div></div>`);
  }
  for (const c in CATS) {
    const L = state.limits[c];
    if (L.pending) {
      out.push(`<div class="alert">${CATS[c].label} limit rises to ${L.pending.value} on ${fmtDate(L.pending.at)}.
        <div class="row"><button data-act="cancel-raise" data-cat="${c}">Cancel</button></div></div>`);
    } else if (L.value > 1 && Date.now() - Math.max(L.lastAtLimit, L.changedAt) >= SUGGEST_DAYS * DAY) {
      out.push(`<div class="alert good">You've stayed under your ${CATS[c].label.toLowerCase()} limit for ${SUGGEST_DAYS}+ days. Lower it to ${L.value - 1}?
        <div class="row"><button data-act="lower" data-cat="${c}">Lower to ${L.value - 1}</button></div></div>`);
    }
  }
  document.getElementById('alerts').innerHTML = out.join('');
}

function renderBoard() {
  document.getElementById('board').innerHTML = Object.entries(CATS).map(([c, meta]) => {
    const act = active(c);
    const lim = state.limits[c].value;
    const full = act.length >= lim;
    const queue = state.items.filter(i => i.status === 'queue' && i.cat === c);
    const activeHtml = act.length ? act.map(it => {
      const pct = it.total ? Math.round(it.current / it.total * 100) : 0;
      const left = it.total ? `${it.total - it.current} ${meta.unit} left` : `${it.current} ${meta.unit} so far`;
      return `<div class="item${isStale(it) ? ' stale' : ''}">
        <div class="title">${esc(it.title)}</div>
        <div class="meta">Started ${fmtDate(it.startedAt)} · ${left}</div>
        ${it.total ? `<div class="bar"><i style="width:${pct}%"></i></div>` : ''}
        <div class="row">
          <input type="number" min="0" ${it.total ? `max="${it.total}"` : ''} value="${it.current}" data-act="progress" data-id="${it.id}" aria-label="Progress in ${meta.unit}">
          <button data-act="finish" data-id="${it.id}">Finished</button>
          <button class="danger" data-act="drop" data-id="${it.id}">Drop</button>
        </div></div>`;
    }).join('') : `<div class="empty">Nothing in progress.</div>`;
    const queueHtml = queue.length ? queue.map(it => `<div class="queue-item"><span>${esc(it.title)}</span>
        <div class="row"><button class="primary" data-act="start" data-id="${it.id}" ${full ? `disabled title="Limit reached. Finish or drop something first."` : ''}>Start</button>
        <button data-act="remove" data-id="${it.id}" title="Remove from queue">✕</button></div></div>`).join('')
      : `<div class="empty">Queue empty.</div>`;
    return `<div class="card col">
      <h2>${meta.label} <span class="count${full ? ' full' : ''}">${act.length}/${lim}</span></h2>
      <div class="sub">In progress</div>${activeHtml}
      <div class="sub">Up next</div>${queueHtml}
    </div>`;
  }).join('');
}

function renderHistory() {
  const closed = state.items.filter(i => i.closedAt).sort((a, b) => b.closedAt - a.closedAt);
  document.getElementById('history').innerHTML = closed.length ? `<table>
    <tr><th>Title</th><th>Type</th><th>Result</th><th>Date</th><th>Took</th></tr>
    ${closed.map(i => `<tr><td>${esc(i.title)}${i.reason ? `<div class="hint">${esc(i.reason)}</div>` : ''}</td>
      <td>${CATS[i.cat].one}</td>
      <td class="${i.status === 'finished' ? 'fin' : 'drp'}">${i.status === 'finished' ? 'Finished' : 'Dropped'}</td>
      <td>${fmtDate(i.closedAt)}</td>
      <td>${i.startedAt ? plural(Math.max(1, Math.ceil((i.closedAt - i.startedAt) / DAY)), 'day') : '–'}</td></tr>`).join('')}
  </table>` : `<p class="empty">Nothing closed yet.</p>`;
}

function renderLimits() {
  document.getElementById('limits').innerHTML = Object.entries(CATS).map(([c, meta]) => {
    const L = state.limits[c];
    return `<div class="limit-row"><label for="lim-${c}">${meta.label}</label>
      <input id="lim-${c}" type="number" min="1" value="${L.pending ? L.pending.value : L.value}">
      <button data-act="set-limit" data-cat="${c}">Set</button>
      <span class="hint">Now ${L.value}${L.pending ? ` → ${L.pending.value} on ${fmtDate(L.pending.at)}` : ''}</span></div>`;
  }).join('');
}

function render() {
  renderStats(); renderAlerts(); renderBoard(); renderHistory(); renderLimits();
}

// ---------- events ----------
const catSel = document.getElementById('add-cat');
catSel.innerHTML = Object.entries(CATS).map(([c, m]) => `<option value="${c}">${m.one[0].toUpperCase() + m.one.slice(1)}</option>`).join('');
const totalInput = document.getElementById('add-total');
const syncUnit = () => { totalInput.placeholder = `Total ${CATS[catSel.value].unit} (optional)`; };
catSel.addEventListener('change', syncUnit); syncUnit();

document.getElementById('add-form').addEventListener('submit', e => {
  e.preventDefault();
  const t = document.getElementById('add-title');
  const title = t.value.trim(); if (!title) return;
  addItem(title, catSel.value, Number(totalInput.value) || null);
  t.value = ''; totalInput.value = ''; t.focus();
});

const dlg = document.getElementById('drop-dialog');
let dropId = null;
function askDrop(id) {
  dropId = id;
  document.getElementById('drop-title').textContent = find(id).title;
  document.getElementById('drop-reason').value = '';
  dlg.showModal();
}
dlg.addEventListener('close', () => {
  const reason = document.getElementById('drop-reason').value.trim();
  if (dlg.returnValue === 'ok' && dropId && reason) drop(dropId, reason);
  dropId = null;
});

document.addEventListener('click', e => {
  const b = e.target.closest('button[data-act]'); if (!b) return;
  const { act, id, cat } = b.dataset;
  if (act === 'start') start(id);
  else if (act === 'finish') { if (confirm(`Mark "${find(id).title}" as finished?`)) finish(id); }
  else if (act === 'drop') askDrop(id);
  else if (act === 'touch') touch(id);
  else if (act === 'remove') removeQueued(id);
  else if (act === 'lower') setLimit(cat, state.limits[cat].value - 1);
  else if (act === 'cancel-raise') { state.limits[cat].pending = null; commit(); }
  else if (act === 'set-limit') setLimit(cat, document.getElementById('lim-' + cat).value);
});
document.addEventListener('change', e => {
  const el = e.target;
  if (el.dataset && el.dataset.act === 'progress') setProgress(el.dataset.id, el.value);
});

document.getElementById('export').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `finish-it-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click(); URL.revokeObjectURL(a.href);
});
document.getElementById('import').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const s = JSON.parse(await f.text());
    if (!Array.isArray(s.items)) throw new Error();
    if (!confirm(`Replace current data with backup (${s.items.length} items)?`)) return;
    state = normalise(s); commit();
  } catch (err) { alert('That file is not a valid Finish It backup.'); }
  e.target.value = '';
});

tick(); save(); render();
