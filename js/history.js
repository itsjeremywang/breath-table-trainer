// History: weekly target, PB chart, training calendar, session log and backup.

import { exportJSON, importJSON } from './storage.js';
import {
  TYPE_NAMES,
  WEEK_TARGET,
  dateKey,
  formatTime,
  monthGrid,
  weekCounts,
  weekMet,
  weeklyStreak,
} from './stats.js';
import { setCueOptions } from './cues.js';
import { store } from './store.js';
import { $, $$, ask, toast } from './ui.js';
import { ratingControl, roundsTable } from './record.js';

const PAGE = 20;
let shown = PAGE;
let monthOffset = 0;

const shortDate = (value) =>
  new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

export function renderHistory(app) {
  const { state } = store;
  const week = weekCounts(state.sessions);
  const streak = weeklyStreak(state.sessions);
  const meter = (type, name) => {
    const target = WEEK_TARGET[type];
    const dots = Array.from(
      { length: target },
      (_, i) => `<i class="${i < week[type] ? `on ${type}` : ''}"></i>`,
    ).join('');
    return `<div class="meter"><span>${name}</span><span class="pips">${dots}</span>
      <strong>${week[type]}/${target}</strong></div>`;
  };

  app.innerHTML = `
    <h1>History</h1>
    <section class="card">
      <p class="label">This week · target ${WEEK_TARGET.co2 + WEEK_TARGET.o2} sessions</p>
      ${meter('co2', 'CO₂')}
      ${meter('o2', 'O₂')}
      <p class="streak"><strong>${streak}</strong> week streak${weekMet(week) ? ' · target met ✓' : ''}</p>
    </section>
    <section class="card">
      <h2>PB over time</h2>
      ${pbChart(state.pbHistory)}
    </section>
    <section class="card" id="calendar"></section>
    <section>
      <h2>Sessions</h2>
      <div id="log"></div>
    </section>
    <section class="card">
      <h2>Backup</h2>
      <p class="muted">Your data lives only on this device. Export it now and then.</p>
      <button class="btn secondary" id="export" type="button">Export data (JSON)</button>
      <button class="btn secondary" id="import" type="button">Import data</button>
      <input id="file" type="file" accept=".json,application/json" hidden>
    </section>`;

  renderCalendar($('#calendar', app));
  renderLog(app);

  $('#export', app).addEventListener('click', exportData);
  const file = $('#file', app);
  $('#import', app).addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const [chosen] = file.files;
    file.value = '';
    if (chosen) await importData(chosen, app);
  });
}

// ---- PB chart ----

function pbChart(history) {
  if (!history.length) return '<p class="muted">No PB recorded yet.</p>';
  const width = 340;
  const height = 190;
  const pad = { left: 42, right: 14, top: 22, bottom: 26 };
  const times = history.map((p) => Date.parse(p.date));
  const values = history.map((p) => p.seconds);
  const margin = Math.max(5, Math.round((Math.max(...values) - Math.min(...values)) * 0.15));
  const low = Math.max(0, Math.min(...values) - margin);
  const high = Math.max(...values) + margin;
  const first = times[0];
  const span = times.at(-1) - first;
  const x = (t) =>
    span ? pad.left + ((t - first) / span) * (width - pad.left - pad.right) : (pad.left + width - pad.right) / 2;
  const y = (v) => pad.top + (1 - (v - low) / (high - low)) * (height - pad.top - pad.bottom);
  const points = history.map((p, i) => [x(times[i]), y(p.seconds)]);
  const last = points.at(-1);

  const grid = [low, Math.round((low + high) / 2), high]
    .map(
      (v) => `<line class="grid" x1="${pad.left}" x2="${width - pad.right}" y1="${y(v)}" y2="${y(v)}"/>
        <text x="${pad.left - 6}" y="${y(v) + 4}" text-anchor="end">${formatTime(v)}</text>`,
    )
    .join('');
  const dates =
    dateKey(history[0].date) === dateKey(history.at(-1).date)
      ? `<text x="${(pad.left + width - pad.right) / 2}" y="${height - 6}" text-anchor="middle">${shortDate(history[0].date)}</text>`
      : `<text x="${pad.left}" y="${height - 6}">${shortDate(history[0].date)}</text>
         <text x="${width - pad.right}" y="${height - 6}" text-anchor="end">${shortDate(history.at(-1).date)}</text>`;

  return `<svg class="chart" viewBox="0 0 ${width} ${height}" role="img"
      aria-label="Personal best over time, latest ${formatTime(values.at(-1))}">
    ${grid}${dates}
    <polyline points="${points.map((p) => p.join(',')).join(' ')}"/>
    ${points
      .map(
        ([px, py], i) =>
          `<circle cx="${px}" cy="${py}" r="4"><title>${shortDate(history[i].date)}: ${formatTime(values[i])}</title></circle>`,
      )
      .join('')}
    <text class="latest" x="${Math.min(last[0], width - 20)}" y="${last[1] - 9}" text-anchor="middle">${formatTime(values.at(-1))}</text>
  </svg>`;
}

// ---- Calendar ----

function renderCalendar(box) {
  const today = new Date();
  const month = new Date(today.getFullYear(), today.getMonth() + monthOffset, 1);
  const byDay = new Map();
  for (const s of store.state.sessions) {
    if (s.status !== 'completed') continue;
    const key = dateKey(s.date);
    byDay.set(key, [...(byDay.get(key) ?? []), s.type]);
  }
  const cells = monthGrid(month.getFullYear(), month.getMonth()).map((day) => {
    if (!day) return '<span></span>';
    const types = byDay.get(dateKey(day)) ?? [];
    const label = `${shortDate(day)}${types.length ? `: ${types.map((t) => TYPE_NAMES[t]).join(', ')}` : ''}`;
    const classes = ['day', types.length ? 'trained' : '', dateKey(day) === dateKey(today) ? 'today' : ''];
    return `<span class="${classes.join(' ')}" aria-label="${label}">${day.getDate()}
      <span class="dots">${types.slice(0, 4).map((t) => `<i class="${t}"></i>`).join('')}</span></span>`;
  });

  box.innerHTML = `
    <div class="month">
      <button type="button" class="chip" data-step="-1" aria-label="Previous month">‹</button>
      <h2>${month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2>
      <button type="button" class="chip" data-step="1" aria-label="Next month"
        ${monthOffset >= 0 ? 'disabled' : ''}>›</button>
    </div>
    <div class="grid7">
      ${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d) => `<b>${d}</b>`).join('')}
      ${cells.join('')}
    </div>
    <p class="legend"><i class="co2"></i>CO₂ <i class="o2"></i>O₂ <i class="max"></i>Max test</p>`;

  for (const button of $$('[data-step]', box)) {
    button.addEventListener('click', () => {
      monthOffset += Number(button.dataset.step);
      renderCalendar(box);
    });
  }
}

// ---- Session log ----

function renderLog(app) {
  const log = $('#log', app);
  const sessions = [...store.state.sessions].reverse();
  if (!sessions.length) {
    log.innerHTML = '<p class="muted">No sessions yet.</p>';
    return;
  }
  log.replaceChildren(...sessions.slice(0, shown).map((s) => logEntry(s, app)));
  if (sessions.length > shown) {
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'btn secondary';
    more.textContent = 'Show more';
    more.addEventListener('click', () => {
      shown += PAGE;
      renderLog(app);
    });
    log.append(more);
  }
}

function logEntry(session, app) {
  const done = session.rounds.filter((r) => r.actual !== null);
  const summary =
    session.type === 'max'
      ? `Held ${formatTime(done[0]?.actual ?? 0, Math.floor)}`
      : `${done.length}/${session.rounds.length} holds`;
  const when = new Date(session.date).toLocaleString(undefined, {
    weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
  });

  const entry = document.createElement('details');
  entry.className = `entry ${session.type}`;
  entry.innerHTML = `
    <summary><span><strong>${TYPE_NAMES[session.type]}</strong>
      <small>${when}</small></span>
      <span>${summary}${session.status === 'aborted' ? ' · ended early' : ''}</span></summary>
    ${session.pb ? `<p class="muted">PB at the time: ${formatTime(session.pb)}</p>` : ''}
    ${roundsTable(session)}`;

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'btn danger small';
  remove.textContent = 'Delete session';
  remove.addEventListener('click', async () => {
    const answer = await ask('Delete this session?', 'This cannot be undone.', [
      { label: 'Delete', value: 'delete', style: 'danger' },
      { label: 'Cancel', value: 'cancel' },
    ]);
    if (answer !== 'delete') return;
    store.state.sessions = store.state.sessions.filter((s) => s.id !== session.id);
    store.save();
    renderHistory(app);
  });
  entry.append(ratingControl(session.id), remove);
  return entry;
}

// ---- Backup ----

async function exportData() {
  const name = `breath-table-backup-${dateKey(new Date())}.json`;
  const text = exportJSON(store.state);

  // On phones, the share sheet is more reliable than a download in an installed app.
  if (window.matchMedia('(pointer: coarse)').matches) {
    const file = new File([text], name, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return;
      } catch (error) {
        if (error.name === 'AbortError') return;
      }
    }
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  toast(`Saved ${name}`);
}

async function importData(file, app) {
  let next;
  try {
    if (file.size > 5_000_000) throw new Error('That file is too large to be a backup.');
    next = importJSON(await file.text(), store.state);
  } catch (error) {
    toast(error.message);
    return;
  }
  const answer = await ask(
    'Replace all data?',
    `The backup has a PB of ${formatTime(next.pb.seconds)} and ${next.sessions.length} session(s). ` +
      `It replaces your PB, settings and ${store.state.sessions.length} session(s) on this device.`,
    [
      { label: 'Replace', value: 'replace', style: 'danger' },
      { label: 'Cancel', value: 'cancel' },
    ],
  );
  if (answer !== 'replace') return;
  store.replace(next);
  setCueOptions(next.settings);
  renderHistory(app);
  toast('Backup imported');
}
